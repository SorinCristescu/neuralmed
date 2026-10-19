//go:build !darwin || cgo

package tray

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"fyne.io/systray"

	"github.com/neuralmed/cnas-agent/internal/agent"
	"github.com/neuralmed/cnas-agent/internal/autostart"
	"github.com/neuralmed/cnas-agent/internal/config"
	"github.com/neuralmed/cnas-agent/internal/dialog"
	"github.com/neuralmed/cnas-agent/internal/hub"
	"github.com/neuralmed/cnas-agent/internal/instance"
	"github.com/neuralmed/cnas-agent/internal/update"
)

const title = "NeuralMed Agent"

// Main runs tray mode and returns the process exit code.
func Main(version string) int {
	dir, err := config.DefaultDir()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	log, closeLog := openLog(dir)
	defer closeLog()

	wait := time.Duration(0)
	if os.Getenv(update.EnvWaitLock) != "" {
		wait = 30 * time.Second // the previous version is still exiting
	}
	lock, err := instance.Acquire(string(dir), wait)
	if errors.Is(err, instance.ErrRunning) {
		log.Info("altă instanță rulează deja; ies")
		return 0
	}
	if err != nil {
		log.Error("blocare instanță eșuată", "err", err)
		return 1
	}
	defer lock.Release()

	exe, _ := agent.Executable()
	if exe != "" {
		go func() { _ = update.CleanupOld(exe, 120, 250*time.Millisecond) }()
	}

	c := &controller{version: version, dir: dir, exe: exe, log: log}
	c.ag = agent.New(agent.Options{Dir: dir, Version: version, Log: log, Updates: true, OnState: func(s hub.State) { c.setStatus(FromHub(s)) }})
	systray.Run(c.onReady, c.onExit)
	return 0
}

// openLog writes to <config dir>/agent.log (truncated past 5 MB): tray mode
// has no terminal.
func openLog(dir config.Dir) (*slog.Logger, func()) {
	_ = os.MkdirAll(string(dir), 0o700)
	p := filepath.Join(string(dir), "agent.log")
	if st, err := os.Stat(p); err == nil && st.Size() > 5<<20 {
		_ = os.Rename(p, p+".1")
	}
	f, err := os.OpenFile(p, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return slog.New(slog.NewTextHandler(os.Stderr, nil)), func() {}
	}
	var w io.Writer = f
	return slog.New(slog.NewTextHandler(w, nil)), func() { f.Close() }
}

type controller struct {
	version string
	dir     config.Dir
	exe     string
	log     *slog.Logger
	ag      *agent.Agent

	mu     sync.Mutex
	status Status
	cancel context.CancelFunc
	done   chan struct{}
	busy   bool // a dialog flow is open

	statusItem, pairItem, certItem, licItem, autoItem, verItem, updItem, quitItem *systray.MenuItem
}

func (c *controller) onReady() {
	if runtime.GOOS == "windows" {
		systray.SetIcon(ICO())
	} else {
		systray.SetTemplateIcon(TemplatePNG(), ColorPNG())
	}
	c.statusItem = systray.AddMenuItem(StatusLine(StatusUnpaired), "")
	c.statusItem.Disable()
	systray.AddSeparator()
	c.pairItem = systray.AddMenuItem("Asociază calculatorul…", "Introduceți codul afișat în NeuralMed")
	c.certItem = systray.AddMenuItem("Certificate", "Certificatele găsite pe acest calculator")
	c.licItem = systray.AddMenuItem("Cheie de activare CAS…", "Cheia de licență din convenția de utilizare CAS")
	on, err := autostart.Enabled()
	if err != nil {
		c.log.Warn("autostart: stare necunoscută", "err", err)
	}
	c.autoItem = systray.AddMenuItemCheckbox("Pornește la deschiderea sesiunii", "", on)
	systray.AddSeparator()
	c.verItem = systray.AddMenuItem(VersionLine(c.version), "")
	c.verItem.Disable()
	c.updItem = systray.AddMenuItem("Caută actualizări", "")
	systray.AddSeparator()
	c.quitItem = systray.AddMenuItem("Ieșire", "")

	if _, err := c.dir.Load(); err == nil {
		c.setStatus(StatusReconnecting)
		c.startAgent()
	} else {
		c.setStatus(StatusUnpaired)
	}
	go c.loop()
}

func (c *controller) onExit() { c.stopAgent() }

