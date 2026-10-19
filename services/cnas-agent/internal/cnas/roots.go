package cnas

import "crypto/x509"

// systemRoots is the OS trust store, plus the dev CA in devfile builds.
func systemRoots() (*x509.CertPool, error) {
	p, err := x509.SystemCertPool()
	if err != nil {
		return nil, err
	}
	return addDevCA(p)
}
