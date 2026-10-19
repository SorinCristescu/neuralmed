// Package agent wires the pieces into one running agent: config, cert
// stores, session tokens, the hub client, the job executor and the
// self-updater. Both the CLI `run` command and the tray use it.
package agent

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/neuralmed/cnas-agent/internal/api"
	"github.com/neuralmed/cnas-agent/internal/certstore"
	"github.com/neuralmed/cnas-agent/internal/cnas"
	"github.com/neuralmed/cnas-agent/internal/config"
	"github.com/neuralmed/cnas-agent/internal/confirm"
	"github.com/neuralmed/cnas-agent/internal/hub"
	"github.com/neuralmed/cnas-agent/internal/jobs"
	"github.com/neuralmed/cnas-agent/internal/pin"
	"github.com/neuralmed/cnas-agent/internal/update"
)

// ErrCodeInvalid is a user-facing pairing failure.
var ErrCodeInvalid = errors.New("cod invalid, expirat sau deja folosit; generați unul nou din Setări cabinet → CNAS și semnătură → Calculatoare")

const codeAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

// NormalizeCode checks the 8-char pairing code locally and formats it
// XXXX-XXXX. The App ignores dash and case anyway.
func NormalizeCode(s string) (string, error) {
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

// PairOptions are the inputs of Pair.
type PairOptions struct {
	App, Code, Name, Version string
	Force                    bool
}

// Pair redeems a pairing code and saves the config and device key (§1).
func Pair(ctx context.Context, dir config.Dir, o PairOptions) (*api.PairResponse, error) {
	code, err := NormalizeCode(o.Code)
	if err != nil {
		return nil, err
	}
	client, err := api.New(o.App)
	if err != nil {
		return nil, err
	}
	if _, err := dir.Load(); err == nil && !o.Force {
		return nil, errors.New("calculatorul este deja asociat; rulați `cnas-agent unpair` sau folosiți --force")
	}
	name := o.Name
	if name == "" {
		name, _ = os.Hostname()
	}
	name = truncateRunes(strings.TrimSpace(name), 80)
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	resp, err := client.Pair(ctx, api.PairRequest{
		Code:         code,
		PublicKey:    base64.StdEncoding.EncodeToString(pub),
		Name:         name,
		Platform:     platform(),
		AgentVersion: o.Version,
	})
	if errors.Is(err, api.ErrCodeInvalid) {
		return nil, ErrCodeInvalid
	}
	if err != nil {
		return nil, fmt.Errorf("asociere eșuată: %w", err)
	}
	if err := dir.SaveKey(priv); err != nil {
		return nil, fmt.Errorf("salvarea cheii a eșuat: %w", err)
	}
	if err := dir.Save(&config.Config{App: client.App, DeviceID: resp.DeviceID, HubURL: resp.HubURL}); err != nil {
		return nil, fmt.Errorf("salvarea configurației a eșuat: %w", err)
	}
	return resp, nil
}

func truncateRunes(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}

func platform() string {
	switch runtime.GOOS {
	case "windows", "darwin":
		return runtime.GOOS
	}
	return "linux"
}

// OpenStores opens every available store, PKCS#11 first.
func OpenStores(cfg *config.Config, log *slog.Logger) *certstore.Multi {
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

// Executable is the resolved path of the running binary.
func Executable() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	if r, err := filepath.EvalSymlinks(exe); err == nil {
		exe = r
	}
	return exe, nil
}

// Options configure an Agent.
type Options struct {
	Dir     config.Dir
	Version string
	Log     *slog.Logger
	// OnState receives hub connection states.
	OnState func(hub.State)
	// Updates enables the §9.4 self-updater.
	Updates bool
}

// Agent is one paired, running agent.
type Agent struct {
	opts Options

	mu      sync.Mutex
	checker *update.Checker
	stores  *certstore.Multi
	running bool
}

// New returns an agent; nothing happens until Run.
func New(o Options) *Agent {
	if o.Log == nil {
		o.Log = slog.New(slog.DiscardHandler)
	}
	return &Agent{opts: o}
}

// Run serves until ctx ends or the device is revoked/replaced. It returns
// config.ErrNotPaired when there is nothing to run.
func (a *Agent) Run(ctx context.Context) error {
	log := a.opts.Log
	cfg, err := a.opts.Dir.Load()
	if err != nil {
		return err
	}
	key, err := a.opts.Dir.LoadKey()
	if err != nil {
		return err
	}
	client, err := api.New(cfg.App)
	if err != nil {
		return err
	}
	sessions := &api.Sessions{Client: client, DeviceID: cfg.DeviceID, Key: key}
	sessions.SetHubURL(cfg.HubURL)

	stores := OpenStores(cfg, log)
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

	tlsMin, err := cnas.ParseTLSMin(cfg.TLSMin)
	if err != nil {
		return err
	}
	cnasCall := &jobs.CNASCall{
		App:     cnasApp{client: client, sessions: sessions},
		Store:   stores,
		Licence: a.opts.Dir.LoadLicence,
		Client:  &cnas.Client{Opts: cnas.Options{MinVersion: tlsMin}},
		Log:     log,
	}
	exec := &jobs.Executor{Store: stores, Confirmer: confirm.Native{}, Inventory: inventory, CNAS: cnasCall, Log: log}
	hc := &hub.Client{
		Tokens:       sessions,
		Handler:      exec,
		LicenceSet:   a.opts.Dir.HasLicence,
		AgentVersion: a.opts.Version,
		Log:          log,
		OnState:      a.opts.OnState,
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

	var checker *update.Checker
	if exe, err := Executable(); err == nil && a.opts.Updates && update.Platform() != "" {
		checker = &update.Checker{
			Client:   client,
			Token:    sessions.Current,
			Current:  a.opts.Version,
			Platform: update.Platform(),
			Install:  update.Installer(exe),
			PauseJobs: func(fn func() error) error {
				err := hc.PauseJobs(fn)
				if errors.Is(err, hub.ErrJobRunning) {
					return update.ErrJobsBusy
				}
				return err
			},
			Log: log,
		}
		rctx, cancel := context.WithCancel(ctx)
		defer cancel()
		go checker.Loop(rctx, update.DefaultSchedule, nil, func() { update.Restart(exe) })
	}

	a.mu.Lock()
	a.checker, a.stores, a.running = checker, stores, true
	a.mu.Unlock()
	defer func() {
		a.mu.Lock()
		a.checker, a.stores, a.running = nil, nil, false
		a.mu.Unlock()
	}()

	log.Info("agent pornit", "version", a.opts.Version, "app", cfg.App, "device", cfg.DeviceID)
	return hc.Run(ctx)
}

// cnasApp authenticates the §10.2 App calls with the current session token.
type cnasApp struct {
	client   *api.Client
	sessions *api.Sessions
}

func (c cnasApp) FetchCNASRequest(ctx context.Context, id string) (*api.CNASRequest, error) {
	tok, err := c.sessions.Current(ctx)
	if err != nil {
		return nil, err
	}
	return c.client.FetchCNASRequest(ctx, tok, id)
}

func (c cnasApp) PostCNASOutcome(ctx context.Context, id string, o api.CNASOutcome) error {
	tok, err := c.sessions.Current(ctx)
	if err != nil {
		return err
	}
	return c.client.PostCNASOutcome(ctx, tok, id, o)
}

// ErrNotRunning: the action needs a running (paired) agent.
var ErrNotRunning = errors.New("calculatorul nu este asociat sau agentul nu rulează")

// CheckUpdate runs one update check now. The caller restarts when
// Outcome.Installed is true.
func (a *Agent) CheckUpdate(ctx context.Context) (update.Outcome, error) {
	a.mu.Lock()
	c := a.checker
	a.mu.Unlock()
	if c == nil {
		return update.Outcome{}, ErrNotRunning
	}
	return c.Check(ctx)
}

// Certs lists the local inventory, using the running agent's stores when
// there are some (so PKCS#11 modules are not loaded twice).
func (a *Agent) Certs(ctx context.Context) ([]certstore.Cert, error) {
	a.mu.Lock()
	s := a.stores
	a.mu.Unlock()
	if s != nil {
		return s.List(ctx)
	}
	cfg, _ := a.opts.Dir.Load()
	tmp := OpenStores(cfg, a.opts.Log)
	defer tmp.Close()
	return tmp.List(ctx)
}
