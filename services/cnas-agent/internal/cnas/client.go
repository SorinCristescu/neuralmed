// Package cnas is a minimal HTTP/1.0 client for CNAS (SIUI/SIPE): mutual TLS
// with the physician's certificate as a crypto.Signer, HTTP Basic auth with
// the cabinet's licence key, and the OSCP_RESPONSE session header
// (protocol §10, cnas-pias-integration.md §1–2).
//
// Axis 1.3 behind CNAS needs HTTP/1.0 with Basic auth, so requests are
// written by hand; net/http only speaks HTTP/1.1 on the wire.
package cnas

import (
	"bufio"
	"bytes"
	"context"
	"crypto"
	"crypto/rsa"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/neuralmed/cnas-agent/internal/allowlist"
)

// MaxBody caps a response body (§10.2 step 5): 3 MB, so the JSON-escaped
// body still fits Vercel's 4.5 MB request limit.
const MaxBody = 3 << 20

var (
	// ErrBodyTooLarge: the response exceeded MaxBody.
	ErrBodyTooLarge = errors.New("răspunsul CNAS depășește 3 MB")
	// ErrNoToken: the validator answered without an OSCP_RESPONSE header.
	ErrNoToken = errors.New("CNAS nu a returnat antetul OSCP_RESPONSE")
	// ErrNotRSA: CNAS requires an RSA key pair (§1.4).
	ErrNotRSA = errors.New("certificatul nu are cheie RSA")
)

// Identity is the client side of the TLS handshake and Basic auth.
type Identity struct {
	Cert     *x509.Certificate
	Signer   crypto.Signer
	Username string // CUI_CODCAS
	Licence  string // Basic password; never logged
}

// Options configure TLS.
type Options struct {
	// MinVersion: tls.VersionTLS12 by default; config `tlsMin` may lower it.
	MinVersion uint16
	// RootCAs nil means the system roots (plus NM_AGENT_DEV_CA in devfile
	// builds).
	RootCAs *x509.CertPool
}

// Response is a raw HTTP response.
type Response struct {
	Status      int
	ContentType string
	Header      http.Header
	Body        []byte
}

// Client sends CNAS requests and caches session tokens.
type Client struct {
	Opts Options
	// Allow validates a URL; nil means allowlist.CheckURL. Tests that talk
	// to an httptest server on 127.0.0.1 replace it.
	Allow func(raw string) (*url.URL, error)

	mu     sync.Mutex
	tokens map[tokenKey]string
}

type tokenKey struct{ host, username string }

// ParseTLSMin maps config `tlsMin` ("", "1.0", "1.1", "1.2") to a version.
func ParseTLSMin(s string) (uint16, error) {
	switch s {
	case "", "1.2":
		return tls.VersionTLS12, nil
	case "1.1":
		return tls.VersionTLS11, nil
	case "1.0":
		return tls.VersionTLS10, nil
	}
	return 0, fmt.Errorf("tlsMin invalid: %q", s)
}

// recordingSigner remembers the signer's own error, because crypto/tls
// flattens it into a string (we need errors.Is for PIN cancel/incorrect).
type recordingSigner struct {
	crypto.Signer
	mu  sync.Mutex
	err error
}

func (r *recordingSigner) Sign(rand io.Reader, digest []byte, opts crypto.SignerOpts) ([]byte, error) {
	sig, err := r.Signer.Sign(rand, digest, opts)
	if err != nil {
		r.mu.Lock()
		r.err = err
		r.mu.Unlock()
	}
	return sig, err
}

func (r *recordingSigner) lastErr() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.err
}

// SignerError wraps a handshake failure caused by the key (PIN cancelled,
// wrong PIN, token removed). Unwrap gives the signer's error.
type SignerError struct{ Err error }

func (e *SignerError) Error() string { return "semnare TLS: " + e.Err.Error() }
func (e *SignerError) Unwrap() error { return e.Err }

