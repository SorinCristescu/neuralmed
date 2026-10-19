//go:build !devfile

package cnas

import "crypto/x509"

// addDevCA is a no-op in release builds: only the system roots.
func addDevCA(p *x509.CertPool) (*x509.CertPool, error) { return p, nil }
