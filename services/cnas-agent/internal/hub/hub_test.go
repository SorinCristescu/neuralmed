package hub

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"github.com/neuralmed/cnas-agent/internal/api"
	"github.com/neuralmed/cnas-agent/internal/protocol"
)

type fakeTokens struct {
	url   string
	n     atomic.Int32
	fail  atomic.Bool // 401
	mu    sync.Mutex
	calls []string
}

func (f *fakeTokens) Fresh(context.Context) (string, string, error) {
	if f.fail.Load() {
		return "", "", fmt.Errorf("session: %w", api.ErrUnauthorized)
	}
	t := fmt.Sprintf("t%d", f.n.Add(1))
	f.mu.Lock()
	f.calls = append(f.calls, t)
	f.mu.Unlock()
	return t, f.url, nil
}

// hubServer runs fn for each accepted connection, after checking the bearer
// header and reading hello.
type hubServer struct {
	*httptest.Server
	conns atomic.Int32
	auths chan string
}

func newHub(t *testing.T, fn func(n int, c *websocket.Conn)) (*hubServer, *fakeTokens) {
	h := &hubServer{auths: make(chan string, 16)}
	h.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth := r.Header.Get("Authorization")
		if !strings.HasPrefix(auth, "Bearer t") {
			http.Error(w, "no", http.StatusUnauthorized)
			return
		}
		h.auths <- auth
		c, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer c.CloseNow()
		n := int(h.conns.Add(1))
		var hello protocol.HelloMsg
		if err := wsjson.Read(r.Context(), c, &hello); err != nil || hello.Type != "hello" || hello.AgentVersion != "0.1.0" {
			t.Errorf("bad hello: %+v %v", hello, err)
			return
		}
		fn(n, c)
	}))
	t.Cleanup(h.Close)
	return h, &fakeTokens{url: "ws" + strings.TrimPrefix(h.URL, "http")}
}

func newClient(tok TokenSource, h Handler) *Client {
	if h == nil {
		h = HandlerFunc(func(context.Context, protocol.Job) protocol.Result { return protocol.Success(nil) })
	}
	return &Client{Tokens: tok, Handler: h, AgentVersion: "0.1.0", MinBackoff: 10 * time.Millisecond, MaxBackoff: 40 * time.Millisecond}
}

func runWithTimeout(t *testing.T, c *Client) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return c.Run(ctx)
}

func TestJobRoundTrip(t *testing.T) {
	got := make(chan protocol.ResultMsg, 1)
	h, tok := newHub(t, func(_ int, c *websocket.Conn) {
		ctx := context.Background()
		wsjson.Write(ctx, c, map[string]any{"type": "job", "job": map[string]any{"id": "job-1", "kind": "echo", "payload": map[string]any{"a": 1}}})
		var res protocol.ResultMsg
		var raw json.RawMessage
		if err := wsjson.Read(ctx, c, &raw); err != nil {
			t.Error(err)
			return
		}
		json.Unmarshal(raw, &res)
		got <- res
		if !strings.Contains(string(raw), `"result":{"echo":"echo"}`) {
			t.Errorf("raw result %s", raw)
		}
		c.Close(protocol.CloseRevoked, "done")
	})
	_ = h
	handler := HandlerFunc(func(_ context.Context, j protocol.Job) protocol.Result {
		return protocol.Success(map[string]string{"echo": j.Kind})
	})
	err := runWithTimeout(t, newClient(tok, handler))
	if !errors.Is(err, ErrRevoked) {
		t.Fatalf("Run = %v", err)
	}
	r := <-got
	if r.Type != "result" || r.JobID != "job-1" || !r.OK {
		t.Fatalf("result %+v", r)
	}
	if a := <-h.auths; a != "Bearer t1" {
		t.Fatalf("auth header %q", a)
	}
}

