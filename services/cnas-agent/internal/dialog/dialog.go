// Package dialog shows native yes/no and password dialogs: osascript on
// macOS, PowerShell/WinForms on Windows, zenity on Linux, and the terminal as
// a fallback. Text is passed to the helper process as argv/environment, never
// spliced into script source, because parts of it come from the server.
package dialog

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"unicode"

	"golang.org/x/term"
)

var (
	// ErrCancelled: the user dismissed the dialog.
	ErrCancelled = errors.New("dialog cancelled")
	// ErrNoDialog: no GUI helper and no terminal.
	ErrNoDialog = errors.New("no dialog mechanism available")
)

const (
	btnYes    = "Continuă"
	btnNo     = "Refuz"
	btnOK     = "OK"
	btnCancel = "Anulează"
)

// Clean strips control characters (except newlines) and caps length, so
// server-supplied text cannot spoof dialog layout.
func Clean(s string, max int) string {
	var b strings.Builder
	n := 0
	for _, r := range s {
		if n >= max {
			b.WriteString("…")
			break
		}
		if r == '\n' || !unicode.IsControl(r) && r != '‮' && r != '‭' {
			b.WriteRune(r)
			n++
		}
	}
	return b.String()
}

// Confirm asks a yes/no question. It returns false (not an error) on "no".
func Confirm(ctx context.Context, title, text string) (bool, error) {
	switch runtime.GOOS {
	case "darwin":
		return confirmMac(ctx, title, text)
	case "windows":
		return confirmWindows(ctx, title, text)
	}
	if hasZenity() {
		return confirmZenity(ctx, title, text)
	}
	return confirmTerminal(title, text)
}

// Password asks for a secret. The caller must zero the returned slice.
func Password(ctx context.Context, title, text string) ([]byte, error) {
	switch runtime.GOOS {
	case "darwin":
		return passwordMac(ctx, title, text)
	case "windows":
		return passwordWindows(ctx, title, text)
	}
	if hasZenity() {
		return passwordZenity(ctx, title, text)
	}
	return passwordTerminal(title, text)
}

// --- macOS -----------------------------------------------------------------

const macConfirm = `on run argv
display dialog (item 2 of argv) with title (item 1 of argv) buttons {(item 4 of argv), (item 3 of argv)} default button (item 3 of argv) cancel button (item 4 of argv) with icon caution
return "yes"
end run`

const macPassword = `on run argv
set r to display dialog (item 2 of argv) with title (item 1 of argv) default answer "" with hidden answer buttons {(item 4 of argv), (item 3 of argv)} default button (item 3 of argv) cancel button (item 4 of argv) with icon note
return text returned of r
end run`

func confirmMac(ctx context.Context, title, text string) (bool, error) {
	out, err := run(ctx, nil, "osascript", "-e", macConfirm, title, text, btnYes, btnNo)
	defer zero(out)
	if err != nil {
		if isMacCancel(err) {
			return false, nil
		}
		return false, err
	}
	return strings.TrimSpace(string(out)) == "yes", nil
}

func passwordMac(ctx context.Context, title, text string) ([]byte, error) {
	out, err := run(ctx, nil, "osascript", "-e", macPassword, title, text, btnOK, btnCancel)
	if err != nil {
		zero(out)
		if isMacCancel(err) {
			return nil, ErrCancelled
		}
		return nil, err
	}
	return trimNewline(out), nil
}

func isMacCancel(err error) bool {
	var ee *exec.ExitError
	// osascript exits 1 with "User canceled. (-128)" on the cancel button.
	return errors.As(err, &ee) && bytes.Contains(ee.Stderr, []byte("-128"))
}

// --- Windows ---------------------------------------------------------------

