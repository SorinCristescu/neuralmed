package jobs

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/neuralmed/cnas-agent/internal/certstore"
	"github.com/neuralmed/cnas-agent/internal/protocol"
	"github.com/neuralmed/cnas-agent/internal/testpki"
)

// memStore holds software keys as crypto.Signers.
type memStore struct {
	certs   []certstore.Cert
	signers map[string]crypto.Signer
}

func (m *memStore) add(cn string, s crypto.Signer) certstore.Cert {
	c, err := certstore.NewCert(testpki.Cert(cn, s.Public()), protocol.SourceFile, "test")
	if err != nil {
		panic(err)
	}
	if m.signers == nil {
		m.signers = map[string]crypto.Signer{}
	}
	m.certs = append(m.certs, c)
	m.signers[c.Thumbprint] = s
	return c
}

func (m *memStore) List(context.Context) ([]certstore.Cert, error) { return m.certs, nil }
func (m *memStore) Signer(_ context.Context, tp string) (crypto.Signer, certstore.Cert, error) {
	for _, c := range m.certs {
		if c.Thumbprint == tp {
			return m.signers[tp], c, nil
		}
	}
	return nil, certstore.Cert{}, certstore.ErrNotFound
}

type fakeConfirm struct {
	answer bool
	text   string
}

func (f *fakeConfirm) Confirm(_ context.Context, _, text string) (bool, error) {
	f.text = text
	return f.answer, nil
}

func challenge() string {
	b := make([]byte, 32)
	rand.Read(b)
	return base64.StdEncoding.EncodeToString(b)
}

func proveJob(id, tp, ch string) protocol.Job {
	p, _ := json.Marshal(ProvePayload{Thumbprint: tp, Challenge: ch, MemberName: "Dr. Ion Pop", PracticeName: "Cabinet X"})
	return protocol.Job{ID: id, Kind: protocol.KindProve, Payload: p}
}

func TestProveRSAandECDSA(t *testing.T) {
	for _, tc := range []struct {
		name string
		key  crypto.Signer
	}{
		{"rsa", testpki.RSAKey()},
		{"ecdsa", testpki.ECKey()},
	} {
		t.Run(tc.name, func(t *testing.T) {
			st := &memStore{}
			cert := st.add("POP ION", tc.key)
			conf := &fakeConfirm{answer: true}
			ex := &Executor{Store: st, Confirmer: conf}
			ch := challenge()
			jobID := "7d0c7d84-2b1e-4c55-9d3a-0f2a4f6b9e11"
			r := ex.Handle(context.Background(), proveJob(jobID, strings.ToUpper(cert.Thumbprint), ch))
			if !r.OK {
				t.Fatalf("prove failed: %+v", r.Error)
			}
			res := r.Result.(ProveResult)
			sig, _ := base64.StdEncoding.DecodeString(res.Signature)
			der, _ := base64.StdEncoding.DecodeString(res.Certificate)
			if !bytes.Equal(der, cert.DER) {
				t.Fatal("certificate in result differs")
			}
			// Verify independently over the protocol string.
			msg := "nm-cert-proof\n" + jobID + "\n" + ch
			if err := VerifyProof(cert.X509.PublicKey, jobID, ch, sig); err != nil {
				t.Fatalf("signature does not verify: %v", err)
			}
			if string(protocol.ProofMessage(jobID, ch)) != msg {
				t.Fatal("ProofMessage differs from protocol string")
			}
			if err := cert.X509.CheckSignature(sigAlg(tc.name), []byte(msg), sig); err != nil {
				t.Fatalf("x509 CheckSignature: %v", err)
			}
			want := "Dr. Ion Pop vrea să conecteze certificatul POP ION (emis de Test Qualified CA, valabil până la 31.12.2027) la NeuralMed, cabinetul Cabinet X. Continuați?"
			if conf.text != want {
				t.Fatalf("confirm text:\n got %q\nwant %q", conf.text, want)
			}
		})
	}
}

