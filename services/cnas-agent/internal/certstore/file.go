//go:build devfile

package certstore

import (
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/rsa"
	"fmt"
	"os"
	"path/filepath"

	"software.sslmate.com/src/go-pkcs12"

	"github.com/neuralmed/cnas-agent/internal/protocol"
)

// FileStoreAvailable is true only in builds made with -tags devfile.
// Release builds must not set this tag (protocol §3).
const FileStoreAvailable = true

// FileStore serves PKCS#12 files from disk. DEVELOPMENT ONLY.
type FileStore struct {
	paths    []string
	password string
}

// OpenFile reads $NM_AGENT_DEV_P12 (path list) and $NM_AGENT_DEV_P12_PASSWORD.
func OpenFile() (*FileStore, error) {
	v := os.Getenv("NM_AGENT_DEV_P12")
	if v == "" {
		return nil, ErrUnavailable
	}
	return &FileStore{paths: filepath.SplitList(v), password: os.Getenv("NM_AGENT_DEV_P12_PASSWORD")}, nil
}

func (s *FileStore) Name() string { return "file" }

type fileEntry struct {
	cert Cert
	key  crypto.Signer
}

func (s *FileStore) load() ([]fileEntry, error) {
	var out []fileEntry
	for _, p := range s.paths {
		b, err := os.ReadFile(p)
		if err != nil {
			return nil, err
		}
		key, leaf, _, err := pkcs12.DecodeChain(b, s.password)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", p, err)
		}
		sg, ok := key.(crypto.Signer)
		if !ok {
			continue
		}
		switch sg.(type) {
		case *rsa.PrivateKey, *ecdsa.PrivateKey:
		default:
			continue
		}
		c, err := NewCert(leaf.Raw, protocol.SourceFile, filepath.Base(p))
		if err != nil {
			return nil, err
		}
		out = append(out, fileEntry{cert: c, key: sg})
	}
	return out, nil
}

func (s *FileStore) List(ctx context.Context) ([]Cert, error) {
	es, err := s.load()
	if err != nil {
		return nil, err
	}
	out := make([]Cert, 0, len(es))
	for _, e := range es {
		out = append(out, e.cert)
	}
	return out, nil
}

func (s *FileStore) Signer(ctx context.Context, thumbprint string) (crypto.Signer, Cert, error) {
	es, err := s.load()
	if err != nil {
		return nil, Cert{}, err
	}
	for _, e := range es {
		if e.cert.Thumbprint == thumbprint {
			return e.key, e.cert, nil
		}
	}
	return nil, Cert{}, ErrNotFound
}
