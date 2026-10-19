// Package jobs executes hub jobs (protocol §5). The agent is a dumb
// executor: it runs exactly the kinds listed here and answers `unsupported`
// for anything else. Later kinds (cms_sign, cnas_soap, pades_sign) register
// in Executor.Handle's switch.
package jobs

import (
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"strings"

	"github.com/neuralmed/cnas-agent/internal/certstore"
	"github.com/neuralmed/cnas-agent/internal/confirm"
	"github.com/neuralmed/cnas-agent/internal/dialog"
	"github.com/neuralmed/cnas-agent/internal/protocol"
)

// Executor runs jobs.
type Executor struct {
	Store     certstore.Store
	Confirmer confirm.Confirmer
	// Inventory re-lists the stores and POSTs /inventory; returns the count.
	Inventory func(ctx context.Context) (int, error)
	// CNAS runs cnas_call jobs; nil means unsupported.
	CNAS *CNASCall
	Log  *slog.Logger
}

func (e *Executor) log() *slog.Logger {
	if e.Log == nil {
		return slog.New(slog.DiscardHandler)
	}
	return e.Log
}

// Handle implements hub.Handler.
func (e *Executor) Handle(ctx context.Context, job protocol.Job) protocol.Result {
	switch job.Kind {
	case protocol.KindInventory:
		return e.inventory(ctx)
	case protocol.KindProve:
		return e.prove(ctx, job)
	case protocol.KindCNASCall:
		if e.CNAS == nil {
			return protocol.Failure(protocol.CodeUnsupported, "cnas_call indisponibil")
		}
		return e.CNAS.Handle(ctx, job)
	default:
		return protocol.Failure(protocol.CodeUnsupported, "tip de job necunoscut: "+dialog.Clean(job.Kind, 40))
	}
}

func (e *Executor) inventory(ctx context.Context) protocol.Result {
	if e.Inventory == nil {
		return protocol.Failure(protocol.CodeInternal, "inventar indisponibil")
	}
	n, err := e.Inventory(ctx)
	if isTimeout(err) {
		return protocol.Failure(protocol.CodeTimeout, "timp expirat")
	}
	if err != nil {
		e.log().Warn("inventar eșuat", "err", err)
		return protocol.Failure(protocol.CodeInternal, "inventar eșuat")
	}
	return protocol.Success(map[string]int{"count": n})
}

// ProvePayload is the `prove` job payload.
type ProvePayload struct {
	Thumbprint   string `json:"thumbprint"`
	Challenge    string `json:"challenge"`
	MemberName   string `json:"memberName"`
	PracticeName string `json:"practiceName"`
}

// ProveResult is the `prove` job result.
type ProveResult struct {
	Signature   string `json:"signature"`
	Certificate string `json:"certificate"`
}