func (c *Client) tlsConfig(id Identity, host string, rs *recordingSigner) (*tls.Config, error) {
	if _, ok := id.Cert.PublicKey.(*rsa.PublicKey); !ok {
		return nil, ErrNotRSA
	}
	min := c.Opts.MinVersion
	if min == 0 {
		min = tls.VersionTLS12
	}
	roots := c.Opts.RootCAs
	if roots == nil {
		var err error
		if roots, err = systemRoots(); err != nil {
			return nil, err
		}
	}
	return &tls.Config{
		ServerName: host,
		RootCAs:    roots, // never InsecureSkipVerify (§10.3)
		MinVersion: min,
		// TLS 1.3 would need RSA-PSS from the token; the PKCS#11 signer does
		// PKCS#1 v1.5 only, and the CNAS stack (Tomcat 5.5) predates 1.3.
		MaxVersion: tls.VersionTLS12,
		Certificates: []tls.Certificate{{
			Certificate: [][]byte{id.Cert.Raw},
			PrivateKey:  rs,
			Leaf:        id.Cert,
			SupportedSignatureAlgorithms: []tls.SignatureScheme{
				tls.PKCS1WithSHA256, tls.PKCS1WithSHA384, tls.PKCS1WithSHA512, tls.PKCS1WithSHA1,
			},
		}},
	}, nil
}

// do performs one HTTP/1.0 exchange on a fresh TLS connection.
func (c *Client) do(ctx context.Context, id Identity, method string, u *url.URL, hdr [][2]string, body []byte) (*Response, error) {
	host := u.Hostname()
	port := u.Port()
	if port == "" {
		port = "443"
	}
	rs := &recordingSigner{Signer: id.Signer}
	cfg, err := c.tlsConfig(id, host, rs)
	if err != nil {
		return nil, err
	}
	d := &tls.Dialer{NetDialer: &net.Dialer{Timeout: 15 * time.Second}, Config: cfg}
	conn, err := d.DialContext(ctx, "tcp", net.JoinHostPort(host, port))
	if err != nil {
		if se := rs.lastErr(); se != nil {
			return nil, &SignerError{Err: se}
		}
		return nil, err
	}
	defer conn.Close()
	if dl, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(dl)
	}
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()

	var b bytes.Buffer
	reqURI := u.EscapedPath()
	if reqURI == "" {
		reqURI = "/"
	}
	if u.RawQuery != "" {
		reqURI += "?" + u.RawQuery
	}
	fmt.Fprintf(&b, "%s %s HTTP/1.0\r\n", method, reqURI)
	hostHdr := host
	if u.Port() != "" {
		hostHdr = net.JoinHostPort(host, u.Port())
	}
	fmt.Fprintf(&b, "Host: %s\r\n", hostHdr)
	for _, h := range hdr {
		fmt.Fprintf(&b, "%s: %s\r\n", h[0], h[1])
	}
	fmt.Fprintf(&b, "Connection: close\r\n")
	if method == http.MethodPost {
		fmt.Fprintf(&b, "Content-Length: %d\r\n", len(body))
	}
	b.WriteString("\r\n")
	b.Write(body)
	if _, err := conn.Write(b.Bytes()); err != nil {
		return nil, ctxErr(ctx, err)
	}

	req := &http.Request{Method: method} // tells ReadResponse whether a body follows
	resp, err := http.ReadResponse(bufio.NewReader(conn), req)
	if err != nil {
		return nil, ctxErr(ctx, err)
	}
	defer resp.Body.Close()
	// ReadResponse handles Content-Length, read-until-close (HTTP/1.0) and,
	// defensively, chunked.
	data, err := io.ReadAll(io.LimitReader(resp.Body, MaxBody+1))
	if err != nil {
		return nil, ctxErr(ctx, err)
	}
	if len(data) > MaxBody {
		return nil, ErrBodyTooLarge
	}
	return &Response{Status: resp.StatusCode, ContentType: resp.Header.Get("Content-Type"), Header: resp.Header, Body: data}, nil
}

// CheckURL applies the allowlist (or the test override) to raw.
func (c *Client) CheckURL(raw string) (*url.URL, error) { return c.allow(raw) }

func (c *Client) allow(raw string) (*url.URL, error) {
	if c.Allow != nil {
		return c.Allow(raw)
	}
	return allowlist.CheckURL(raw)
}

func ctxErr(ctx context.Context, err error) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return err
}

func basic(id Identity) string {
	return "Basic " + base64.StdEncoding.EncodeToString([]byte(id.Username+":"+id.Licence))
}

