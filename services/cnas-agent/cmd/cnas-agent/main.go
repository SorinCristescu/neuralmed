// Command cnas-agent is the NeuralMed workstation agent. It is the only
// component that touches a physician's qualified certificate.
//
//	cnas-agent pair <CODE> --app https://app.example
//	cnas-agent run
//	cnas-agent certs
//	cnas-agent unpair
package main

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"

	"github.com/neuralmed/cnas-agent/internal/api"
	"github.com/neuralmed/cnas-agent/internal/certstore"
	"github.com/neuralmed/cnas-agent/internal/config"
	"github.com/neuralmed/cnas-agent/internal/confirm"
	"github.com/neuralmed/cnas-agent/internal/hub"
	"github.com/neuralmed/cnas-agent/internal/jobs"
	"github.com/neuralmed/cnas-agent/internal/pin"
)

// Version is set at build time: -ldflags "-X main.Version=0.1.0".
var Version = "0.1.0"

const usage = `NeuralMed agent %s

Utilizare:
  cnas-agent pair <COD> --app https://app.neuralmed.ro [--name "Recepție PC"]
  cnas-agent run [-v]
  cnas-agent certs
  cnas-agent unpair
  cnas-agent version
`

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintf(os.Stderr, usage, Version)
		os.Exit(2)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	var err error
	switch os.Args[1] {
	case "pair":
		err = cmdPair(ctx, os.Args[2:])
	case "run":
		err = cmdRun(ctx, os.Args[2:])
	case "certs":
		err = cmdCerts(ctx)
	case "unpair":
		err = cmdUnpair()
	case "version", "--version", "-v":
		fmt.Println(Version)
	case "help", "-h", "--help":
		fmt.Printf(usage, Version)
	default:
		fmt.Fprintf(os.Stderr, usage, Version)
		os.Exit(2)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "Eroare:", err)
		os.Exit(1)
	}
}

func newLogger(verbose bool) *slog.Logger {
	lvl := slog.LevelInfo
	if verbose {
		lvl = slog.LevelDebug
	}
	return slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: lvl}))
}

const codeAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

// normalizeCode checks the 8-char pairing code locally and formats it
// XXXX-XXXX. The App ignores dash and case anyway.
func normalizeCode(s string) (string, error) {
	s = strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(s))
	if len(s) != 8 {
		return "", errors.New("codul are 8 caractere (XXXX-XXXX)")
	}
	for _, r := range s {
		if !strings.ContainsRune(codeAlphabet, r) {
			return "", fmt.Errorf("caracter invalid în cod: %q", r)
		}
	}
	return s[:4] + "-" + s[4:], nil
}

func truncateRunes(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}

func cmdPair(ctx context.Context, args []string) error {
	// Accept the code before or after the flags.
	var code string
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		code, args = args[0], args[1:]
	}
	fs := flag.NewFlagSet("pair", flag.ContinueOnError)
	app := fs.String("app", "", "URL-ul aplicației NeuralMed (https://…)")
	name := fs.String("name", "", "numele stației (implicit: hostname)")
	force := fs.Bool("force", false, "înlocuiește o asociere existentă")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if code == "" && fs.NArg() > 0 {
		code = fs.Arg(0)
	}
	if code == "" || *app == "" {
		return errors.New("utilizare: cnas-agent pair <COD> --app https://…")
	}
	code, err := normalizeCode(code)
	if err != nil {
		return err
	}
	client, err := api.New(*app)
	if err != nil {
		return err
	}
	dir, err := config.DefaultDir()
	if err != nil {
		return err
	}
	if _, err := dir.Load(); err == nil && !*force {
		return errors.New("stația este deja asociată; rulați `cnas-agent unpair` sau folosiți --force")
	}

	n := *name
	if n == "" {
		n, _ = os.Hostname()
	}
	n = truncateRunes(strings.TrimSpace(n), 80)

	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return err
	}
	resp, err := client.Pair(ctx, api.PairRequest{
		Code:         code,
		PublicKey:    base64.StdEncoding.EncodeToString(pub),
		Name:         n,
		Platform:     platform(),
		AgentVersion: Version,
	})
	if errors.Is(err, api.ErrCodeInvalid) {
		return errors.New("cod invalid, expirat sau deja folosit; generați unul nou din Setări cabinet → CNAS și semnătură → Stații de lucru")
	}
	if err != nil {
		return fmt.Errorf("asociere eșuată: %w", err)
	}
	if err := dir.SaveKey(priv); err != nil {
		return fmt.Errorf("salvarea cheii a eșuat: %w", err)
	}
	if err := dir.Save(&config.Config{App: client.App, DeviceID: resp.DeviceID, HubURL: resp.HubURL}); err != nil {
		return fmt.Errorf("salvarea configurației a eșuat: %w", err)
	}
	fmt.Printf("Stația „%s” a fost asociată cu %s.\nPorniți agentul cu: cnas-agent run\n", n, resp.PracticeName)
	return nil
}

