//go:build devfile

package cnas

import (
	"crypto/x509"
	"fmt"
	"os"
)

// addDevCA adds the PEM CA at $NM_AGENT_DEV_CA (devfile builds only), for a
// local fake CNAS server.
func addDevCA(p *x509.CertPool) (*x509.CertPool, error) {
	path := os.Getenv("NM_AGENT_DEV_CA")
	if path == "" {
		return p, nil
	}
	pem, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if !p.AppendCertsFromPEM(pem) {
		return nil, fmt.Errorf("NM_AGENT_DEV_CA: no certificate in %s", path)
	}
	return p, nil
}
