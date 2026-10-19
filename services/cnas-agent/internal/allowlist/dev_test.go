//go:build devfile

package allowlist

import "testing"

func TestDevAcceptsLoopback(t *testing.T) {
	for _, u := range []string{"https://127.0.0.1:8443/x", "https://localhost:9999/"} {
		if _, err := CheckURL(u); err != nil {
			t.Errorf("%s refused in a devfile build: %v", u, err)
		}
	}
	for _, u := range []string{"http://127.0.0.1:8443/", "https://10.0.0.1/", "https://evil.siui.ro/"} {
		if _, err := CheckURL(u); err == nil {
			t.Errorf("%s accepted", u)
		}
	}
}
