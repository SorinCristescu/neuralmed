package agent

import "testing"

func TestNormalizeCode(t *testing.T) {
	for in, want := range map[string]string{"abcd-efgh": "ABCD-EFGH", "ABCDEFGH": "ABCD-EFGH", " k7m2 pq9z ": "K7M2-PQ9Z"} {
		if got, err := NormalizeCode(in); err != nil || got != want {
			t.Errorf("%q → %q, %v", in, got, err)
		}
	}
	for _, in := range []string{"ABCD-EFG", "ABCD-EFGI", "ABCD-EFG0", "ABCD-EFG1", "ABCDEFGHJ"} {
		if _, err := NormalizeCode(in); err == nil {
			t.Errorf("%q accepted", in)
		}
	}
}
