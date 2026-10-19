// Package certstore finds certificates that have a usable private key and
// hands out crypto.Signers for them. Implementations: PKCS#11 (USB tokens),
// the OS keystore (macOS Keychain / Windows CNG), and a PKCS#12 file store
// behind the `devfile` build tag only.
package certstore

import (
	"context"
	"crypto"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"errors"
	"io"
	"log/slog"
	"strings"
)

var (
	// ErrNotFound: no certificate with that thumbprint in this store.
	ErrNotFound = errors.New("certificate not found")
	// ErrPinCancelled: the user dismissed the PIN prompt (or the token's own
	// protected-path prompt).
	ErrPinCancelled = errors.New("PIN prompt cancelled")
	// ErrPinIncorrect: the token rejected the PIN.
	ErrPinIncorrect = errors.New("PIN incorect")
	// ErrPinLocked: the token's PIN is blocked.
	ErrPinLocked = errors.New("PIN blocat")
	// ErrUnavailable: this store is not compiled in or not supported here.
	ErrUnavailable = errors.New("store unavailable on this build/platform")
)

// Cert is one certificate with a (presumed) usable private key.
type Cert struct {
	DER        []byte
	X509       *x509.Certificate
	Source     string // protocol.Source*
	TokenLabel string // optional, e.g. "eToken 5110"
	Thumbprint string // lowercase hex SHA-256 of DER
}

// NewCert parses der and fills the thumbprint.
func NewCert(der []byte, source, label string) (Cert, error) {
	c, err := x509.ParseCertificate(der)
	if err != nil {
		return Cert{}, err
	}
	return Cert{DER: der, X509: c, Source: source, TokenLabel: strings.TrimSpace(label), Thumbprint: Thumbprint(der)}, nil
}

// Thumbprint is the lowercase hex SHA-256 of the DER.
func Thumbprint(der []byte) string {
	s := sha256.Sum256(der)
	return hex.EncodeToString(s[:])
}

// Store is a source of certificates and signers.
type Store interface {
	List(ctx context.Context) ([]Cert, error)
	// Signer returns a signer for the certificate with this thumbprint.
	// It must not prompt for a PIN; that happens inside Sign. If the returned
	// signer implements io.Closer the caller closes it after use.
	Signer(ctx context.Context, thumbprint string) (crypto.Signer, Cert, error)
}

// PinRequest describes what the PIN is for, for the prompt text.
type PinRequest struct {
	TokenLabel string
	CertName   string // subject CN
	Warning    string // e.g. "Ultima încercare înainte de blocare."
}

// PinPrompter obtains a PIN from the user at sign time. It returns
// ErrPinCancelled when the user cancels. The caller zeroes the returned slice
// after use. Implementations must never log the PIN.
type PinPrompter interface {
	PromptPIN(ctx context.Context, req PinRequest) ([]byte, error)
}

// Zero overwrites b.
func Zero(b []byte) {
	for i := range b {
		b[i] = 0
	}
}

// Multi merges several stores. Certificates are de-duplicated by thumbprint;
// the first store wins (so list PKCS#11 before the OS keystore: on macOS a
// token can also appear in the Keychain via CryptoTokenKit).
type Multi struct {
	Stores []Store
	Log    *slog.Logger
}

func (m *Multi) log() *slog.Logger {
	if m.Log == nil {
		return slog.New(slog.DiscardHandler)
	}
	return m.Log
}

// List lists all stores. A failing store is logged and skipped.
func (m *Multi) List(ctx context.Context) ([]Cert, error) {
	seen := map[string]bool{}
	var out []Cert
	var errs []error
	for _, s := range m.Stores {
		cs, err := s.List(ctx)
		if err != nil {
			m.log().Warn("certstore: listare eșuată", "store", storeName(s), "err", err)
			errs = append(errs, err)
		}
		for _, c := range cs {
			if seen[c.Thumbprint] {
				continue
			}
			seen[c.Thumbprint] = true
			out = append(out, c)
		}
	}
	if len(out) == 0 && len(errs) > 0 && len(errs) == len(m.Stores) {
		return nil, errors.Join(errs...)
	}
	return out, nil
}

// Signer asks each store in order.
func (m *Multi) Signer(ctx context.Context, thumbprint string) (crypto.Signer, Cert, error) {
	thumbprint = strings.ToLower(thumbprint)
	for _, s := range m.Stores {
		sg, c, err := s.Signer(ctx, thumbprint)
		if err == nil {
			return sg, c, nil
		}
		if !errors.Is(err, ErrNotFound) {
			m.log().Warn("certstore: căutare eșuată", "store", storeName(s), "err", err)
		}
	}
	return nil, Cert{}, ErrNotFound
}

// DropLogins ends every cached token login (quit, screen lock).
func (m *Multi) DropLogins() {
	for _, s := range m.Stores {
		if d, ok := s.(interface{ DropLogins() }); ok {
			d.DropLogins()
		}
	}
}

// Close closes every store that is an io.Closer.
func (m *Multi) Close() error {
	var errs []error
	for _, s := range m.Stores {
		if c, ok := s.(io.Closer); ok {
			errs = append(errs, c.Close())
		}
	}
	return errors.Join(errs...)
}

type named interface{ Name() string }

func storeName(s Store) string {
	if n, ok := s.(named); ok {
		return n.Name()
	}
	return "?"
}

// isEndEntity filters out CA certificates that tokens often carry.
func isEndEntity(c *x509.Certificate) bool {
	return !(c.BasicConstraintsValid && c.IsCA)
}