func (c *controller) loop() {
	for {
		select {
		case <-c.pairItem.ClickedCh:
			c.once(c.pair)
		case <-c.licItem.ClickedCh:
			c.once(c.licence)
		case <-c.certItem.ClickedCh:
			c.once(c.showCerts)
		case <-c.autoItem.ClickedCh:
			c.toggleAutostart()
		case <-c.updItem.ClickedCh:
			c.once(c.checkUpdate)
		case <-c.quitItem.ClickedCh:
			c.quit()
			return
		}
	}
}

// once runs a dialog flow in the background, one at a time.
func (c *controller) once(fn func(ctx context.Context)) {
	c.mu.Lock()
	if c.busy {
		c.mu.Unlock()
		return
	}
	c.busy = true
	c.mu.Unlock()
	go func() {
		defer func() { c.mu.Lock(); c.busy = false; c.mu.Unlock() }()
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
		defer cancel()
		fn(ctx)
	}()
}

func (c *controller) setStatus(s Status) {
	c.mu.Lock()
	c.status = s
	c.mu.Unlock()
	if c.statusItem != nil {
		c.statusItem.SetTitle(StatusLine(s))
	}
	systray.SetTooltip(Tooltip(s))
}

func (c *controller) startAgent() {
	c.stopAgent()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	c.mu.Lock()
	c.cancel, c.done = cancel, done
	c.mu.Unlock()
	go func() {
		defer close(done)
		err := c.ag.Run(ctx)
		switch {
		case ctx.Err() != nil:
		case errors.Is(err, hub.ErrRevoked):
			c.setStatus(StatusRevoked)
		case errors.Is(err, hub.ErrReplaced):
			c.setStatus(StatusReplaced)
		case errors.Is(err, config.ErrNotPaired):
			c.setStatus(StatusUnpaired)
		default:
			c.log.Error("agentul s-a oprit", "err", err)
			c.setStatus(StatusUnpaired)
		}
	}()
}

func (c *controller) stopAgent() {
	c.mu.Lock()
	cancel, done := c.cancel, c.done
	c.cancel, c.done = nil, nil
	c.mu.Unlock()
	if cancel != nil {
		cancel()
		<-done
	}
}

func (c *controller) info(ctx context.Context, text string) {
	_ = dialog.Message(ctx, dialog.KindInfo, title, text)
}

func (c *controller) fail(ctx context.Context, text string) {
	_ = dialog.Message(ctx, dialog.KindError, title, text)
}

func (c *controller) pair(ctx context.Context) {
	force := false
	if _, err := c.dir.Load(); err == nil {
		ok, err := dialog.Confirm(ctx, title, "Calculatorul este deja asociat. Înlocuiți asocierea existentă?")
		if err != nil || !ok {
			return
		}
		force = true
	}
	app := config.DefaultApp
	if app == "" {
		u, err := dialog.Input(ctx, title, "Adresa aplicației NeuralMed (build de dezvoltare):", "http://localhost:3000")
		if err != nil {
			return
		}
		app = u
	}
	code, err := dialog.Input(ctx, title, "Introduceți codul de asociere afișat în NeuralMed\n(Setări cabinet → CNAS și semnătură → Calculatoare):", "")
	if err != nil {
		return
	}
	if force {
		c.stopAgent()
	}
	resp, err := agent.Pair(ctx, c.dir, agent.PairOptions{App: app, Code: code, Version: c.version, Force: force})
	if err != nil {
		c.log.Warn("asociere eșuată", "err", err)
		c.fail(ctx, "Asocierea nu a reușit.\n\n"+err.Error())
		if force {
			c.startAgent()
		}
		return
	}
	c.setStatus(StatusReconnecting)
	c.startAgent()
	c.info(ctx, fmt.Sprintf("Calculatorul a fost asociat cu %s.", resp.PracticeName))
}