func platform() string {
	switch runtime.GOOS {
	case "windows", "darwin":
		return runtime.GOOS
	}
	return "linux"
}

// openStores opens every available store, PKCS#11 first.
func openStores(cfg *config.Config, log *slog.Logger) *certstore.Multi {
	m := &certstore.Multi{Log: log}
	mods := certstore.DefaultPKCS11Modules()
	if cfg != nil && len(cfg.PKCS11Modules) > 0 {
		mods = cfg.PKCS11Modules
	}
	if s, err := certstore.OpenPKCS11(mods, pin.Native{}, log); err == nil {
		m.Stores = append(m.Stores, s)
	} else {
		log.Info("pkcs11: niciun modul disponibil", "candidates", mods, "cgo", certstore.PKCS11Available)
	}
	if s, err := certstore.OpenOS(); err == nil {
		m.Stores = append(m.Stores, s)
	}
	if s, err := certstore.OpenFile(); err == nil {
		log.Warn("ATENȚIE: depozit de dezvoltare PKCS#12 activ (build devfile)")
		m.Stores = append(m.Stores, s)
	}
	return m
}

func cmdCerts(ctx context.Context) error {
	log := newLogger(false)
	cfg, _ := loadConfigIfAny()
	stores := openStores(cfg, log)
	defer stores.Close()
	certs, err := stores.List(ctx)
	if err != nil {
		return err
	}
	if len(certs) == 0 {
		fmt.Println("Niciun certificat cu cheie privată găsit.")
		return nil
	}
	for _, c := range certs {
		fmt.Printf("%s\n  sursă: %s  token: %s\n  subiect: %s\n  emitent: %s\n  valabil: %s – %s\n\n",
			c.Thumbprint, c.Source, orDash(c.TokenLabel),
			c.X509.Subject.String(), c.X509.Issuer.String(),
			c.X509.NotBefore.Format("2006-01-02"), c.X509.NotAfter.Format("2006-01-02"))
	}
	return nil
}

func orDash(s string) string {
	if s == "" {
		return "-"
	}
	return s
}

func loadConfigIfAny() (*config.Config, error) {
	dir, err := config.DefaultDir()
	if err != nil {
		return nil, err
	}
	return dir.Load()
}

func cmdUnpair() error {
	dir, err := config.DefaultDir()
	if err != nil {
		return err
	}
	if err := dir.Remove(); err != nil {
		return err
	}
	fmt.Println("Asocierea locală a fost ștearsă. Revocați și stația din Setări cabinet → CNAS și semnătură → Stații de lucru.")
	return nil
}

func cmdRun(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("run", flag.ContinueOnError)
	verbose := fs.Bool("v", false, "jurnal detaliat")
	if err := fs.Parse(args); err != nil {
		return err
	}
	log := newLogger(*verbose)

	dir, err := config.DefaultDir()
	if err != nil {
		return err
	}
	cfg, err := dir.Load()
	if err != nil {
		return err
	}
	key, err := dir.LoadKey()
	if err != nil {
		return err
	}
	client, err := api.New(cfg.App)
	if err != nil {
		return err
	}
	sessions := &api.Sessions{Client: client, DeviceID: cfg.DeviceID, Key: key}
	sessions.SetHubURL(cfg.HubURL)

	stores := openStores(cfg, log)
	defer stores.Close()

	inventory := func(ctx context.Context) (int, error) {
		certs, err := stores.List(ctx)
		if err != nil {
			return 0, err
		}
		body := make([]api.InventoryCert, 0, len(certs))
		for _, c := range certs {
			body = append(body, api.InventoryCert{
				DER:        base64.StdEncoding.EncodeToString(c.DER),
				Source:     c.Source,
				TokenLabel: c.TokenLabel,
			})
		}
		tok, err := sessions.Current(ctx)
		if err != nil {
			return 0, err
		}
		if _, err := client.Inventory(ctx, tok, body); err != nil {
			return 0, err
		}
		return len(body), nil
	}

	exec := &jobs.Executor{Store: stores, Confirmer: confirm.Native{}, Inventory: inventory, Log: log}
	hc := &hub.Client{
		Tokens:       sessions,
		Handler:      exec,
		AgentVersion: Version,
		Log:          log,
		OnConnected: func(ctx context.Context) {
			if off := client.ClockOffset(); off > 60*time.Second || off < -60*time.Second {
				log.Warn("ceasul acestui calculator diferă de server; se folosește ora serverului", "offset", off.Round(time.Second))
			}
			if n, err := inventory(ctx); err != nil {
				log.Warn("inventar inițial eșuat", "err", err)
			} else {
				log.Info("inventar trimis", "count", n)
			}
		},
	}
	log.Info("agent pornit", "version", Version, "app", cfg.App, "device", cfg.DeviceID)

	err = hc.Run(ctx)
	switch {
	case errors.Is(err, hub.ErrRevoked):
		return err
	case errors.Is(err, context.Canceled):
		log.Info("agent oprit")
		return nil
	}
	return err
}
