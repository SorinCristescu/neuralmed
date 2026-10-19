package update

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/rand/v2"
	"net/http"
	"net/url"
	"time"

	"github.com/neuralmed/cnas-agent/internal/api"
)

// MaxBinarySize caps a download.
const MaxBinarySize = 256 << 20

// ErrJobsBusy: a job was running, so the install was postponed.
var ErrJobsBusy = errors.New("un job este în curs; actualizarea este amânată")

// BusyRetry is how soon Loop retries after ErrJobsBusy.
var BusyRetry = 5 * time.Minute

// Outcome of one check.
type Outcome struct {
	Latest    string // version the App offered ("" when none published)
	Installed bool   // the new binary is in place; the caller must restart
}

// Checker polls the App for releases and installs verified ones.
type Checker struct {
	Client   *api.Client
	Token    func(ctx context.Context) (string, error) // current session token
	Current  string                                    // this binary's version
	Platform string                                    // §9.1 id; "" disables updates
	// Install puts verified bytes in place. It runs with jobs paused.
	Install func(data []byte) error
	// PauseJobs runs fn only when no job is running (hub.Client.PauseJobs);
	// it must return an error wrapping ErrJobsBusy when one is.
	PauseJobs func(fn func() error) error
	Log       *slog.Logger
}

func (c *Checker) log() *slog.Logger {
	if c.Log == nil {
		return slog.New(slog.DiscardHandler)
	}
	return c.Log
}

// Check runs one update check. Any error leaves the current binary alone.
func (c *Checker) Check(ctx context.Context) (Outcome, error) {
	if c.Platform == "" {
		return Outcome{}, errors.New("actualizările nu sunt disponibile pe această platformă")
	}
	rel, err := c.latest(ctx)
	if err != nil || rel == nil {
		return Outcome{}, err
	}
	out := Outcome{Latest: rel.Version}
	if !Newer(rel.Version, c.Current) {
		return out, nil
	}
	// Check the signature before spending bandwidth.
	if err := CheckSignature(*rel, c.Platform); err != nil {
		return out, err
	}
	data, err := c.download(ctx, rel.URL)
	if err != nil {
		return out, err
	}
	if err := Verify(*rel, c.Platform, c.Current, data); err != nil {
		return out, err
	}
	install := func() error { return c.Install(data) }
	if c.PauseJobs != nil {
		err = c.PauseJobs(install)
	} else {
		err = install()
	}
	if err != nil {
		return out, err
	}
	c.log().Info("actualizare instalată", "from", c.Current, "to", rel.Version)
	out.Installed = true
	return out, nil
}

func (c *Checker) latest(ctx context.Context) (*Release, error) {
	tok, err := c.Token(ctx)
	if err != nil {
		return nil, err
	}
	u := c.Client.App + "/api/agent/releases/latest?platform=" + url.QueryEscape(c.Platform)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Accept", "application/json")
	resp, err := c.Client.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusNoContent:
		return nil, nil
	case http.StatusOK:
	case http.StatusUnauthorized:
		return nil, api.ErrUnauthorized
	default:
		return nil, fmt.Errorf("releases/latest: HTTP %d", resp.StatusCode)
	}
	var rel Release
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<16)).Decode(&rel); err != nil {
		return nil, fmt.Errorf("releases/latest: %w", err)
	}
	return &rel, nil
}

// download fetches the signed storage URL. Its host is not trusted either:
// integrity comes from the signature, so any https URL is acceptable.
func (c *Checker) download(ctx context.Context, raw string) ([]byte, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || (u.Scheme != "https" && !(u.Scheme == "http" && api.IsLoopback(u.Hostname()))) {
		return nil, fmt.Errorf("URL de descărcare invalid")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	hc := &http.Client{Timeout: 10 * time.Minute}
	resp, err := hc.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("descărcare: HTTP %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, MaxBinarySize+1))
	if err != nil {
		return nil, err
	}
	if len(data) > MaxBinarySize {
		return nil, errors.New("descărcare: fișier prea mare")
	}
	return data, nil
}

// Schedule is §9.4's timing: first check 2 min after start, then every 6 h
// with ±10 % jitter.
type Schedule struct {
	First, Every time.Duration
}

// DefaultSchedule is the protocol schedule.
var DefaultSchedule = Schedule{First: 2 * time.Minute, Every: 6 * time.Hour}

// Next returns the delay before check number n (0-based).
func (s Schedule) Next(n int) time.Duration {
	if n == 0 {
		return s.First
	}
	j := time.Duration(rand.Int64N(int64(s.Every/5)+1)) - s.Every/10
	return s.Every + j
}

// Loop checks on the schedule, and whenever now receives. It calls restart
// after a successful install. Failures are logged and the old version keeps
// running.
func (c *Checker) Loop(ctx context.Context, s Schedule, now <-chan struct{}, restart func()) {
	var retry time.Duration
	for n := 0; ; n++ {
		d := s.Next(n)
		if retry > 0 {
			d, retry = retry, 0
		}
		t := time.NewTimer(d)
		select {
		case <-ctx.Done():
			t.Stop()
			return
		case <-t.C:
		case <-now:
			t.Stop()
		}
		out, err := c.Check(ctx)
		if errors.Is(err, ErrJobsBusy) {
			retry = BusyRetry
		}
		if err != nil {
			c.log().Warn("verificare actualizări eșuată; rămâne versiunea curentă", "err", err)
			continue
		}
		if out.Installed && restart != nil {
			restart()
			return
		}
	}
}
