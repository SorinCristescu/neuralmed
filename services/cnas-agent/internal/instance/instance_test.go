package instance

import (
	"errors"
	"testing"
)

func TestSingleInstance(t *testing.T) {
	dir := t.TempDir()
	l, err := Acquire(dir, 0)
	if err != nil {
		t.Fatal(err)
	}
	// flock is per open file description, so a second open in the same
	// process contends like another process would.
	if _, err := Acquire(dir, 0); !errors.Is(err, ErrRunning) {
		t.Fatalf("second Acquire = %v, want ErrRunning", err)
	}
	if err := l.Release(); err != nil {
		t.Fatal(err)
	}
	l2, err := Acquire(dir, 0)
	if err != nil {
		t.Fatalf("Acquire after Release: %v", err)
	}
	l2.Release()
}
