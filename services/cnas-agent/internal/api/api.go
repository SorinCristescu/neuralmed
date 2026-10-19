// Package api is the HTTP client for the App's /api/agent/* endpoints
// (protocol §1–§3).
package api

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/neuralmed/cnas-agent/internal/protocol"
)

var (
	// ErrUnauthorized is a 401 from /session or /inventory: bad signature,
	// stale ts, or a revoked device. The agent must stop.
	ErrUnauthorized = errors.New("unauthorized")
	// ErrCodeInvalid is a 410 from /pair: unknown, used or expired code.
	ErrCodeInvalid = errors.New("code_invalid")
)

// StatusError is any other non-2xx answer.
type StatusError struct {
	Status int
	Code   string
}

func (e *StatusError) Error() string {
	if e.Code != "" {
		return fmt.Sprintf("HTTP %d: %s", e.Status, e.Code)
	}
	return fmt.Sprintf("HTTP %d", e.Status)
}

// IsLoopback reports whether host (no port) is localhost / 127.0.0.1 / ::1.
func IsLoopback(host string) bool {
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// ValidateAppURL accepts https://… and, for development only,
// http://localhost / 127.0.0.1 / [::1]. It returns the URL without a trailing
// slash.
func ValidateAppURL(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return "", fmt.Errorf("URL invalid: %q", raw)
	}
	if u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return "", fmt.Errorf("URL invalid: %q", raw)
	}
	switch u.Scheme {
	case "https":
	case "http":
		if !IsLoopback(u.Hostname()) {
			return "", fmt.Errorf("doar https:// este permis (http doar pentru localhost): %q", raw)
		}
	default:
		return "", fmt.Errorf("doar https:// este permis: %q", raw)
	}
	return strings.TrimRight(u.String(), "/"), nil
}

// ValidateHubURL accepts wss://… and ws:// for loopback hosts only.
func ValidateHubURL(raw string) (string, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.User != nil {
		return "", fmt.Errorf("hubUrl invalid: %q", raw)
	}
	switch u.Scheme {
	case "wss":
	case "ws":
		if !IsLoopback(u.Hostname()) {
			return "", fmt.Errorf("hubUrl must be wss://: %q", raw)
		}
	default:
		return "", fmt.Errorf("hubUrl must be wss://: %q", raw)
	}
	return u.String(), nil
}

// Client talks to one App.
type Client struct {
	App  string // validated base URL, no trailing slash
	HTTP *http.Client
	// Now is the local clock (tests override it).
	Now func() time.Time

	mu     sync.Mutex
	offset time.Duration // server time minus local time, learnt from clock_skew
}

