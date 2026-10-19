package update

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/neuralmed/cnas-agent/internal/api"
)

const plat = "darwin-universal"

// withTestKey swaps the compiled-in key for a test key pair.
func withTestKey(t *testing.T) ed25519.PrivateKey {
	t.Helper()
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	old := PublicKey
	PublicKey = pub
	t.Cleanup(func() { PublicKey = old })
	return priv
}

func release(priv ed25519.PrivateKey, platform, version string, data []byte) Release {
	sum := sha256.Sum256(data)
	sha := hex.EncodeToString(sum[:])
	sig := ed25519.Sign(priv, []byte("nm-agent-release\n"+platform+"\n"+version+"\n"+sha))
	return Release{Version: version, SHA256: sha, Signature: base64.StdEncoding.EncodeToString(sig)}
}

func TestCompiledInKey(t *testing.T) {
	if base64.StdEncoding.EncodeToString(PublicKey) != "bUiRc1qi6L1eM5tzv/IZ8ajyWuJ096NvSMWOTQw+OFM=" {
		t.Fatal("compiled-in release key changed")
	}
	if string(SignedMessage("windows-amd64", "0.2.0", "ab")) != "nm-agent-release\nwindows-amd64\n0.2.0\nab" {
		t.Fatal("signed message format")
	}
}

func TestVerify(t *testing.T) {
	priv := withTestKey(t)
	data := []byte("new binary v0.2.0")
	good := release(priv, plat, "0.2.0", data)

	if err := Verify(good, plat, "0.1.0", data); err != nil {
		t.Fatalf("good release refused: %v", err)
	}

	bad := good
	sig, _ := base64.StdEncoding.DecodeString(bad.Signature)
	sig[0] ^= 1
	bad.Signature = base64.StdEncoding.EncodeToString(sig)
	if err := Verify(bad, plat, "0.1.0", data); !errors.Is(err, ErrBadSignature) {
		t.Errorf("bad signature: %v", err)
	}

	if err := Verify(good, plat, "0.1.0", []byte("tampered")); !errors.Is(err, ErrBadHash) {
		t.Errorf("sha mismatch: %v", err)
	}

	if err := Verify(good, plat, "0.2.0", data); !errors.Is(err, ErrNotNewer) {
		t.Errorf("equal version: %v", err)
	}
	if err := Verify(good, plat, "0.3.0", data); !errors.Is(err, ErrNotNewer) {
		t.Errorf("older version: %v", err)
	}

	otherPlat := release(priv, "windows-amd64", "0.2.0", data)
	if err := Verify(otherPlat, plat, "0.1.0", data); !errors.Is(err, ErrBadSignature) {
		t.Errorf("signature for another platform: %v", err)
	}

	// Signed for 0.2.0, served as 0.9.0.
	relabelled := good
	relabelled.Version = "0.9.0"
	if err := Verify(relabelled, plat, "0.1.0", data); !errors.Is(err, ErrBadSignature) {
		t.Errorf("signature over another version: %v", err)
	}

	// Signed by a key that is not the release key.
	_, other, _ := ed25519.GenerateKey(rand.Reader)
	if err := Verify(release(other, plat, "0.2.0", data), plat, "0.1.0", data); !errors.Is(err, ErrBadSignature) {
		t.Errorf("foreign key: %v", err)
	}
}

func TestNewer(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{
		{"0.2.0", "0.1.0", true}, {"0.10.0", "0.9.0", true}, {"1.0.0", "1.0.0-rc.1", true},
		{"0.1.0", "0.1.0", false}, {"0.1.0", "0.2.0", false}, {"v0.2.0", "0.1.0", true},
		{"garbage", "0.1.0", false}, {"0.2.0", "dev", false},
	} {
		if got := Newer(c.a, c.b); got != c.want {
			t.Errorf("Newer(%q,%q)=%v", c.a, c.b, got)
		}
	}
}

func TestReplaceInPlace(t *testing.T) {
	// The macOS/Linux mechanic (restart_unix.go). Windows cannot rename over
	// an open file and uses SwapAndStart instead (restart_windows.go).
	if runtime.GOOS == "windows" {
		t.Skip("ReplaceInPlace is the unix mechanic; Windows uses SwapAndStart")
	}
	dir := t.TempDir()
	exe := filepath.Join(dir, "cnas-agent")
	os.WriteFile(exe, []byte("old"), 0o755)
	// Simulate the running process holding the old file open.
	f, _ := os.Open(exe)
	defer f.Close()
	if err := ReplaceInPlace(exe, []byte("new")); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(exe)
	st, _ := os.Stat(exe)
	if string(b) != "new" || st.Mode().Perm()&0o100 == 0 {
		t.Fatalf("content %q mode %v", b, st.Mode())
	}
	old := make([]byte, 3)
	f.Read(old)
	if string(old) != "old" {
		t.Fatal("running image was overwritten instead of replaced")
	}
	ents, _ := os.ReadDir(dir)
	if len(ents) != 1 {
		t.Fatalf("temp files left behind: %v", ents)
	}
}

