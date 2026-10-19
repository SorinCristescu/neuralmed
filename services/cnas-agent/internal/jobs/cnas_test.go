package jobs

import (
	"bytes"
	"context"
	"crypto"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/neuralmed/cnas-agent/internal/api"
	"github.com/neuralmed/cnas-agent/internal/certstore"
	"github.com/neuralmed/cnas-agent/internal/cnas"
	"github.com/neuralmed/cnas-agent/internal/config"
	"github.com/neuralmed/cnas-agent/internal/protocol"
	"github.com/neuralmed/cnas-agent/internal/testpki"
)

const (
	reqID        = "5b0e6d7a-1c2d-4e5f-8a9b-0c1d2e3f4a5b"
	secretLic    = "LIC99-SECRET-KEY-0001"
	secretPIN    = "PIN-445566"
	secretToken  = "OSCPTOKEN-7f7f7f"
	secretEnvCNP = "1850101123456"
	secretRespDx = "DIAGNOSTIC-C34.1"
)

type fakeApp struct {
	req    *api.CNASRequest
	posted []api.CNASOutcome
	err    error
}

func (f *fakeApp) FetchCNASRequest(_ context.Context, id string) (*api.CNASRequest, error) {
	if f.err != nil {
		return nil, f.err
	}
	return f.req, nil
}

func (f *fakeApp) PostCNASOutcome(_ context.Context, id string, o api.CNASOutcome) error {
	f.posted = append(f.posted, o)
	return nil
}

type cnasEnv struct {
	call  *CNASCall
	app   *fakeApp
	store *memStore
	tp    string
	logs  *bytes.Buffer
}

func newCNASEnv(t *testing.T) *cnasEnv {
	t.Helper()
	ca := testpki.NewCA()
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/OCSP/") {
			w.Header().Set("OSCP_RESPONSE", secretToken)
			return
		}
		w.Header().Set("Content-Type", "text/xml")
		w.Write([]byte("<getInsuredReturn>" + secretRespDx + "</getInsuredReturn>"))
	}))
	srv.TLS = &tls.Config{ClientAuth: tls.RequireAndVerifyClientCert, ClientCAs: ca.Pool()}
	srv.StartTLS()
	t.Cleanup(srv.Close)
	roots := x509.NewCertPool()
	roots.AddCert(srv.Certificate())

	k := testpki.RSAKey()
	c, _ := certstore.NewCert(ca.IssueClient("POP ION", &k.PublicKey), protocol.SourcePKCS11, "eToken")
	st := &memStore{certs: []certstore.Cert{c}, signers: map[string]crypto.Signer{}}
	logs := &bytes.Buffer{}
	log := slog.New(slog.NewTextHandler(logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	st.signers[c.Thumbprint] = &pinSigner{Signer: k, prompt: constPin(secretPIN), log: log}

	app := &fakeApp{req: &api.CNASRequest{
		RequestID: reqID, Environment: "test", Service: "SiuiInsuredWS",
		URL: srv.URL + "/svapntws/services/SiuiInsuredWS", OCSPURL: srv.URL + "/OCSP/validator",
		Username: "12345678_CJ", Thumbprint: c.Thumbprint,
		Envelope: "<soapenv:Envelope><pid>" + secretEnvCNP + "</pid></soapenv:Envelope>", TimeoutMs: 10000,
	}}
	call := &CNASCall{
		App: app, Store: st, Log: log,
		Licence: func() (string, error) { return secretLic, nil },
		Client: &cnas.Client{Opts: cnas.Options{RootCAs: roots},
			Allow: func(raw string) (*url.URL, error) { return url.Parse(raw) }},
	}
	return &cnasEnv{call: call, app: app, store: st, tp: c.Thumbprint, logs: logs}
}

func cnasJob() protocol.Job {
	return protocol.Job{ID: "job-1", Kind: protocol.KindCNASCall, Payload: json.RawMessage(`{"requestId":"` + reqID + `"}`)}
}

func TestCNASCallFullAndRedacted(t *testing.T) {
	e := newCNASEnv(t)
	ex := &Executor{CNAS: e.call, Log: e.call.Log}
	r := ex.Handle(context.Background(), cnasJob())
	if !r.OK {
		t.Fatalf("cnas_call failed: %+v", r.Error)
	}
	if b, _ := json.Marshal(protocol.NewResultMsg("job-1", r)); !strings.Contains(string(b), `"result":{}`) {
		t.Fatalf("result %s", b)
	}
	if len(e.app.posted) != 1 {
		t.Fatalf("posted %d outcomes", len(e.app.posted))
	}
	o := e.app.posted[0]
	if o.HTTPStatus != 200 || o.Body == nil || !strings.Contains(*o.Body, secretRespDx) || o.TransportError != nil || *o.TokenRefreshed {
		t.Fatalf("outcome %+v", o)
	}
	// The posted JSON keeps XML readable (no < escaping).
	raw, _ := api.EncodeCNASOutcome(o)
	if !bytes.Contains(raw, []byte("<getInsuredReturn>")) {
		t.Fatalf("outcome JSON escapes HTML: %s", raw)
	}

	logs := e.logs.String()
	if !strings.Contains(logs, reqID) || !strings.Contains(logs, "status=200") || !strings.Contains(logs, "127.0.0.1") {
		t.Fatalf("expected requestId/status/host in logs:\n%s", logs)
	}
	for name, secret := range map[string]string{
		"licence": secretLic, "PIN": secretPIN, "OSCP token": secretToken,
		"envelope": secretEnvCNP, "response body": secretRespDx, "username": "12345678_CJ",
	} {
		if strings.Contains(logs, secret) {
			t.Errorf("%s leaked into logs:\n%s", name, logs)
		}
	}
}

func TestCNASCallChecks(t *testing.T) {
	cases := []struct {
		name string
		mod  func(e *cnasEnv)
		want string
	}{
		{"allowlist url", func(e *cnasEnv) {
			e.call.Client.Allow = nil // the real allowlist
			e.app.req.URL = "https://evil.example/svc"
		}, protocol.CodeInvalidReq},
		{"allowlist port", func(e *cnasEnv) {
			e.call.Client.Allow = nil
			e.app.req.URL = "https://testsiui.siui.ro:8443/svc"
			e.app.req.OCSPURL = "https://testsiui.siui.ro/OCSP/validator"
		}, protocol.CodeInvalidReq},
		{"environment mismatch", func(e *cnasEnv) {
			e.call.Client.Allow = nil
			e.app.req.URL = "https://www.siui.ro/svapntws/services/SiuiInsuredWS"
			e.app.req.OCSPURL = "https://www.siui.ro/OCSP/validator"
		}, protocol.CodeInvalidReq},
		{"cert not found", func(e *cnasEnv) { e.app.req.Thumbprint = strings.Repeat("ab", 32) }, protocol.CodeCertNotFound},
		{"licence missing", func(e *cnasEnv) {
			e.call.Licence = func() (string, error) { return "", config.ErrNoLicence }
		}, protocol.CodeLicence},
		{"unknown request", func(e *cnasEnv) { e.app.err = api.ErrNotFound }, protocol.CodeInvalidReq},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			e := newCNASEnv(t)
			tc.mod(e)
			r := e.call.Handle(context.Background(), cnasJob())
			if r.OK || r.Error.Code != tc.want {
				t.Fatalf("want %s, got %+v", tc.want, r)
			}
			if len(e.app.posted) != 0 {
				t.Fatal("refused call still posted an outcome")
			}
		})
	}
	// Bad payload.
	e := newCNASEnv(t)
	r := e.call.Handle(context.Background(), protocol.Job{ID: "j", Kind: protocol.KindCNASCall, Payload: json.RawMessage(`{"requestId":"../../etc"}`)})
	if r.OK || r.Error.Code != protocol.CodeInvalidReq {
		t.Fatalf("path-like requestId: %+v", r)
	}
}