const psPrelude = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
`

const psConfirm = psPrelude + `$r = [System.Windows.Forms.MessageBox]::Show($env:NM_DLG_TEXT, $env:NM_DLG_TITLE, 'YesNo', 'Question', 'Button2')
if ($r -eq 'Yes') { [Console]::Out.Write('yes') } else { [Console]::Out.Write('no') }`

const psPassword = psPrelude + `$f = New-Object System.Windows.Forms.Form
$f.Text = $env:NM_DLG_TITLE; $f.Width = 420; $f.Height = 210; $f.TopMost = $true
$f.FormBorderStyle = 'FixedDialog'; $f.StartPosition = 'CenterScreen'; $f.MaximizeBox = $false; $f.MinimizeBox = $false
$l = New-Object System.Windows.Forms.Label; $l.Text = $env:NM_DLG_TEXT; $l.Left = 12; $l.Top = 12; $l.Width = 380; $l.Height = 60
$t = New-Object System.Windows.Forms.TextBox; $t.UseSystemPasswordChar = $true; $t.Left = 12; $t.Top = 80; $t.Width = 380
$ok = New-Object System.Windows.Forms.Button; $ok.Text = $env:NM_DLG_OK; $ok.Left = 216; $ok.Top = 120; $ok.DialogResult = 'OK'
$c = New-Object System.Windows.Forms.Button; $c.Text = $env:NM_DLG_CANCEL; $c.Left = 306; $c.Top = 120; $c.DialogResult = 'Cancel'
$f.AcceptButton = $ok; $f.CancelButton = $c
$f.Controls.AddRange(@($l, $t, $ok, $c))
$f.Add_Shown({ $f.Activate(); $t.Focus() })
if ($f.ShowDialog() -eq 'OK') { [Console]::Out.Write('1' + $t.Text) } else { [Console]::Out.Write('0') }
$t.Text = ''`

func powershell(ctx context.Context, script string, env []string) ([]byte, error) {
	env = append(os.Environ(), env...)
	return run(ctx, env, "powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-STA", "-Command", script)
}

func confirmWindows(ctx context.Context, title, text string) (bool, error) {
	out, err := powershell(ctx, psConfirm, []string{"NM_DLG_TITLE=" + title, "NM_DLG_TEXT=" + text})
	if err != nil {
		return false, err
	}
	return strings.TrimSpace(string(out)) == "yes", nil
}

func passwordWindows(ctx context.Context, title, text string) ([]byte, error) {
	out, err := powershell(ctx, psPassword, []string{
		"NM_DLG_TITLE=" + title, "NM_DLG_TEXT=" + text, "NM_DLG_OK=" + btnOK, "NM_DLG_CANCEL=" + btnCancel,
	})
	if err != nil {
		zero(out)
		return nil, err
	}
	if len(out) == 0 || out[0] != '1' {
		zero(out)
		return nil, ErrCancelled
	}
	pin := bytes.Clone(out[1:])
	zero(out)
	return pin, nil
}

// --- Linux (zenity) --------------------------------------------------------

func hasZenity() bool {
	if os.Getenv("DISPLAY") == "" && os.Getenv("WAYLAND_DISPLAY") == "" {
		return false
	}
	_, err := exec.LookPath("zenity")
	return err == nil
}

func confirmZenity(ctx context.Context, title, text string) (bool, error) {
	_, err := run(ctx, nil, "zenity", "--question", "--no-markup", "--title", title, "--text", text, "--ok-label", btnYes, "--cancel-label", btnNo)
	var ee *exec.ExitError
	if errors.As(err, &ee) && ee.ExitCode() == 1 {
		return false, nil
	}
	return err == nil, err
}

func passwordZenity(ctx context.Context, title, text string) ([]byte, error) {
	out, err := run(ctx, nil, "zenity", "--password", "--title", title+" — "+text)
	if err != nil {
		zero(out)
		return nil, ErrCancelled
	}
	return trimNewline(out), nil
}

// --- terminal --------------------------------------------------------------

func confirmTerminal(title, text string) (bool, error) {
	if !term.IsTerminal(int(os.Stdin.Fd())) {
		return false, ErrNoDialog
	}
	fmt.Fprintf(os.Stderr, "\n%s\n%s\n[da/NU]: ", title, text)
	var ans string
	fmt.Fscanln(os.Stdin, &ans)
	a := strings.ToLower(strings.TrimSpace(ans))
	return a == "da" || a == "d" || a == "y" || a == "yes", nil
}

func passwordTerminal(title, text string) ([]byte, error) {
	if !term.IsTerminal(int(os.Stdin.Fd())) {
		return nil, ErrNoDialog
	}
	fmt.Fprintf(os.Stderr, "\n%s\n%s: ", title, text)
	b, err := term.ReadPassword(int(os.Stdin.Fd()))
	fmt.Fprintln(os.Stderr)
	if err != nil {
		return nil, err
	}
	if len(b) == 0 {
		return nil, ErrCancelled
	}
	return b, nil
}

// --- helpers ---------------------------------------------------------------

// run executes a helper and returns stdout. Stdout is collected in a buffer
// the caller zeroes; stderr is kept only for cancel detection.
func run(ctx context.Context, env []string, name string, args ...string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	if env != nil {
		cmd.Env = env
	}
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	err := cmd.Run()
	out := stdout.Bytes()
	if err != nil {
		var ee *exec.ExitError
		if errors.As(err, &ee) {
			ee.Stderr = stderr.Bytes()
		}
		if ctx.Err() != nil {
			return out, ctx.Err()
		}
	}
	return out, err
}

func trimNewline(b []byte) []byte {
	n := len(b)
	if n > 0 && b[n-1] == '\n' {
		n--
	}
	if n > 0 && b[n-1] == '\r' {
		n--
	}
	out := bytes.Clone(b[:n])
	zero(b)
	return out
}

func zero(b []byte) {
	for i := range b {
		b[i] = 0
	}
}
