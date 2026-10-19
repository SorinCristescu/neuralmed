// Package hub is the agent's WebSocket client for the agent hub (protocol §4).
// It dials out with a Bearer token, sends hello, renews every 45 s, runs jobs
// and reconnects with jittered backoff (1 s doubling to 60 s). It stops on
// close code 4403 (revoked), 4409 (replaced) or a 401 from /session.
package hub

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"github.com/neuralmed/cnas-agent/internal/api"
	"github.com/neuralmed/cnas-agent/internal/protocol"
)

var (
	// ErrRevoked: the hub closed with 4403, or /session answered 401.
	ErrRevoked = errors.New("Calculator deconectat de administrator")
	// ErrReplaced: the hub closed with 4409, i.e. another process connected
	// with this device's key.
	ErrReplaced = errors.New("altă instanță a agentului s-a conectat cu aceeași identitate")
)

// TokenSource fetches a fresh hub token (POST /session). It must return an
// error wrapping api.ErrUnauthorized on 401.
type TokenSource interface {
	Fresh(ctx context.Context) (token, hubURL string, err error)
}

// Handler executes one job.
type Handler interface {
	Handle(ctx context.Context, job protocol.Job) protocol.Result
}

// HandlerFunc adapts a function to Handler.
type HandlerFunc func(ctx context.Context, job protocol.Job) protocol.Result

func (f HandlerFunc) Handle(ctx context.Context, job protocol.Job) protocol.Result {
	return f(ctx, job)
}

// State is the connection state shown in the tray.
type State int

const (
	StateConnecting State = iota // dialling or backing off
	StateConnected
	StateRevoked
	StateReplaced
)

// ErrJobRunning is returned by PauseJobs while a job is executing.
var ErrJobRunning = errors.New("un job este în curs")

// Client is the hub connection loop.
type Client struct {
	Tokens       TokenSource
	Handler      Handler
	AgentVersion string
	Log          *slog.Logger

	// OnConnected runs (in its own goroutine) after each successful hello.
	OnConnected func(ctx context.Context)
	// LicenceSet reports, for hello, whether a CAS licence key is set (§10.4).
	LicenceSet func() bool
	// OnState is called on every state change (from the Run goroutine).
	OnState func(State)

	// Tunables; zero means the protocol default.
	RenewEvery  time.Duration // 45 s
	MinBackoff  time.Duration // 1 s
	MaxBackoff  time.Duration // 60 s
	StableAfter time.Duration // a connection that lived this long resets backoff (60 s)
	JobTimeout  time.Duration // 3 min
	QueueSize   int           // jobs waiting behind the running one (32); overflow → busy
	HTTPClient  *http.Client  // for the upgrade request

	sleep func(ctx context.Context, d time.Duration) error // tests

	jobMu sync.Mutex // held while a job runs, or while an update installs
}

// PauseJobs runs fn with job execution blocked. If a job is running it
// returns ErrJobRunning without calling fn. Jobs that arrive meanwhile wait.
// The self-updater uses it so it never replaces the binary mid-job.
func (c *Client) PauseJobs(fn func() error) error {
	if !c.jobMu.TryLock() {
		return ErrJobRunning
	}
	defer c.jobMu.Unlock()
	return fn()
}

func (c *Client) setState(s State) {
	if c.OnState != nil {
		c.OnState(s)
	}
}

func (c *Client) defaults() {
	if c.RenewEvery == 0 {
		c.RenewEvery = 45 * time.Second
	}
	if c.MinBackoff == 0 {
		c.MinBackoff = time.Second
	}
	if c.MaxBackoff == 0 {
		c.MaxBackoff = 60 * time.Second
	}
	if c.StableAfter == 0 {
		c.StableAfter = 60 * time.Second
	}
	if c.QueueSize == 0 {
		c.QueueSize = 32
	}
	if c.JobTimeout == 0 {
		c.JobTimeout = 3 * time.Minute
	}
	if c.Log == nil {
		c.Log = slog.New(slog.DiscardHandler)
	}
	if c.sleep == nil {
		c.sleep = sleepCtx
	}
}

// Run connects and serves until ctx is done, the device is revoked
// (ErrRevoked) or replaced (ErrReplaced).
func (c *Client) Run(ctx context.Context) error {
	c.defaults()
	backoff := c.MinBackoff
	for {
		started := time.Now()
		c.setState(StateConnecting)
		err := c.session(ctx)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if errors.Is(err, ErrRevoked) {
			c.setState(StateRevoked)
			return err
		}
		if errors.Is(err, ErrReplaced) {
			c.setState(StateReplaced)
			return err
		}
		c.setState(StateConnecting)
		if time.Since(started) >= c.StableAfter {
			backoff = c.MinBackoff
		}
		d := jitter(backoff)
		c.Log.Warn("hub: conexiune pierdută, reîncerc", "err", err, "in", d.Round(time.Millisecond))
		if err := c.sleep(ctx, d); err != nil {
			return err
		}
		backoff = min(backoff*2, c.MaxBackoff)
	}
}

// jitter returns d scaled by a random factor in [0.5, 1.0].
func jitter(d time.Duration) time.Duration {
	return d/2 + time.Duration(rand.Int64N(int64(d/2)+1))
}