// licence sets or clears the cabinet's CAS licence key (§10.4). The value is
// never logged and never sent to the App; hello only reports licenceSet.
func (c *controller) licence(ctx context.Context) {
	has := c.dir.HasLicence()
	prompt := "Introduceți cheia de activare CAS (seria de licență din convenția de utilizare, de forma AB012-C345-D678-E910):"
	if has {
		prompt = "O cheie de activare CAS este deja setată pe acest calculator.\nIntroduceți o cheie nouă pentru a o înlocui, sau lăsați câmpul gol și apăsați OK pentru a o șterge:"
	}
	v, err := dialog.Input(ctx, title, prompt, "")
	if err != nil {
		return
	}
	switch {
	case v == "" && has:
		ok, err := dialog.Confirm(ctx, title, "Ștergeți cheia de activare CAS de pe acest calculator?")
		if err != nil || !ok {
			return
		}
		if err := c.dir.RemoveLicence(); err != nil {
			c.fail(ctx, "Cheia nu a putut fi ștearsă.\n\n"+err.Error())
			return
		}
		c.info(ctx, "Cheia de activare CAS a fost ștearsă.")
	case v == "":
		return
	default:
		if err := c.dir.SaveLicence(v); err != nil {
			c.fail(ctx, "Cheia nu a putut fi salvată.\n\n"+err.Error())
			return
		}
		c.info(ctx, "Cheia de activare CAS a fost salvată pe acest calculator.")
	}
	// hello carries licenceSet: reconnect so the App sees the change.
	if _, err := c.dir.Load(); err == nil {
		c.startAgent()
	}
}

func (c *controller) showCerts(ctx context.Context) {
	certs, err := c.ag.Certs(ctx)
	if err != nil {
		c.fail(ctx, "Certificatele nu au putut fi citite.\n\n"+err.Error())
		return
	}
	if len(certs) == 0 {
		c.info(ctx, "Niciun certificat cu cheie privată nu a fost găsit.\nIntroduceți token-ul și încercați din nou.")
		return
	}
	var b strings.Builder
	for i, ct := range certs {
		if i > 0 {
			b.WriteString("\n\n")
		}
		fmt.Fprintf(&b, "%s\nemis de %s\nvalabil până la %s · %s",
			dialog.Clean(ct.X509.Subject.CommonName, 120), dialog.Clean(ct.X509.Issuer.CommonName, 120),
			ct.X509.NotAfter.Local().Format("02.01.2006"), sourceLabel(ct.Source, ct.TokenLabel))
	}
	c.info(ctx, b.String())
}

func sourceLabel(src, label string) string {
	s := map[string]string{"pkcs11": "token USB", "cng": "Windows", "keychain": "Keychain", "file": "fișier (dezvoltare)"}[src]
	if s == "" {
		s = src
	}
	if label != "" {
		s += " „" + dialog.Clean(label, 60) + "”"
	}
	return s
}

func (c *controller) toggleAutostart() {
	on, _ := autostart.Enabled()
	var err error
	if on {
		err = autostart.Disable()
	} else if c.exe == "" {
		err = errors.New("calea executabilului este necunoscută")
	} else {
		err = autostart.Enable(c.exe)
	}
	if err != nil {
		c.log.Warn("autostart", "err", err)
		c.once(func(ctx context.Context) { c.fail(ctx, "Setarea nu a putut fi schimbată.\n\n"+err.Error()) })
	}
	if now, _ := autostart.Enabled(); now {
		c.autoItem.Check()
	} else {
		c.autoItem.Uncheck()
	}
}

func (c *controller) checkUpdate(ctx context.Context) {
	out, err := c.ag.CheckUpdate(ctx)
	switch {
	case errors.Is(err, agent.ErrNotRunning):
		c.info(ctx, "Asociați calculatorul pentru a primi actualizări.")
	case errors.Is(err, update.ErrJobsBusy):
		c.info(ctx, "O operațiune este în curs. Încercați din nou peste câteva minute.")
	case err != nil:
		c.log.Warn("verificare actualizări eșuată", "err", err)
		c.fail(ctx, "Verificarea actualizărilor a eșuat. Versiunea curentă rămâne activă.\n\n"+err.Error())
	case out.Installed:
		c.info(ctx, fmt.Sprintf("Versiunea %s a fost instalată. Agentul repornește.", out.Latest))
		update.Restart(c.exe)
	default:
		c.info(ctx, fmt.Sprintf("Aveți cea mai recentă versiune (%s).", c.version))
	}
}

func (c *controller) quit() {
	c.stopAgent()
	// Under launchd, a plain exit would be undone by KeepAlive=true (the
	// installer's plist). Remove the job for this session instead; it loads
	// again at the next login.
	if runtime.GOOS == "darwin" && os.Getenv("XPC_SERVICE_NAME") == autostart.Label {
		_ = exec.Command("launchctl", "remove", autostart.Label).Run()
	}
	systray.Quit()
}
