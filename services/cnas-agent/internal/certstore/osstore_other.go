//go:build !(windows || (darwin && cgo))

package certstore

import (
	"context"
	"crypto"
)

// OSStoreAvailable reports whether this build has an OS keystore backend.
// Linux has none; darwin needs cgo (Security.framework).
const OSStoreAvailable = false

// OSStore is a stub on platforms without an OS keystore backend.
type OSStore struct{}

// OpenOS returns ErrUnavailable here.
func OpenOS() (*OSStore, error) { return nil, ErrUnavailable }

func (*OSStore) Name() string                         { return "os" }
func (*OSStore) List(context.Context) ([]Cert, error) { return nil, ErrUnavailable }
func (*OSStore) Signer(context.Context, string) (crypto.Signer, Cert, error) {
	return nil, Cert{}, ErrUnavailable
}