func sleepCtx(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

// session runs one connection. It always returns a non-nil error.
func (c *Client) session(ctx context.Context) error {
	token, hubURL, err := c.Tokens.Fresh(ctx)
	if errors.Is(err, api.ErrUnauthorized) {
		return ErrRevoked
	}
	if err != nil {
		return fmt.Errorf("session: %w", err)
	}
	if hubURL, err = api.ValidateHubURL(hubURL); err != nil {
		return err
	}

	dctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	hdr := http.Header{}
	hdr.Set("Authorization", "Bearer "+token)
	conn, resp, err := websocket.Dial(dctx, hubURL, &websocket.DialOptions{HTTPHeader: hdr, HTTPClient: c.HTTPClient})
	cancel()
	if err != nil {
		if resp != nil {
			return fmt.Errorf("dial: HTTP %d: %w", resp.StatusCode, err)
		}
		return fmt.Errorf("dial: %w", err)
	}
	defer conn.CloseNow()
	conn.SetReadLimit(4 << 20)

	sctx, scancel := context.WithCancelCause(ctx)
	defer scancel(nil)

	if err := wsjson.Write(sctx, conn, protocol.HelloMsg{Type: "hello", AgentVersion: c.AgentVersion, LicenceSet: c.LicenceSet != nil && c.LicenceSet()}); err != nil {
		return fmt.Errorf("hello: %w", err)
	}
	c.Log.Info("hub: conectat")
	c.setState(StateConnected)
	if c.OnConnected != nil {
		go c.OnConnected(sctx)
	}

	var wg sync.WaitGroup
	defer wg.Wait()

	// Renew loop.
	wg.Add(1)
	go func() {
		defer wg.Done()
		if err := c.renewLoop(sctx, conn); err != nil {
			scancel(err)
			if errors.Is(err, ErrRevoked) {
				conn.Close(websocket.StatusNormalClosure, "revoked")
			} else {
				conn.CloseNow()
			}
		}
	}()

	// Jobs run one at a time: they may open dialogs and touch a single token.
	jobs := make(chan protocol.Job, c.QueueSize)
	wg.Add(1)
	go func() {
		defer wg.Done()
		for {
			select {
			case <-sctx.Done():
				return
			case j := <-jobs:
				c.runJob(sctx, conn, j)
			}
		}
	}()

	for {
		var msg protocol.HubMsg
		err := wsjson.Read(sctx, conn, &msg)
		if err != nil {
			scancel(err)
			if cause := context.Cause(sctx); errors.Is(cause, ErrRevoked) {
				return ErrRevoked
			}
			switch websocket.CloseStatus(err) {
			case protocol.CloseRevoked:
				return ErrRevoked
			case protocol.CloseReplaced:
				return ErrReplaced
			}
			return fmt.Errorf("read: %w", err)
		}
		switch msg.Type {
		case "job":
			if msg.Job == nil || msg.Job.ID == "" {
				c.Log.Warn("hub: job fără id, ignorat")
				continue
			}
			select {
			case jobs <- *msg.Job:
			default:
				c.writeResult(sctx, conn, msg.Job.ID, protocol.Failure(protocol.CodeBusy, "agent ocupat"))
			}
		default:
			c.Log.Debug("hub: mesaj necunoscut ignorat", "type", msg.Type)
		}
	}
}

func (c *Client) renewLoop(ctx context.Context, conn *websocket.Conn) error {
	next := c.RenewEvery
	for {
		if err := c.sleep(ctx, next); err != nil {
			return nil
		}
		token, _, err := c.Tokens.Fresh(ctx)
		if errors.Is(err, api.ErrUnauthorized) {
			return ErrRevoked
		}
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			// The token lives 90 s; retry soon, the hub closes with 4401 if we
			// never make it.
			c.Log.Warn("hub: reînnoire eșuată, reîncerc", "err", err)
			next = min(5*time.Second, c.RenewEvery)
			continue
		}
		if err := wsjson.Write(ctx, conn, protocol.RenewMsg{Type: "renew", Token: token}); err != nil {
			return fmt.Errorf("renew: %w", err)
		}
		c.Log.Debug("hub: token reînnoit")
		next = c.RenewEvery
	}
}

func (c *Client) runJob(ctx context.Context, conn *websocket.Conn, j protocol.Job) {
	c.jobMu.Lock()
	defer c.jobMu.Unlock()
	jctx, cancel := context.WithTimeout(ctx, c.JobTimeout)
	defer cancel()
	c.Log.Info("job primit", "id", j.ID, "kind", j.Kind) // never the payload
	var r protocol.Result
	func() {
		defer func() {
			if p := recover(); p != nil {
				c.Log.Error("job panic", "id", j.ID, "kind", j.Kind)
				r = protocol.Failure(protocol.CodeInternal, "eroare internă")
			}
		}()
		r = c.Handler.Handle(jctx, j)
	}()
	if r.OK {
		c.Log.Info("job reușit", "id", j.ID, "kind", j.Kind)
	} else if r.Error != nil {
		c.Log.Info("job eșuat", "id", j.ID, "kind", j.Kind, "code", r.Error.Code)
	}
	c.writeResult(ctx, conn, j.ID, r)
}

func (c *Client) writeResult(ctx context.Context, conn *websocket.Conn, jobID string, r protocol.Result) {
	wctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	msg := protocol.NewResultMsg(jobID, r)
	b, err := json.Marshal(msg)
	if err != nil {
		b, _ = json.Marshal(protocol.NewResultMsg(jobID, protocol.Failure(protocol.CodeInternal, "rezultat necodificabil")))
	}
	if err := conn.Write(wctx, websocket.MessageText, b); err != nil {
		c.Log.Warn("hub: rezultat netrimis", "id", jobID, "err", err)
	}
}