// New validates app and returns a client with sane timeouts.
func New(app string) (*Client, error) {
	a, err := ValidateAppURL(app)
	if err != nil {
		return nil, err
	}
	return &Client{
		App: a,
		HTTP: &http.Client{
			Timeout: 20 * time.Second,
			// Never follow a redirect off to another scheme/host silently.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		Now: time.Now,
	}, nil
}

// PairRequest is the body of POST /api/agent/pair.
type PairRequest struct {
	Code         string `json:"code"`
	PublicKey    string `json:"publicKey"`
	Name         string `json:"name"`
	Platform     string `json:"platform"`
	AgentVersion string `json:"agentVersion"`
}

// PairResponse is the 200 body of /pair.
type PairResponse struct {
	DeviceID     string `json:"deviceId"`
	PracticeName string `json:"practiceName"`
	HubURL       string `json:"hubUrl"`
}

// Pair redeems a pairing code (§1).
func (c *Client) Pair(ctx context.Context, req PairRequest) (*PairResponse, error) {
	var out PairResponse
	if err := c.post(ctx, "/api/agent/pair", "", req, &out); err != nil {
		return nil, err
	}
	if out.DeviceID == "" {
		return nil, errors.New("pair: răspuns fără deviceId")
	}
	if _, err := ValidateHubURL(out.HubURL); err != nil {
		return nil, err
	}
	return &out, nil
}

// SessionRequest is the body of POST /api/agent/session.
type SessionRequest struct {
	DeviceID  string `json:"deviceId"`
	TS        int64  `json:"ts"`
	Nonce     string `json:"nonce"`
	Signature string `json:"signature"`
}

// SessionResponse is the 200 body of /session.
type SessionResponse struct {
	Token     string `json:"token"`
	ExpiresAt int64  `json:"expiresAt"`
	HubURL    string `json:"hubUrl"`
}

// SignSession builds a signed /session request (§2).
func SignSession(deviceID string, key ed25519.PrivateKey, now time.Time) (SessionRequest, error) {
	nb := make([]byte, 16)
	if _, err := rand.Read(nb); err != nil {
		return SessionRequest{}, err
	}
	nonce := base64.StdEncoding.EncodeToString(nb)
	ts := now.UnixMilli()
	sig := ed25519.Sign(key, protocol.SessionMessage(deviceID, ts, nonce))
	return SessionRequest{
		DeviceID:  deviceID,
		TS:        ts,
		Nonce:     nonce,
		Signature: base64.StdEncoding.EncodeToString(sig),
	}, nil
}

// ClockSkewError is a 401 {"error":"clock_skew","serverTime":…} from
// /session. It is not a revocation.
type ClockSkewError struct {
	ServerTime int64     // unix ms, as sent by the App
	ReceivedAt time.Time // local clock when the answer arrived
}

func (e *ClockSkewError) Error() string {
	return fmt.Sprintf("clock_skew: server time %s, local %s",
		time.UnixMilli(e.ServerTime).UTC().Format(time.RFC3339), e.ReceivedAt.UTC().Format(time.RFC3339))
}

// Offset is server time minus local time at receipt.
func (e *ClockSkewError) Offset() time.Duration {
	return time.UnixMilli(e.ServerTime).Sub(e.ReceivedAt)
}

// ClockOffset is the server-minus-local offset currently applied to session
// timestamps.
func (c *Client) ClockOffset() time.Duration {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.offset
}

func (c *Client) setOffset(d time.Duration) {
	c.mu.Lock()
	c.offset = d
	c.mu.Unlock()
}

// serverNow is the local clock corrected by the learnt offset.
func (c *Client) serverNow() time.Time { return c.now().Add(c.ClockOffset()) }

// Session fetches a fresh hub token (§2). A 401 "unauthorized" is
// ErrUnauthorized (terminal). A 401 "clock_skew" is not: the client learns
// the offset (ts = serverTime + local time elapsed since that answer), retries
// once at once, and keeps the offset for later requests. If the retry is also
// skewed, the *ClockSkewError is returned and the caller backs off.
func (c *Client) Session(ctx context.Context, deviceID string, key ed25519.PrivateKey) (*SessionResponse, error) {
	out, err := c.session(ctx, deviceID, key)
	var skew *ClockSkewError
	if errors.As(err, &skew) {
		c.setOffset(skew.Offset())
		out, err = c.session(ctx, deviceID, key)
		if errors.As(err, &skew) {
			c.setOffset(skew.Offset())
		}
	}
	return out, err
}

func (c *Client) session(ctx context.Context, deviceID string, key ed25519.PrivateKey) (*SessionResponse, error) {
	req, err := SignSession(deviceID, key, c.serverNow())
	if err != nil {
		return nil, err
	}
	var out SessionResponse
	if err := c.post(ctx, "/api/agent/session", "", req, &out); err != nil {
		return nil, err
	}
	if out.Token == "" {
		return nil, errors.New("session: răspuns fără token")
	}
	if out.HubURL != "" {
		if _, err := ValidateHubURL(out.HubURL); err != nil {
			return nil, err
		}
	}
	return &out, nil
}

// ErrNotFound is a 404 from the App.
var ErrNotFound = errors.New("not found")

// CNASRequest is the 200 body of GET /api/agent/cnas/requests/{id} (§10.2).
type CNASRequest struct {
	RequestID   string `json:"requestId"`
	Environment string `json:"environment"`
	Service     string `json:"service"`
	URL         string `json:"url"`
	OCSPURL     string `json:"ocspUrl"`
	Username    string `json:"username"`
	Thumbprint  string `json:"thumbprint"`
	Envelope    string `json:"envelope"`
	TimeoutMs   int    `json:"timeoutMs"`
}

// CNASOutcome is the body of POST …/response (§10.2 step 5). Exactly one of
// the HTTP fields or TransportError is set.
type CNASOutcome struct {
	HTTPStatus     int             `json:"httpStatus,omitempty"`
	ContentType    string          `json:"contentType,omitempty"`
	Body           *string         `json:"body,omitempty"`
	DurationMs     int64           `json:"durationMs,omitempty"`
	TokenRefreshed *bool           `json:"tokenRefreshed,omitempty"`
	TransportError *TransportError `json:"transportError,omitempty"`
}

// TransportError is a failed CNAS exchange.
type TransportError struct {
	Code    string `json:"code"` // tls | timeout | dns | refused | too_large | other
	Message string `json:"message,omitempty"`
}

// FetchCNASRequest gets the request the App built. requestID must already
// be validated (it is put in the path).
func (c *Client) FetchCNASRequest(ctx context.Context, token, requestID string) (*CNASRequest, error) {
	var out CNASRequest
	if err := c.do(ctx, http.MethodGet, "/api/agent/cnas/requests/"+requestID, token, nil, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// rawJSON is a request body sent as-is.
type rawJSON []byte

// MaxOutcomeJSON keeps the posted JSON under Vercel's 4.5 MB body limit.
const MaxOutcomeJSON = 4400 << 10

// EncodeCNASOutcome marshals without HTML escaping (an XML body would
// otherwise grow 6× on every '<' and '>'). If the result is still too big
// for the App, it becomes {"transportError":{"code":"too_large"}}.
func EncodeCNASOutcome(o CNASOutcome) ([]byte, error) {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(o); err != nil {
		return nil, err
	}
	if b.Len() > MaxOutcomeJSON {
		return json.Marshal(CNASOutcome{TransportError: &TransportError{Code: "too_large"}})
	}
	return bytes.TrimRight(b.Bytes(), "\n"), nil
}

// PostCNASOutcome sends the CNAS answer back to the App.
func (c *Client) PostCNASOutcome(ctx context.Context, token, requestID string, o CNASOutcome) error {
	var out struct {
		Accepted bool `json:"accepted"`
	}
	raw, err := EncodeCNASOutcome(o)
	if err != nil {
		return err
	}
	if err := c.post(ctx, "/api/agent/cnas/requests/"+requestID+"/response", token, rawJSON(raw), &out); err != nil {
		return err
	}
	if !out.Accepted {
		return errors.New("App did not accept the CNAS response")
	}
	return nil
}

// InventoryCert is one entry of POST /api/agent/inventory.
type InventoryCert struct {
	DER        string `json:"der"`
	Source     string `json:"source"`
	TokenLabel string `json:"tokenLabel,omitempty"`
}

// Inventory replaces the device's certificate list (§3).
func (c *Client) Inventory(ctx context.Context, token string, certs []InventoryCert) (int, error) {
	if certs == nil {
		certs = []InventoryCert{}
	}
	var out struct {
		Accepted int `json:"accepted"`
	}
	body := struct {
		Certificates []InventoryCert `json:"certificates"`
	}{certs}
	if err := c.post(ctx, "/api/agent/inventory", token, body, &out); err != nil {
		return 0, err
	}
	return out.Accepted, nil
}

func (c *Client) now() time.Time {
	if c.Now != nil {
		return c.Now()
	}
	return time.Now()
}

func (c *Client) post(ctx context.Context, path, bearer string, in, out any) error {
	return c.do(ctx, http.MethodPost, path, bearer, in, out)
}

func (c *Client) do(ctx context.Context, method, path, bearer string, in, out any) error {
	var body io.Reader
	if raw, ok := in.(rawJSON); ok {
		body = bytes.NewReader(raw) // already encoded; json.Marshal would re-escape HTML
	} else if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.App+path, body)
	if err != nil {
		return err
	}
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Accept", "application/json")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	limit := int64(1 << 20)
	if method == http.MethodGet {
		limit = 16 << 20 // a CNAS envelope can be large
	}
	rbody, err := io.ReadAll(io.LimitReader(resp.Body, limit))
	if err != nil {
		return err
	}
	if resp.StatusCode/100 != 2 {
		var e struct {
			Error      string `json:"error"`
			ServerTime int64  `json:"serverTime"`
		}
		_ = json.Unmarshal(rbody, &e)
		switch {
		case resp.StatusCode == http.StatusUnauthorized && e.Error == "clock_skew" && e.ServerTime > 0:
			return &ClockSkewError{ServerTime: e.ServerTime, ReceivedAt: c.now()}
		case resp.StatusCode == http.StatusUnauthorized:
			return ErrUnauthorized
		case resp.StatusCode == http.StatusGone || e.Error == "code_invalid":
			return ErrCodeInvalid
		case resp.StatusCode == http.StatusNotFound:
			return ErrNotFound
		}
		return &StatusError{Status: resp.StatusCode, Code: e.Error}
	}
	if out == nil {
		return nil
	}
	if err := json.Unmarshal(rbody, out); err != nil {
		return fmt.Errorf("%s: răspuns invalid: %w", path, err)
	}
	return nil
}