// FetchToken GETs {ocspURL}?username=… and returns the OSCP_RESPONSE
// response header. A non-2xx answer is returned as *StatusError.
func (c *Client) FetchToken(ctx context.Context, id Identity, ocspURL string) (string, error) {
	u, err := c.allow(ocspURL)
	if err != nil {
		return "", err
	}
	q := u.Query()
	q.Set("username", id.Username)
	u.RawQuery = q.Encode()
	resp, err := c.do(ctx, id, http.MethodGet, u, [][2]string{{"Authorization", basic(id)}}, nil)
	if err != nil {
		return "", err
	}
	if resp.Status/100 != 2 {
		return "", &StatusError{Stage: "token", Status: resp.Status}
	}
	tok := resp.Header.Get("OSCP_RESPONSE")
	if tok == "" {
		return "", ErrNoToken
	}
	return tok, nil
}

// StatusError is a non-2xx answer from the OCSP validator.
type StatusError struct {
	Stage  string
	Status int
}

func (e *StatusError) Error() string { return e.Stage + ": HTTP " + strconv.Itoa(e.Status) }

// Result of a SOAP call.
type Result struct {
	Response       *Response
	TokenRefreshed bool
}

// Call sends a SOAP envelope with the cached session token, fetching one if
// needed. On a 401, or a body showing the token expired, it refreshes the
// token and retries once.
func (c *Client) Call(ctx context.Context, id Identity, ocspURL, callURL string, envelope []byte) (*Result, error) {
	cu, err := c.allow(callURL)
	if err != nil {
		return nil, err
	}
	ou, err := c.allow(ocspURL)
	if err != nil {
		return nil, err
	}
	key := tokenKey{strings.ToLower(ou.Host), id.Username}
	refreshed := false
	tok := c.cached(key)
	if tok == "" {
		if tok, err = c.FetchToken(ctx, id, ocspURL); err != nil {
			return nil, err
		}
		c.store(key, tok)
	}
	for attempt := 0; ; attempt++ {
		resp, err := c.do(ctx, id, http.MethodPost, cu, [][2]string{
			{"Content-Type", "text/xml; charset=utf-8"},
			{"SOAPAction", `""`},
			{"Authorization", basic(id)},
			{"OSCP_RESPONSE", tok},
		}, envelope)
		if err != nil {
			return nil, err
		}
		if attempt == 0 && TokenExpired(resp) {
			c.drop(key)
			if tok, err = c.FetchToken(ctx, id, ocspURL); err != nil {
				return nil, err
			}
			c.store(key, tok)
			refreshed = true
			continue
		}
		return &Result{Response: resp, TokenRefreshed: refreshed}, nil
	}
}

// TokenExpired: a 401, or a fault that names the session header. CNAS does
// not document the expiry body (cnas-pias-integration.md §2: lifetime
// UNKNOWN), so this is deliberately narrow.
func TokenExpired(r *Response) bool {
	if r.Status == http.StatusUnauthorized {
		return true
	}
	if r.Status >= 400 && bytes.Contains(bytes.ToUpper(r.Body), []byte("OSCP_RESPONSE")) {
		return true
	}
	return false
}

func (c *Client) cached(k tokenKey) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.tokens[k]
}

func (c *Client) store(k tokenKey, t string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.tokens == nil {
		c.tokens = map[tokenKey]string{}
	}
	c.tokens[k] = t
}

func (c *Client) drop(k tokenKey) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.tokens, k)
}

// DropTokens forgets every cached session token.
func (c *Client) DropTokens() {
	c.mu.Lock()
	c.tokens = nil
	c.mu.Unlock()
}

// TransportCode classifies a transport failure for §10.2 step 5.
func TransportCode(err error) string {
	var dnsErr *net.DNSError
	var opErr *net.OpError
	var certErr *tls.CertificateVerificationError
	var alert tls.AlertError
	var recErr tls.RecordHeaderError
	var ne net.Error
	switch {
	case errors.Is(err, ErrBodyTooLarge):
		return "too_large"
	case errors.Is(err, context.DeadlineExceeded), errors.As(err, &ne) && ne.Timeout():
		return "timeout"
	case errors.As(err, &dnsErr):
		return "dns"
	case errors.As(err, &certErr), errors.As(err, &alert), errors.As(err, &recErr),
		strings.HasPrefix(errString(err), "tls:"):
		return "tls"
	case errors.As(err, &opErr) && opErr.Op == "dial" && strings.Contains(opErr.Err.Error(), "refused"):
		return "refused"
	}
	return "other"
}

func errString(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}