func TestCNASCallTransportErrorPosted(t *testing.T) {
	e := newCNASEnv(t)
	e.app.req.URL = "https://127.0.0.1:1/svc" // nothing listens
	e.app.req.OCSPURL = "https://127.0.0.1:1/OCSP/validator"
	r := e.call.Handle(context.Background(), cnasJob())
	if !r.OK {
		t.Fatalf("job should complete; the App learns the outcome from step 5: %+v", r.Error)
	}
	if len(e.app.posted) != 1 || e.app.posted[0].TransportError == nil || e.app.posted[0].TransportError.Code != "refused" {
		t.Fatalf("posted %+v", e.app.posted)
	}
}

func TestCNASCallPinCancelled(t *testing.T) {
	e := newCNASEnv(t)
	sg := e.store.signers[e.tp].(*pinSigner)
	sg.prompt = cancelPin{}
	r := e.call.Handle(context.Background(), cnasJob())
	if r.OK || r.Error.Code != protocol.CodePinCancelled {
		t.Fatalf("got %+v", r)
	}
	if len(e.app.posted) != 0 {
		t.Fatal("a local PIN cancel must not be posted as a CNAS outcome")
	}
}

func TestEncodeOutcomeTooLarge(t *testing.T) {
	big := strings.Repeat("<", cnas.MaxBody) // escapes to < without SetEscapeHTML(false)
	raw, err := api.EncodeCNASOutcome(api.CNASOutcome{HTTPStatus: 200, Body: &big})
	if err != nil {
		t.Fatal(err)
	}
	if len(raw) > api.MaxOutcomeJSON {
		t.Fatalf("encoded %d bytes", len(raw))
	}
	// 3 MB of '<' fits once HTML escaping is off.
	if !bytes.Contains(raw, []byte(`"httpStatus":200`)) {
		t.Fatalf("unexpected fallback: %.80s", raw)
	}
	quotes := strings.Repeat(`"`, cnas.MaxBody) // each becomes \" : 6 MB, too big
	raw, _ = api.EncodeCNASOutcome(api.CNASOutcome{HTTPStatus: 200, Body: &quotes})
	if string(raw) != `{"transportError":{"code":"too_large"}}` {
		t.Fatalf("got %.80s", raw)
	}
}