func TestProveDeclined(t *testing.T) {
	st := &memStore{}
	cert := st.add("POP ION", testpki.ECKey())
	ex := &Executor{Store: st, Confirmer: &fakeConfirm{answer: false}}
	r := ex.Handle(context.Background(), proveJob("j1", cert.Thumbprint, challenge()))
	if r.OK || r.Error.Code != protocol.CodeUserDeclined {
		t.Fatalf("want user_declined, got %+v", r)
	}
}

func TestProveCertNotFound(t *testing.T) {
	st := &memStore{}
	st.add("POP ION", testpki.ECKey())
	conf := &fakeConfirm{answer: true}
	ex := &Executor{Store: st, Confirmer: conf}
	r := ex.Handle(context.Background(), proveJob("j1", strings.Repeat("ab", 32), challenge()))
	if r.OK || r.Error.Code != protocol.CodeCertNotFound {
		t.Fatalf("want cert_not_found, got %+v", r)
	}
	if conf.text != "" {
		t.Fatal("confirmation shown for a missing certificate")
	}
}

func TestUnknownKindUnsupported(t *testing.T) {
	ex := &Executor{Store: &memStore{}, Confirmer: &fakeConfirm{}}
	r := ex.Handle(context.Background(), protocol.Job{ID: "j", Kind: "cms_sign", Payload: json.RawMessage(`{}`)})
	if r.OK || r.Error.Code != protocol.CodeUnsupported {
		t.Fatalf("got %+v", r)
	}
}

func TestInventoryJob(t *testing.T) {
	ex := &Executor{Inventory: func(context.Context) (int, error) { return 2, nil }}
	r := ex.Handle(context.Background(), protocol.Job{ID: "j", Kind: protocol.KindInventory, Payload: json.RawMessage(`{}`)})
	b, _ := json.Marshal(protocol.NewResultMsg("j", r))
	if string(b) != `{"type":"result","jobId":"j","ok":true,"result":{"count":2}}` {
		t.Fatalf("got %s", b)
	}
}

// pinSigner simulates a token signer that asks a PinPrompter inside Sign.
type pinSigner struct {
	crypto.Signer
	prompt certstore.PinPrompter
	log    *slog.Logger
}

func (p *pinSigner) Sign(r io.Reader, d []byte, o crypto.SignerOpts) ([]byte, error) {
	pin, err := p.prompt.PromptPIN(context.Background(), certstore.PinRequest{TokenLabel: "eToken"})
	if err != nil {
		return nil, err
	}
	defer certstore.Zero(pin)
	p.log.Debug("token login", "slot", 0)
	return p.Signer.Sign(r, d, o)
}

type constPin string

func (c constPin) PromptPIN(context.Context, certstore.PinRequest) ([]byte, error) {
	return []byte(c), nil
}

type cancelPin struct{}

func (cancelPin) PromptPIN(context.Context, certstore.PinRequest) ([]byte, error) {
	return nil, certstore.ErrPinCancelled
}

func TestPinNeverLogged(t *testing.T) {
	const secret = "PIN-918273"
	var buf bytes.Buffer
	log := slog.New(slog.NewTextHandler(&buf, &slog.HandlerOptions{Level: slog.LevelDebug}))
	st := &memStore{}
	k := testpki.RSAKey()
	cert := st.add("POP ION", k)
	st.signers[cert.Thumbprint] = &pinSigner{Signer: k, prompt: constPin(secret), log: log}
	ex := &Executor{Store: st, Confirmer: &fakeConfirm{answer: true}, Log: log}
	if r := ex.Handle(context.Background(), proveJob("j", cert.Thumbprint, challenge())); !r.OK {
		t.Fatalf("%+v", r.Error)
	}
	// Also a failing path, which logs more.
	ex.Handle(context.Background(), proveJob("j2", "zz", challenge()))
	if buf.Len() == 0 {
		t.Fatal("expected some log output")
	}
	if strings.Contains(buf.String(), secret) {
		t.Fatalf("PIN leaked into logs:\n%s", buf.String())
	}
}

