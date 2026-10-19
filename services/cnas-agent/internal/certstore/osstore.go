//go:build windows || (darwin && cgo)

package certstore

import (
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/rsa"
	"fmt"
	"runtime"
	"strings"
	"sync"

	tscert "github.com/tailscale/certstore"

	"github.com/neuralmed/cnas-agent/internal/protocol"
)

// OSStoreAvailable reports whether this build has an OS keystore backend.
const OSStoreAvailable = true

// OSStore reads identities from the macOS Keychain (incl. CryptoTokenKit
// smart cards) or the Windows CurrentUser\MY store via CNG/CAPI. The OS or
// the token's minidriver shows its own PIN prompt at sign time, so this store
// never sees a PIN.
type OSStore struct {
	mu sync.Mutex
}

// OpenOS returns the OS keystore.
func OpenOS() (*OSStore, error) { return &OSStore{}, nil }

func (s *OSStore) Name() string { return osSource() }

func osSource() string {
	if runtime.GOOS == "windows" {
		return protocol.SourceCNG
	}
	return protocol.SourceKeychain
}

func (s *OSStore) List(ctx context.Context) ([]Cert, error) {
	var out []Cert
	err := s.each(func(c Cert, _ tscert.Identity) bool {
		out = append(out, c)
		return false
	})
	return out, err
}

func (s *OSStore) Signer(ctx context.Context, thumbprint string) (crypto.Signer, Cert, error) {
	thumbprint = strings.ToLower(thumbprint)
	var (
		found  tscert.Identity
		cert   Cert
		signer crypto.Signer
		serr   error
	)
	err := s.each(func(c Cert, id tscert.Identity) bool {
		if c.Thumbprint != thumbprint {
			return false
		}
		signer, serr = id.Signer()
		found, cert = id, c
		return true // keep id open
	})
	if err != nil {
		return nil, Cert{}, err
	}
	if found == nil {
		return nil, Cert{}, ErrNotFound
	}
	if serr != nil {
		found.Close()
		return nil, Cert{}, serr
	}
	switch signer.Public().(type) {
	case *rsa.PublicKey, *ecdsa.PublicKey:
	default:
		found.Close()
		return nil, Cert{}, fmt.Errorf("keystore: unsupported key type %T", signer.Public())
	}
	return &osSigner{Signer: signer, id: found}, cert, nil
}

// each walks identities; keep=true leaves that identity open for the caller.
func (s *OSStore) each(fn func(Cert, tscert.Identity) (keep bool)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	st, err := tscert.Open(tscert.User, tscert.ReadOnly)
	if err != nil {
		return err
	}
	defer st.Close()
	ids, err := st.Identities()
	if err != nil {
		return err
	}
	stop := false
	for _, id := range ids {
		if stop {
			id.Close()
			continue
		}
		x, err := id.Certificate()
		if err != nil || !isEndEntity(x) {
			id.Close()
			continue
		}
		c, err := NewCert(x.Raw, osSource(), "")
		if err != nil {
			id.Close()
			continue
		}
		if fn(c, id) {
			stop = true
			continue
		}
		id.Close()
	}
	return nil
}

type osSigner struct {
	crypto.Signer
	id   tscert.Identity
	once sync.Once
}

func (o *osSigner) Close() error {
	o.once.Do(o.id.Close)
	return nil
}
