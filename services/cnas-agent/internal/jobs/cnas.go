package jobs

import (
	"context"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"regexp"
	"strings"
	"time"

	"github.com/neuralmed/cnas-agent/internal/api"
	"github.com/neuralmed/cnas-agent/internal/certstore"
	"github.com/neuralmed/cnas-agent/internal/cnas"
	"github.com/neuralmed/cnas-agent/internal/config"
	"github.com/neuralmed/cnas-agent/internal/protocol"
)

// CNASApp is the App side of a cnas_call (§10.2 steps 1 and 5), already
// authenticated with the session token.
type CNASApp interface {
	FetchCNASRequest(ctx context.Context, requestID string) (*api.CNASRequest, error)
	PostCNASOutcome(ctx context.Context, requestID string, o api.CNASOutcome) error
}

// CNASCall runs `cnas_call` jobs. Patient data (envelope, response) only
// passes through memory: it is never logged.
type CNASCall struct {
	App     CNASApp
	Store   certstore.Store
	Licence func() (string, error) // config.Dir.LoadLicence
	Client  *cnas.Client
	Log     *slog.Logger
}

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func (c *CNASCall) log() *slog.Logger {
	if c.Log == nil {
		return slog.New(slog.DiscardHandler)
	}
	return c.Log
}

// Handle implements §10.2.
func (c *CNASCall) Handle(ctx context.Context, job protocol.Job) protocol.Result {
	var p struct {
		RequestID string `json:"requestId"`
	}
	if err := json.Unmarshal(job.Payload, &p); err != nil || !uuidRe.MatchString(p.RequestID) {
		return protocol.Failure(protocol.CodeInvalidReq, "requestId invalid")
	}
	id := strings.ToLower(p.RequestID)

	// 1. Fetch the request.
	req, err := c.App.FetchCNASRequest(ctx, id)
	switch {
	case errors.Is(err, api.ErrNotFound):
		return protocol.Failure(protocol.CodeInvalidReq, "cerere necunoscută sau deja trimisă")
	case isTimeout(err):
		return protocol.Failure(protocol.CodeTimeout, "timp expirat la preluarea cererii")
	case err != nil:
		c.log().Warn("cnas_call: preluarea cererii a eșuat", "requestId", id)
		return protocol.Failure(protocol.CodeInternal, "preluarea cererii a eșuat")
	}

	// 2. Checks: allowlist, certificate, licence.
	cu, err1 := c.Client.CheckURL(req.URL)
	ou, err2 := c.Client.CheckURL(req.OCSPURL)
	if err1 != nil || err2 != nil {
		return protocol.Failure(protocol.CodeInvalidReq, "adresa CNAS nu este permisă")
	}
	if !envMatches(req.Environment, cu.Hostname()) || !envMatches(req.Environment, ou.Hostname()) {
		return protocol.Failure(protocol.CodeInvalidReq, "mediul nu corespunde adresei CNAS")
	}
	if req.Username == "" || strings.ContainsAny(req.Username, ":\r\n") || req.Envelope == "" {
		return protocol.Failure(protocol.CodeInvalidReq, "cerere incompletă")
	}
	signer, cert, err := c.Store.Signer(ctx, strings.ToLower(req.Thumbprint))
	if errors.Is(err, certstore.ErrNotFound) {
		return protocol.Failure(protocol.CodeCertNotFound, "certificatul nu este pe acest calculator")
	}
	if err != nil {
		return protocol.Failure(protocol.CodeInternal, "certificatul nu poate fi folosit")
	}
	if cl, ok := signer.(io.Closer); ok {
		defer cl.Close()
	}
	if _, ok := cert.X509.PublicKey.(*rsa.PublicKey); !ok {
		return protocol.Failure(protocol.CodeInvalidReq, "CNAS cere un certificat RSA")
	}
	licence, err := c.Licence()
	if errors.Is(err, config.ErrNoLicence) {
		return protocol.Failure(protocol.CodeLicence, "cheia de activare CAS nu este setată pe acest calculator")
	}
	if err != nil {
		return protocol.Failure(protocol.CodeInternal, "cheia de activare CAS nu poate fi citită")
	}

	// 3–4. Token + call, under the request's timeout.
	timeout := time.Duration(req.TimeoutMs) * time.Millisecond
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	timeout = min(max(timeout, 5*time.Second), 120*time.Second)
	cctx, cancel := context.WithTimeout(ctx, timeout)
	start := time.Now()
	res, err := c.Client.Call(cctx, cnas.Identity{Cert: cert.X509, Signer: signer, Username: req.Username, Licence: licence},
		req.OCSPURL, req.URL, []byte(req.Envelope))
	cancel()
	dur := time.Since(start)

	var out api.CNASOutcome
	if err != nil {
		var se *cnas.SignerError
		if errors.As(err, &se) {
			// A local cause (PIN, token): not a CNAS outcome.
			c.log().Info("cnas_call: semnare TLS eșuată", "requestId", id, "host", cu.Hostname(), "durationMs", dur.Milliseconds())
			return signErr(c.log(), se.Err)
		}
		te := transportError(err)
		c.log().Info("cnas_call", "requestId", id, "host", cu.Hostname(), "transportError", te.Code, "durationMs", dur.Milliseconds())
		out.TransportError = te
	} else {
		r := res.Response
		body := string(r.Body)
		refreshed := res.TokenRefreshed
		out = api.CNASOutcome{HTTPStatus: r.Status, ContentType: r.ContentType, Body: &body, DurationMs: dur.Milliseconds(), TokenRefreshed: &refreshed}
		c.log().Info("cnas_call", "requestId", id, "host", cu.Hostname(), "status", r.Status, "durationMs", dur.Milliseconds())
	}

	// 5. Post the outcome (own deadline: the CNAS one may be spent).
	pctx, pcancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer pcancel()
	if err := c.App.PostCNASOutcome(pctx, id, out); err != nil {
		if isTimeout(err) {
			return protocol.Failure(protocol.CodeTimeout, "timp expirat la trimiterea răspunsului")
		}
		c.log().Warn("cnas_call: trimiterea răspunsului a eșuat", "requestId", id)
		return protocol.Failure(protocol.CodeInternal, "trimiterea răspunsului a eșuat")
	}
	// 6. Done.
	return protocol.Success(struct{}{})
}

// envMatches keeps test requests on the test hosts and prod on prod. Hosts
// outside *.siui.ro (devfile loopback, tests) are not checked here.
func envMatches(env, host string) bool {
	host = strings.ToLower(host)
	if !strings.HasSuffix(host, ".siui.ro") {
		return env == "test" || env == "prod"
	}
	isTest := strings.HasPrefix(host, "test")
	switch env {
	case "test":
		return isTest
	case "prod":
		return !isTest
	}
	return false
}

func transportError(err error) *api.TransportError {
	code := cnas.TransportCode(err)
	msg := err.Error()
	var st *cnas.StatusError
	switch {
	case errors.As(err, &st):
		msg = "OCSP validator: " + st.Error()
	case errors.Is(err, cnas.ErrBodyTooLarge):
		msg = "" // §10.2: { "transportError": { "code": "too_large" } }
	}
	if len(msg) > 300 {
		msg = msg[:300]
	}
	return &api.TransportError{Code: code, Message: msg}
}