func TestRenew(t *testing.T) {
	renewed := make(chan string, 4)
	_, tok := newHub(t, func(_ int, c *websocket.Conn) {
		ctx := context.Background()
		for i := 0; i < 2; i++ {
			var m protocol.RenewMsg
			if err := wsjson.Read(ctx, c, &m); err != nil || m.Type != "renew" {
				t.Errorf("want renew, got %+v %v", m, err)
				return
			}
			renewed <- m.Token
		}
		c.Close(protocol.CloseRevoked, "")
	})
	c := newClient(tok, nil)
	c.RenewEvery = 30 * time.Millisecond
	if err := runWithTimeout(t, c); !errors.Is(err, ErrRevoked) {
		t.Fatalf("Run = %v", err)
	}
	// t1 dialled; renews carry fresh tokens from /session.
	if a, b := <-renewed, <-renewed; a != "t2" || b != "t3" {
		t.Fatalf("renew tokens %q %q", a, b)
	}
}

func TestStopsOn4403(t *testing.T) {
	h, tok := newHub(t, func(_ int, c *websocket.Conn) {
		c.Close(protocol.CloseRevoked, "revoked")
	})
	if err := runWithTimeout(t, newClient(tok, nil)); !errors.Is(err, ErrRevoked) {
		t.Fatalf("Run = %v", err)
	}
	time.Sleep(50 * time.Millisecond) // would-be reconnect window
	if n := h.conns.Load(); n != 1 {
		t.Fatalf("reconnected after 4403: %d connections", n)
	}
}

func TestStopsOnSession401(t *testing.T) {
	h, tok := newHub(t, func(int, *websocket.Conn) {})
	tok.fail.Store(true)
	if err := runWithTimeout(t, newClient(tok, nil)); !errors.Is(err, ErrRevoked) {
		t.Fatalf("Run = %v", err)
	}
	if h.conns.Load() != 0 {
		t.Fatal("dialled without a token")
	}
}

func TestRenew401Stops(t *testing.T) {
	_, tok := newHub(t, func(_ int, c *websocket.Conn) {
		tok := c // keep reading until the agent closes
		for {
			if _, _, err := tok.Read(context.Background()); err != nil {
				return
			}
		}
	})
	c := newClient(tok, nil)
	c.RenewEvery = 20 * time.Millisecond
	go func() { time.Sleep(30 * time.Millisecond); tok.fail.Store(true) }()
	if err := runWithTimeout(t, c); !errors.Is(err, ErrRevoked) {
		t.Fatalf("Run = %v", err)
	}
}

func TestReconnectAfterDrop(t *testing.T) {
	h, tok := newHub(t, func(n int, c *websocket.Conn) {
		switch n {
		case 1:
			c.CloseNow() // network drop
		case 2:
			c.Close(4401, "token expired") // reconnect too
		default:
			c.Close(protocol.CloseRevoked, "")
		}
	})
	if err := runWithTimeout(t, newClient(tok, nil)); !errors.Is(err, ErrRevoked) {
		t.Fatalf("Run = %v", err)
	}
	if n := h.conns.Load(); n != 3 {
		t.Fatalf("connections = %d, want 3", n)
	}
	// Each connection used a fresh token.
	for i := 1; i <= 3; i++ {
		if a := <-h.auths; a != fmt.Sprintf("Bearer t%d", i) {
			t.Fatalf("conn %d auth %q", i, a)
		}
	}
}

func TestReplacedStops(t *testing.T) {
	_, tok := newHub(t, func(_ int, c *websocket.Conn) { c.Close(protocol.CloseReplaced, "") })
	if err := runWithTimeout(t, newClient(tok, nil)); !errors.Is(err, ErrReplaced) {
		t.Fatalf("Run = %v", err)
	}
}

func TestJitterBounds(t *testing.T) {
	for i := 0; i < 1000; i++ {
		d := jitter(8 * time.Second)
		if d < 4*time.Second || d > 8*time.Second {
			t.Fatalf("jitter %v out of [4s,8s]", d)
		}
	}
}

// clock_skew from /session is not a revocation: back off and retry.
type skewOnce struct {
	*fakeTokens
	done atomic.Bool
}

func (s *skewOnce) Fresh(ctx context.Context) (string, string, error) {
	if !s.done.Swap(true) {
		return "", "", &api.ClockSkewError{ServerTime: time.Now().Add(time.Hour).UnixMilli(), ReceivedAt: time.Now()}
	}
	return s.fakeTokens.Fresh(ctx)
}

