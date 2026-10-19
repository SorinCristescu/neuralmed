// Package allowlist is the fixed set of CNAS endpoints the agent may open an
// mTLS connection to (protocol §5 "Planned": cnas_soap). The cloud chooses
// the request; the agent chooses where it may go.
package allowlist

import (
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
)

var hosts = map[string]bool{
	"www.siui.ro":      true,
	"sipe.siui.ro":     true,
	"testsiui.siui.ro": true,
	"testsipe.siui.ro": true,
}

var ports = map[int]bool{443: true, 444: true}

// Check accepts exactly an allowlisted host name (case-insensitive, no
// trailing dot, no IP literal) on port 443 or 444.
func Check(host string, port int) error {
	h := strings.ToLower(host)
	if !hosts[h] {
		return fmt.Errorf("host %q is not allowlisted", host)
	}
	if !ports[port] {
		return fmt.Errorf("port %d is not allowlisted", port)
	}
	return nil
}

// CheckURL validates an https URL against the allowlist. A URL without a port
// means 443.
func CheckURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil {
		return nil, err
	}
	if u.Scheme != "https" {
		return nil, fmt.Errorf("scheme %q is not allowed", u.Scheme)
	}
	if u.User != nil {
		return nil, fmt.Errorf("userinfo is not allowed")
	}
	host, portStr := u.Hostname(), u.Port()
	port := 443
	if portStr != "" {
		p, err := strconv.Atoi(portStr)
		if err != nil {
			return nil, fmt.Errorf("bad port %q", portStr)
		}
		port = p
	}
	if devLoopback && (host == "127.0.0.1" || strings.EqualFold(host, "localhost")) {
		return u, nil // -tags devfile only: a local fake CNAS server
	}
	if net.ParseIP(host) != nil {
		return nil, fmt.Errorf("IP literals are not allowed")
	}
	if err := Check(host, port); err != nil {
		return nil, err
	}
	return u, nil
}
