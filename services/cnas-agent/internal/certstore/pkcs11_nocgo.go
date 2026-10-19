//go:build !cgo

package certstore

import (
	"context"
	"crypto"
	"log/slog"
)

// PKCS11Available reports whether this build can load PKCS#11 modules.
// miekg/pkcs11 needs cgo (dlopen), so CGO_ENABLED=0 builds have no PKCS#11.
const PKCS11Available = false

// PKCS11Store is a stub in builds without cgo.
type PKCS11Store struct{}

// OpenPKCS11 always returns ErrUnavailable without cgo.
func OpenPKCS11([]string, PinPrompter, *slog.Logger) (*PKCS11Store, error) {
	return nil, ErrUnavailable
}

func (*PKCS11Store) Name() string                         { return "pkcs11" }
func (*PKCS11Store) DropLogins()                          {}
func (*PKCS11Store) Close() error                         { return nil }
func (*PKCS11Store) List(context.Context) ([]Cert, error) { return nil, ErrUnavailable }
func (*PKCS11Store) Signer(context.Context, string) (crypto.Signer, Cert, error) {
	return nil, Cert{}, ErrUnavailable
}