func TestClockSkewIsNotRevocation(t *testing.T) {
	h, tok := newHub(t, func(_ int, c *websocket.Conn) { c.Close(protocol.CloseRevoked, "") })
	if err := runWithTimeout(t, newClient(&skewOnce{fakeTokens: tok}, nil)); !errors.Is(err, ErrRevoked) {
		t.Fatalf("Run = %v", err)
	}
	if h.conns.Load() != 1 {
		t.Fatal("agent did not connect after a clock_skew answer")
	}
}

func TestBusyWhenQueueFull(t *testing.T) {
	release := make(chan struct{})
	results := make(chan protocol.ResultMsg, 3)
	_, tok := newHub(t, func(_ int, c *websocket.Conn) {
		ctx := context.Background()
		for _, id := range []string{"a", "b", "c"} {
			wsjson.Write(ctx, c, map[string]any{"type": "job", "job": map[string]any{"id": id, "kind": "slow", "payload": map[string]any{}}})
			time.Sleep(20 * time.Millisecond) // let "a" start before "b" queues
		}
		var r protocol.ResultMsg
		if err := wsjson.Read(ctx, c, &r); err != nil {
			t.Error(err)
			return
		}
		results <- r
		close(release)
		for i := 0; i < 2; i++ {
			if err := wsjson.Read(ctx, c, &r); err != nil {
				t.Error(err)
				return
			}
			results <- r
		}
		c.Close(protocol.CloseRevoked, "")
	})
	handler := HandlerFunc(func(ctx context.Context, j protocol.Job) protocol.Result {
		<-release
		return protocol.Success(nil)
	})
	c := newClient(tok, handler)
	c.QueueSize = 1
	if err := runWithTimeout(t, c); !errors.Is(err, ErrRevoked) {
		t.Fatalf("Run = %v", err)
	}
	first := <-results
	if first.JobID != "c" || first.OK || first.Error.Code != protocol.CodeBusy {
		t.Fatalf("want busy for job c first, got %+v", first)
	}
	for i := 0; i < 2; i++ {
		if r := <-results; !r.OK {
			t.Fatalf("queued job failed: %+v", r)
		}
	}
}

func TestPauseJobsRefusedDuringJob(t *testing.T) {
	started, release := make(chan struct{}), make(chan struct{})
	var c *Client
	pauseErr := make(chan error, 1)
	_, tok := newHub(t, func(_ int, conn *websocket.Conn) {
		ctx := context.Background()
		wsjson.Write(ctx, conn, map[string]any{"type": "job", "job": map[string]any{"id": "j", "kind": "slow", "payload": map[string]any{}}})
		<-started
		pauseErr <- c.PauseJobs(func() error { return nil })
		close(release)
		var r protocol.ResultMsg
		wsjson.Read(ctx, conn, &r)
		conn.Close(protocol.CloseRevoked, "")
	})
	c = newClient(tok, HandlerFunc(func(context.Context, protocol.Job) protocol.Result {
		close(started)
		<-release
		return protocol.Success(nil)
	}))
	if err := runWithTimeout(t, c); !errors.Is(err, ErrRevoked) {
		t.Fatalf("Run = %v", err)
	}
	if err := <-pauseErr; !errors.Is(err, ErrJobRunning) {
		t.Fatalf("PauseJobs during a job = %v", err)
	}
	if err := c.PauseJobs(func() error { return nil }); err != nil {
		t.Fatalf("PauseJobs when idle = %v", err)
	}
}

func TestHelloCarriesLicenceSet(t *testing.T) {
	got := make(chan bool, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer c.CloseNow()
		var hello map[string]any
		wsjson.Read(r.Context(), c, &hello)
		v, _ := hello["licenceSet"].(bool)
		got <- v
		c.Close(protocol.CloseRevoked, "")
	}))
	defer srv.Close()
	tok := &fakeTokens{url: "ws" + strings.TrimPrefix(srv.URL, "http")}
	c := newClient(tok, nil)
	c.LicenceSet = func() bool { return true }
	runWithTimeout(t, c)
	if !<-got {
		t.Fatal("hello.licenceSet = false, want true")
	}
}