func TestPinCancelled(t *testing.T) {
	st := &memStore{}
	k := testpki.ECKey()
	cert := st.add("POP ION", k)
	st.signers[cert.Thumbprint] = &pinSigner{Signer: k, prompt: cancelPin{}, log: slog.New(slog.DiscardHandler)}
	ex := &Executor{Store: st, Confirmer: &fakeConfirm{answer: true}}
	r := ex.Handle(context.Background(), proveJob("j", cert.Thumbprint, challenge()))
	if r.OK || r.Error.Code != protocol.CodePinCancelled {
		t.Fatalf("got %+v", r)
	}
}

func sigAlg(name string) x509.SignatureAlgorithm {
	if name == "rsa" {
		return x509.SHA256WithRSA
	}
	return x509.ECDSAWithSHA256
}

type errPin struct{ err error }

func (e errPin) PromptPIN(context.Context, certstore.PinRequest) ([]byte, error) { return nil, e.err }

type waitConfirm struct{}

func (waitConfirm) Confirm(ctx context.Context, _, _ string) (bool, error) {
	<-ctx.Done()
	return false, ctx.Err()
}

func TestErrorCodes(t *testing.T) {
	newEx := func(prompt certstore.PinPrompter) (*Executor, string) {
		st := &memStore{}
		k := testpki.ECKey()
		cert := st.add("POP ION", k)
		st.signers[cert.Thumbprint] = &pinSigner{Signer: k, prompt: prompt, log: slog.New(slog.DiscardHandler)}
		return &Executor{Store: st, Confirmer: &fakeConfirm{answer: true}}, cert.Thumbprint
	}
	cases := []struct {
		name string
		run  func() protocol.Result
		want string
	}{
		{"pin_incorrect", func() protocol.Result {
			ex, tp := newEx(errPin{certstore.ErrPinIncorrect})
			return ex.Handle(context.Background(), proveJob("j", tp, challenge()))
		}, protocol.CodePinIncorrect},
		{"pin_locked", func() protocol.Result {
			ex, tp := newEx(errPin{certstore.ErrPinLocked})
			return ex.Handle(context.Background(), proveJob("j", tp, challenge()))
		}, protocol.CodePinLocked},
		{"invalid_request bad json", func() protocol.Result {
			ex, _ := newEx(constPin("1"))
			return ex.Handle(context.Background(), protocol.Job{ID: "j", Kind: protocol.KindProve, Payload: json.RawMessage(`[1]`)})
		}, protocol.CodeInvalidReq},
		{"invalid_request short challenge", func() protocol.Result {
			ex, tp := newEx(constPin("1"))
			return ex.Handle(context.Background(), proveJob("j", tp, base64.StdEncoding.EncodeToString([]byte("short"))))
		}, protocol.CodeInvalidReq},
		{"invalid_request thumbprint", func() protocol.Result {
			ex, _ := newEx(constPin("1"))
			return ex.Handle(context.Background(), proveJob("j", "not-hex", challenge()))
		}, protocol.CodeInvalidReq},
		{"timeout at confirmation", func() protocol.Result {
			ex, tp := newEx(constPin("1"))
			ex.Confirmer = waitConfirm{}
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
			defer cancel()
			return ex.Handle(ctx, proveJob("j", tp, challenge()))
		}, protocol.CodeTimeout},
		{"timeout at PIN", func() protocol.Result {
			ex, tp := newEx(errPin{context.DeadlineExceeded})
			return ex.Handle(context.Background(), proveJob("j", tp, challenge()))
		}, protocol.CodeTimeout},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := tc.run()
			if r.OK || r.Error.Code != tc.want {
				t.Fatalf("want %s, got %+v", tc.want, r)
			}
		})
	}
}
