package api

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"
)

func TestSessionSignatureBytes(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	now := time.UnixMilli(1760000000000)
	req, err := SignSession("3f2c9a1e-0000-4000-8000-000000000001", priv, now)
	if err != nil {
		t.Fatal(err)
	}
	if req.TS != 1760000000000 {
		t.Fatalf("ts = %d", req.TS)
	}
	nb, err := base64.StdEncoding.DecodeString(req.Nonce)
	if err != nil || len(nb) != 16 {
		t.Fatalf("nonce must be 16 bytes std base64, got %q", req.Nonce)
	}
	// The exact string from protocol §2, built by hand here.
	want := "nm-agent-session\n" + "3f2c9a1e-0000-4000-8000-000000000001" + "\n" + "1760000000000" + "\n" + req.Nonce
	sig, err := base64.StdEncoding.DecodeString(req.Signature)
	if err != nil {
		t.Fatal(err)
	}
	if !ed25519.Verify(pub, []byte(want), sig) {
		t.Fatal("signature does not verify over the protocol string")
	}
	if ed25519.Verify(pub, []byte(want+"x"), sig) {
		t.Fatal("signature verified over a different string")
	}
}

func TestSessionEndpoint(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	revoked := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/agent/session" || r.Method != http.MethodPost {
			http.NotFound(w, r)
			return
		}
		var req SessionRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		sig, _ := base64.StdEncoding.DecodeString(req.Signature)
		msg := "nm-agent-session\n" + req.DeviceID + "\n" + strconv.FormatInt(req.TS, 10) + "\n" + req.Nonce
		if revoked || !ed25519.Verify(pub, []byte(msg), sig) {
			w.WriteHeader(401)
			w.Write([]byte(`{"error":"unauthorized"}`))
			return
		}
		json.NewEncoder(w).Encode(SessionResponse{Token: "tok", ExpiresAt: req.TS + 90000, HubURL: "ws://127.0.0.1:1/hub"})
	}))
	defer srv.Close()

	c, err := New(srv.URL) // http://127.0.0.1 is allowed for dev
	if err != nil {
		t.Fatal(err)
	}
	r, err := c.Session(context.Background(), "dev-1", priv)
	if err != nil || r.Token != "tok" {
		t.Fatalf("session: %v %+v", err, r)
	}
	revoked = true
	if _, err := c.Session(context.Background(), "dev-1", priv); !errors.Is(err, ErrUnauthorized) {
		t.Fatalf("want ErrUnauthorized, got %v", err)
	}
}

func TestValidateAppURL(t *testing.T) {
	ok := []string{"https://app.neuralmed.ro", "https://app.neuralmed.ro/", "http://localhost:3000", "http://127.0.0.1:3000"}
	bad := []string{"http://app.neuralmed.ro", "ftp://x", "https://user:pw@x.ro", "localhost:3000", "http://10.0.0.1"}
	for _, u := range ok {
		if _, err := ValidateAppURL(u); err != nil {
			t.Errorf("%s: %v", u, err)
		}
	}
	for _, u := range bad {
		if _, err := ValidateAppURL(u); err == nil {
			t.Errorf("%s: accepted", u)
		}
	}
	if _, err := ValidateHubURL("ws://hub.neuralmed.ro"); err == nil {
		t.Error("plain ws to a remote host accepted")
	}
	if _, err := ValidateHubURL("wss://hub.neuralmed.ro/ws"); err != nil {
		t.Error(err)
	}
}

func TestPairCodeInvalid(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(410)
		w.Write([]byte(`{"error":"code_invalid"}`))
	}))
	defer srv.Close()
	c, _ := New(srv.URL)
	if _, err := c.Pair(context.Background(), PairRequest{Code: "ABCD-EFGH"}); !errors.Is(err, ErrCodeInvalid) {
		t.Fatalf("got %v", err)
	}
}

// skewServer has its own clock and enforces protocol §2's ±60 s window.
func skewServer(t *testing.T, pub ed25519.PublicKey, serverNow func() int64, calls *int) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*calls++
		var req SessionRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		sig, _ := base64.StdEncoding.DecodeString(req.Signature)
		msg := "nm-agent-session\n" + req.DeviceID + "\n" + strconv.FormatInt(req.TS, 10) + "\n" + req.Nonce
		if !ed25519.Verify(pub, []byte(msg), sig) {
			w.WriteHeader(401)
			w.Write([]byte(`{"error":"unauthorized"}`))
			return
		}
		now := serverNow()
		if d := req.TS - now; d > 60000 || d < -60000 {
			w.WriteHeader(401)
			w.Write([]byte(`{"error":"clock_skew","serverTime":` + strconv.FormatInt(now, 10) + `}`))
			return
		}
		json.NewEncoder(w).Encode(SessionResponse{Token: "tok", ExpiresAt: now + 90000})
	}))
}

func TestSessionClockSkewRecovery(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	local := time.UnixMilli(1760000000000)
	skew := 2 * time.Hour // server is 2 h ahead of this PC
	calls := 0
	srv := skewServer(t, pub, func() int64 { return local.Add(skew).UnixMilli() }, &calls)
	defer srv.Close()
	c, _ := New(srv.URL)
	c.Now = func() time.Time { return local }

	// First call: skewed, then one immediate retry with the server's clock.
	if _, err := c.Session(context.Background(), "dev", priv); err != nil {
		t.Fatalf("Session: %v", err)
	}
	if calls != 2 {
		t.Fatalf("calls = %d, want 2 (one retry)", calls)
	}
	if c.ClockOffset() != skew {
		t.Fatalf("offset = %v, want %v", c.ClockOffset(), skew)
	}
	// Later calls reuse the offset: no extra round trip.
	local = local.Add(45 * time.Second)
	if _, err := c.Session(context.Background(), "dev", priv); err != nil || calls != 3 {
		t.Fatalf("second Session: %v, calls %d", err, calls)
	}
	// The server clock moves again (e.g. the PC clock got fixed): recompute.
	skew = -10 * time.Minute
	if _, err := c.Session(context.Background(), "dev", priv); err != nil || calls != 5 {
		t.Fatalf("after clock change: %v, calls %d", err, calls)
	}
	if c.ClockOffset() != skew {
		t.Fatalf("offset = %v, want %v", c.ClockOffset(), skew)
	}
}

func TestSessionClockSkewNotTerminal(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	calls := 0
	// A server whose clock jumps on every request never accepts: the agent
	// gets a ClockSkewError (retry later), never ErrUnauthorized.
	n := int64(0)
	srv := skewServer(t, pub, func() int64 { n++; return 1760000000000 + n*int64(time.Hour/time.Millisecond) }, &calls)
	defer srv.Close()
	c, _ := New(srv.URL)
	_, err := c.Session(context.Background(), "dev", priv)
	var cs *ClockSkewError
	if !errors.As(err, &cs) || errors.Is(err, ErrUnauthorized) {
		t.Fatalf("want *ClockSkewError, got %v", err)
	}
	if calls != 2 {
		t.Fatalf("calls = %d, want exactly one retry", calls)
	}
	// A bad signature is still terminal.
	_, other, _ := ed25519.GenerateKey(rand.Reader)
	if _, err := c.Session(context.Background(), "dev", other); !errors.Is(err, ErrUnauthorized) {
		t.Fatalf("want ErrUnauthorized, got %v", err)
	}
}
