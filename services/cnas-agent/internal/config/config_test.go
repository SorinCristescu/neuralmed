package config

import (
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestRoundTripAndModes(t *testing.T) {
	d := Dir(filepath.Join(t.TempDir(), "NeuralMed", "agent"))
	if _, err := d.Load(); !errors.Is(err, ErrNotPaired) {
		t.Fatalf("want ErrNotPaired, got %v", err)
	}
	_, k, _ := ed25519.GenerateKey(rand.Reader)
	if err := d.SaveKey(k); err != nil {
		t.Fatal(err)
	}
	c := &Config{App: "https://app.example", DeviceID: "dev", HubURL: "wss://hub.example"}
	if err := d.Save(c); err != nil {
		t.Fatal(err)
	}
	got, err := d.Load()
	if err != nil || got.App != c.App || got.DeviceID != c.DeviceID || got.HubURL != c.HubURL {
		t.Fatalf("Load = %+v, %v", got, err)
	}
	k2, err := d.LoadKey()
	if err != nil || !k2.Equal(k) {
		t.Fatalf("LoadKey: %v", err)
	}
	if runtime.GOOS != "windows" {
		for _, n := range []string{configFile, keyFile} {
			st, _ := os.Stat(d.path(n))
			if st.Mode().Perm() != 0o600 {
				t.Errorf("%s mode %v", n, st.Mode().Perm())
			}
		}
		st, _ := os.Stat(string(d))
		if st.Mode().Perm() != 0o700 {
			t.Errorf("dir mode %v", st.Mode().Perm())
		}
	}
	if err := d.Remove(); err != nil {
		t.Fatal(err)
	}
	if _, err := d.LoadKey(); !errors.Is(err, ErrNotPaired) {
		t.Fatalf("key survived Remove: %v", err)
	}
}
