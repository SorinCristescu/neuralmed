package update

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// ReplaceInPlace is the macOS mechanic (§9.4): write the new binary to a temp
// file in the same directory, then rename it over exe. The rename is atomic;
// the running process keeps its old inode.
func ReplaceInPlace(exe string, data []byte) error {
	dir := filepath.Dir(exe)
	f, err := os.CreateTemp(dir, "."+filepath.Base(exe)+".update-*")
	if err != nil {
		return err
	}
	tmp := f.Name()
	ok := false
	defer func() {
		if !ok {
			os.Remove(tmp)
		}
	}()
	if _, err := f.Write(data); err != nil {
		f.Close()
		return err
	}
	if err := f.Chmod(0o755); err != nil {
		f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmp, exe); err != nil {
		return err
	}
	ok = true
	return nil
}

// OldPath is where the Windows mechanic parks the running exe.
func OldPath(exe string) string { return exe + ".old" }

// SwapAndStart is the Windows mechanic (§9.4): rename the running exe to
// *.old (Windows allows renaming a running image, not overwriting it), write
// the new exe, then start it. On any failure before start the old exe is put
// back. The caller exits after a nil return; the new process calls
// CleanupOld.
func SwapAndStart(exe string, data []byte, start func(path string) error) error {
	old := OldPath(exe)
	_ = os.Remove(old) // left over from a previous update
	if err := os.Rename(exe, old); err != nil {
		return fmt.Errorf("rename to .old: %w", err)
	}
	restore := func(cause error) error {
		_ = os.Remove(exe)
		if rerr := os.Rename(old, exe); rerr != nil {
			return errors.Join(cause, fmt.Errorf("restore: %w", rerr))
		}
		return cause
	}
	if err := writeFile(exe, data); err != nil {
		return restore(err)
	}
	if err := start(exe); err != nil {
		return restore(fmt.Errorf("start: %w", err))
	}
	return nil
}

func writeFile(path string, data []byte) error {
	tmp := path + ".new"
	if err := os.WriteFile(tmp, data, 0o755); err != nil {
		os.Remove(tmp)
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		os.Remove(tmp)
		return err
	}
	return nil
}

// CleanupOld deletes exe.old, retrying while the previous process is still
// exiting and holding the image open. Missing file is fine.
func CleanupOld(exe string, tries int, every time.Duration) error {
	old := OldPath(exe)
	var err error
	for i := 0; i < tries; i++ {
		err = os.Remove(old)
		if err == nil || errors.Is(err, os.ErrNotExist) {
			return nil
		}
		time.Sleep(every)
	}
	return err
}