func TestSwapAndStart(t *testing.T) {
	dir := t.TempDir()
	exe := filepath.Join(dir, "cnas-agent.exe")
	os.WriteFile(exe, []byte("old"), 0o755)
	os.WriteFile(OldPath(exe), []byte("stale"), 0o755)

	var started string
	if err := SwapAndStart(exe, []byte("new"), func(p string) error { started = p; return nil }); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(exe); string(b) != "new" || started != exe {
		t.Fatalf("exe %q started %q", b, started)
	}
	if b, _ := os.ReadFile(OldPath(exe)); string(b) != "old" {
		t.Fatalf(".old = %q", b)
	}
	// The new process cleans up.
	if err := CleanupOld(exe, 1, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(OldPath(exe)); !errors.Is(err, os.ErrNotExist) {
		t.Fatal(".old not removed")
	}

	// A failed start restores the old exe.
	os.WriteFile(exe, []byte("current"), 0o755)
	err := SwapAndStart(exe, []byte("broken"), func(string) error { return errors.New("boom") })
	if err == nil {
		t.Fatal("want error")
	}
	if b, _ := os.ReadFile(exe); string(b) != "current" {
		t.Fatalf("not restored: %q", b)
	}
	if _, err := os.Stat(OldPath(exe)); !errors.Is(err, os.ErrNotExist) {
		t.Fatal(".old left after restore")
	}
}

func TestCheckEndToEnd(t *testing.T) {
	priv := withTestKey(t)
	data := []byte("binary 0.2.0")
	rel := release(priv, plat, "0.2.0", data)
	var gotAuth, gotPlat string
	mux := http.NewServeMux()
	var srv *httptest.Server
	mux.HandleFunc("/api/agent/releases/latest", func(w http.ResponseWriter, r *http.Request) {
		gotAuth, gotPlat = r.Header.Get("Authorization"), r.URL.Query().Get("platform")
		rel.URL = srv.URL + "/bin"
		json.NewEncoder(w).Encode(rel)
	})
	mux.HandleFunc("/bin", func(w http.ResponseWriter, r *http.Request) { w.Write(data) })
	srv = httptest.NewServer(mux)
	defer srv.Close()

	client, _ := api.New(srv.URL)
	var installed []byte
	paused := false
	c := &Checker{
		Client: client, Current: "0.1.0", Platform: plat,
		Token:     func(context.Context) (string, error) { return "tok", nil },
		Install:   func(b []byte) error { installed = b; return nil },
		PauseJobs: func(fn func() error) error { paused = true; return fn() },
	}
	out, err := c.Check(context.Background())
	if err != nil || !out.Installed || string(installed) != string(data) || !paused {
		t.Fatalf("Check = %+v, %v, installed %q paused %v", out, err, installed, paused)
	}
	if gotAuth != "Bearer tok" || gotPlat != plat {
		t.Fatalf("request auth %q platform %q", gotAuth, gotPlat)
	}

	// Never while a job runs.
	installed = nil
	c.PauseJobs = func(func() error) error { return ErrJobsBusy }
	if _, err := c.Check(context.Background()); !errors.Is(err, ErrJobsBusy) || installed != nil {
		t.Fatalf("installed during a job: %v", err)
	}

	// Up to date: nothing downloaded or installed.
	c.PauseJobs = nil
	c.Current = "0.2.0"
	if out, err := c.Check(context.Background()); err != nil || out.Installed {
		t.Fatalf("up to date: %+v %v", out, err)
	}
}

func TestCheckNoRelease(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	defer srv.Close()
	client, _ := api.New(srv.URL)
	c := &Checker{Client: client, Current: "0.1.0", Platform: plat, Token: func(context.Context) (string, error) { return "t", nil }}
	if out, err := c.Check(context.Background()); err != nil || out.Installed || out.Latest != "" {
		t.Fatalf("%+v %v", out, err)
	}
}

func TestSchedule(t *testing.T) {
	if DefaultSchedule.Next(0) != 2*time.Minute {
		t.Fatal("first check must be 2 min after start")
	}
	for i := 1; i < 200; i++ {
		d := DefaultSchedule.Next(i)
		if d < 6*time.Hour-36*time.Minute || d > 6*time.Hour+36*time.Minute {
			t.Fatalf("interval %v outside 6 h ± 10 %%", d)
		}
	}
}
