//go:build !devfile

package allowlist

import "testing"

// Release builds must refuse loopback, whatever the port.
func TestReleaseRefusesLoopback(t *testing.T) {
	for _, u := range []string{"https://127.0.0.1:8443/x", "https://localhost:443/", "https://localhost:444/", "https://127.0.0.1/"} {
		if _, err := CheckURL(u); err == nil {
			t.Errorf("%s accepted in a release build", u)
		}
	}
}
