// Command cnas-agent is the NeuralMed workstation agent. It is the only
// component that touches a physician's qualified certificate.
//
//	cnas-agent                  tray mode (§9.7); what the installers launch
//	cnas-agent pair <CODE> [--app https://app.example]
//	cnas-agent run
//	cnas-agent certs
//	cnas-agent unpair
//	cnas-agent licence set|clear|status
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"github.com/neuralmed/cnas-agent/internal/agent"
	"github.com/neuralmed/cnas-agent/internal/config"
	"github.com/neuralmed/cnas-agent/internal/hub"
	"github.com/neuralmed/cnas-agent/internal/instance"
	"github.com/neuralmed/cnas-agent/internal/tray"
	"golang.org/x/term"
)

// version is set at build time (§9.6): -ldflags "-X main.version=0.2.0".
var version = "0.1.0"

const usage = `NeuralMed agent %s

Fără argumente: pictograma din bara de meniu / zona de notificare.

Comenzi de suport:
  cnas-agent pair <COD> [--app https://app.neuralmed.ro] [--name "Recepție PC"]
  cnas-agent run [-v]
  cnas-agent certs
  cnas-agent unpair
  cnas-agent licence set|clear|status
  cnas-agent version
`

func main() {
	if len(os.Args) < 2 {
		os.Exit(tray.Main(version))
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
	case "licence", "licenta":
		err = cmdLicence(os.Args[2:])
	case "version", "--version", "-v":
		fmt.Println(version)
	case "help", "-h", "--help":
		fmt.Printf(usage, version)
	default:
		fmt.Fprintf(os.Stderr, usage, version)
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

func cmdPair(ctx context.Context, args []string) error {
	// Accept the code before or after the flags.
	var code string
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		code, args = args[0], args[1:]
	}
	fs := flag.NewFlagSet("pair", flag.ContinueOnError)
	app := fs.String("app", config.DefaultApp, "URL-ul aplicației NeuralMed (https://…)")
	name := fs.String("name", "", "numele calculatorului (implicit: hostname)")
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
	dir, err := config.DefaultDir()
	if err != nil {
		return err
	}
	resp, err := agent.Pair(ctx, dir, agent.PairOptions{App: *app, Code: code, Name: *name, Version: version, Force: *force})
	if err != nil {
		return err
	}
	fmt.Printf("Calculatorul a fost asociat cu %s.\nPorniți agentul cu: cnas-agent run (sau deschideți aplicația NeuralMed Agent)\n", resp.PracticeName)
	return nil
}

func cmdCerts(ctx context.Context) error {
	dir, err := config.DefaultDir()
	if err != nil {
		return err
	}
	certs, err := agent.New(agent.Options{Dir: dir, Log: newLogger(false)}).Certs(ctx)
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

func cmdUnpair() error {
	dir, err := config.DefaultDir()
	if err != nil {
		return err
	}
	if err := dir.Remove(); err != nil {
		return err
	}
	fmt.Println("Asocierea locală a fost ștearsă. Revocați și calculatorul din Setări cabinet → CNAS și semnătură → Calculatoare.")
	return nil
}

func cmdRun(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("run", flag.ContinueOnError)
	verbose := fs.Bool("v", false, "jurnal detaliat")
	noUpdate := fs.Bool("no-update", false, "dezactivează actualizarea automată")
	if err := fs.Parse(args); err != nil {
		return err
	}
	dir, err := config.DefaultDir()
	if err != nil {
		return err
	}
	lock, err := instance.Acquire(string(dir), 0)
	if err != nil {
		return err
	}
	defer lock.Release()

	err = agent.New(agent.Options{Dir: dir, Version: version, Log: newLogger(*verbose), Updates: !*noUpdate}).Run(ctx)
	switch {
	case errors.Is(err, hub.ErrRevoked):
		return err
	case errors.Is(err, context.Canceled):
		return nil
	}
	return err
}

// cmdLicence manages the CAS licence key. `set` reads it from the terminal
// (hidden) or stdin, never from argv, so it stays out of shell history.
func cmdLicence(args []string) error {
	dir, err := config.DefaultDir()
	if err != nil {
		return err
	}
	if len(args) != 1 {
		return errors.New("utilizare: cnas-agent licence set|clear|status")
	}
	switch args[0] {
	case "status":
		if dir.HasLicence() {
			fmt.Println("Cheia de activare CAS este setată.")
		} else {
			fmt.Println("Cheia de activare CAS nu este setată.")
		}
		return nil
	case "clear":
		if err := dir.RemoveLicence(); err != nil {
			return err
		}
		fmt.Println("Cheia de activare CAS a fost ștearsă.")
		return nil
	case "set":
		var key string
		if term.IsTerminal(int(os.Stdin.Fd())) {
			fmt.Fprint(os.Stderr, "Cheia de activare CAS: ")
			b, err := term.ReadPassword(int(os.Stdin.Fd()))
			fmt.Fprintln(os.Stderr)
			if err != nil {
				return err
			}
			key = string(b)
		} else {
			b, err := io.ReadAll(io.LimitReader(os.Stdin, 1024))
			if err != nil {
				return err
			}
			key = string(b)
		}
		if err := dir.SaveLicence(key); err != nil {
			return err
		}
		fmt.Println("Cheia de activare CAS a fost salvată. Reporniți agentul ca aplicația să afle.")
		return nil
	}
	return errors.New("utilizare: cnas-agent licence set|clear|status")
}