func (e *Executor) prove(ctx context.Context, job protocol.Job) protocol.Result {
	var p ProvePayload
	if err := json.Unmarshal(job.Payload, &p); err != nil {
		return protocol.Failure(protocol.CodeInvalidReq, "payload invalid")
	}
	tp := strings.ToLower(strings.TrimSpace(p.Thumbprint))
	if b, err := hex.DecodeString(tp); err != nil || len(b) != sha256.Size {
		return protocol.Failure(protocol.CodeInvalidReq, "payload invalid: thumbprint")
	}
	if c, err := base64.StdEncoding.DecodeString(p.Challenge); err != nil || len(c) != 32 {
		return protocol.Failure(protocol.CodeInvalidReq, "payload invalid: challenge")
	}

	// 1. Find the certificate.
	signer, cert, err := e.Store.Signer(ctx, tp)
	if errors.Is(err, certstore.ErrNotFound) {
		return protocol.Failure(protocol.CodeCertNotFound, "certificatul nu este pe acest calculator")
	}
	if err != nil {
		e.log().Warn("prove: căutare certificat eșuată", "err", err)
		return protocol.Failure(protocol.CodeInternal, "certificatul nu poate fi folosit")
	}
	if c, ok := signer.(io.Closer); ok {
		defer c.Close()
	}

	// 2. Local confirmation.
	ok, err := e.Confirmer.Confirm(ctx, confirm.Title, confirm.ProveText(p.MemberName, p.PracticeName, cert.X509))
	if isTimeout(err) {
		return protocol.Failure(protocol.CodeTimeout, "timp expirat la confirmare")
	}
	if err != nil {
		e.log().Warn("prove: dialog de confirmare eșuat", "err", err)
		return protocol.Failure(protocol.CodeInternal, "confirmarea nu a putut fi afișată")
	}
	if !ok {
		return protocol.Failure(protocol.CodeUserDeclined, "utilizatorul a refuzat")
	}

	// 3–4. Sign (the PIN prompt happens inside Sign).
	sig, err := SignProof(signer, job.ID, p.Challenge)
	if err != nil {
		return signErr(e.log(), err)
	}
	// Cheap self-check: never send a signature the App will reject.
	if err := VerifyProof(cert.X509.PublicKey, job.ID, p.Challenge, sig); err != nil {
		e.log().Error("prove: semnătura produsă nu se verifică", "err", err)
		return protocol.Failure(protocol.CodeInternal, "semnătura produsă de token este invalidă")
	}

	// 5. Result.
	return protocol.Success(ProveResult{
		Signature:   base64.StdEncoding.EncodeToString(sig),
		Certificate: base64.StdEncoding.EncodeToString(cert.DER),
	})
}

func signErr(log *slog.Logger, err error) protocol.Result {
	switch {
	case errors.Is(err, certstore.ErrPinCancelled):
		return protocol.Failure(protocol.CodePinCancelled, "introducerea PIN-ului a fost anulată")
	case errors.Is(err, certstore.ErrPinIncorrect):
		return protocol.Failure(protocol.CodePinIncorrect, "PIN incorect")
	case errors.Is(err, certstore.ErrPinLocked):
		return protocol.Failure(protocol.CodePinLocked, "PIN blocat")
	case isTimeout(err):
		return protocol.Failure(protocol.CodeTimeout, "timp expirat")
	}
	log.Warn("semnare eșuată", "err", err)
	return protocol.Failure(protocol.CodeInternal, "semnarea a eșuat")
}

// isTimeout covers the job deadline and a cancelled job context (the socket
// dropped while the user was still at a dialog).
func isTimeout(err error) bool {
	return errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled)
}

// SignProof signs SHA-256('nm-cert-proof\n'+jobId+'\n'+challenge): PKCS#1
// v1.5 for RSA keys, ASN.1 DER ECDSA for EC keys (both are what a
// crypto.Signer returns for crypto.SHA256 opts).
func SignProof(s crypto.Signer, jobID, challengeB64 string) ([]byte, error) {
	switch s.Public().(type) {
	case *rsa.PublicKey, *ecdsa.PublicKey:
	default:
		return nil, errors.New("unsupported key type")
	}
	h := sha256.Sum256(protocol.ProofMessage(jobID, challengeB64))
	return s.Sign(rand.Reader, h[:], crypto.SHA256)
}

// VerifyProof checks a proof signature the way the App does.
func VerifyProof(pub crypto.PublicKey, jobID, challengeB64 string, sig []byte) error {
	h := sha256.Sum256(protocol.ProofMessage(jobID, challengeB64))
	switch k := pub.(type) {
	case *rsa.PublicKey:
		return rsa.VerifyPKCS1v15(k, crypto.SHA256, h[:], sig)
	case *ecdsa.PublicKey:
		if !ecdsa.VerifyASN1(k, h[:], sig) {
			return errors.New("ecdsa: invalid signature")
		}
		return nil
	}
	return errors.New("unsupported key type")
}
