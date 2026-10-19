//go:build !devfile

package certstore

import (
	"context"
	"crypto"
)

// FileStoreAvailable is true only in builds made with -tags devfile.
const FileStoreAvailable = false

// FileStore is compiled out of release builds (protocol §3).
type FileStore struct{}

// OpenFile always returns ErrUnavailable without the devfile tag.
func OpenFile() (*FileStore, error) { return nil, ErrUnavailable }

func (*FileStore) Name() string                         { return "file" }
func (*FileStore) List(context.Context) ([]Cert, error) { return nil, ErrUnavailable }
func (*FileStore) Signer(context.Context, string) (crypto.Signer, Cert, error) {
	return nil, Cert{}, ErrUnavailable
}
