package dialog

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"strings"

	"golang.org/x/term"
)

// Input asks for one line of text. ErrCancelled on cancel.
func Input(ctx context.Context, title, text, def string) (string, error) {
	var out []byte
	var err error
	switch {
	case runtime.GOOS == "darwin":
		out, err = run(ctx, nil, "osascript", "-e", macInput, title, text, def, btnOK, btnCancel)
		if err != nil && isMacCancel(err) {
			return "", ErrCancelled
		}
	case runtime.GOOS == "windows":
		out, err = powershell(ctx, psInput, []string{
			"NM_DLG_TITLE=" + title, "NM_DLG_TEXT=" + text, "NM_DLG_DEFAULT=" + def,
			"NM_DLG_OK=" + btnOK, "NM_DLG_CANCEL=" + btnCancel,
		})
		if err == nil {
			if len(out) == 0 || out[0] != '1' {
				return "", ErrCancelled
			}
			out = out[1:]
		}
	case hasZenity():
		out, err = run(ctx, nil, "zenity", "--entry", "--title", title, "--text", text, "--entry-text", def)
		var ee *exec.ExitError
		if errors.As(err, &ee) && ee.ExitCode() == 1 {
			return "", ErrCancelled
		}
	default:
		if !term.IsTerminal(int(os.Stdin.Fd())) {
			return "", ErrNoDialog
		}
		fmt.Fprintf(os.Stderr, "\n%s\n%s: ", title, text)
		line, rerr := bufio.NewReader(os.Stdin).ReadString('\n')
		if rerr != nil && line == "" {
			return "", ErrCancelled
		}
		out = []byte(line)
	}
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(string(out)), nil
}

// Kind of a message dialog.
type Kind int

const (
	KindInfo Kind = iota
	KindError
)

// Message shows text with a single OK button.
func Message(ctx context.Context, kind Kind, title, text string) error {
	switch {
	case runtime.GOOS == "darwin":
		icon := "note"
		if kind == KindError {
			icon = "stop"
		}
		_, err := run(ctx, nil, "osascript", "-e", macMessage, title, text, btnOK, icon)
		if err != nil && isMacCancel(err) {
			return nil
		}
		return err
	case runtime.GOOS == "windows":
		icon := "Information"
		if kind == KindError {
			icon = "Error"
		}
		_, err := powershell(ctx, psMessage, []string{"NM_DLG_TITLE=" + title, "NM_DLG_TEXT=" + text, "NM_DLG_ICON=" + icon})
		return err
	case hasZenity():
		k := "--info"
		if kind == KindError {
			k = "--error"
		}
		_, err := run(ctx, nil, "zenity", k, "--no-markup", "--title", title, "--text", text)
		return err
	}
	fmt.Fprintf(os.Stderr, "\n%s\n%s\n", title, text)
	return nil
}

const macInput = `on run argv
set r to display dialog (item 2 of argv) with title (item 1 of argv) default answer (item 3 of argv) buttons {(item 5 of argv), (item 4 of argv)} default button (item 4 of argv) cancel button (item 5 of argv)
return text returned of r
end run`

const macMessage = `on run argv
if (item 4 of argv) is "stop" then
display dialog (item 2 of argv) with title (item 1 of argv) buttons {(item 3 of argv)} default button (item 3 of argv) with icon stop
else
display dialog (item 2 of argv) with title (item 1 of argv) buttons {(item 3 of argv)} default button (item 3 of argv) with icon note
end if
end run`

const psInput = psPrelude + `$f = New-Object System.Windows.Forms.Form
$f.Text = $env:NM_DLG_TITLE; $f.Width = 440; $f.Height = 200; $f.TopMost = $true
$f.FormBorderStyle = 'FixedDialog'; $f.StartPosition = 'CenterScreen'; $f.MaximizeBox = $false; $f.MinimizeBox = $false
$l = New-Object System.Windows.Forms.Label; $l.Text = $env:NM_DLG_TEXT; $l.Left = 12; $l.Top = 12; $l.Width = 400; $l.Height = 50
$t = New-Object System.Windows.Forms.TextBox; $t.Text = $env:NM_DLG_DEFAULT; $t.Left = 12; $t.Top = 70; $t.Width = 400
$ok = New-Object System.Windows.Forms.Button; $ok.Text = $env:NM_DLG_OK; $ok.Left = 236; $ok.Top = 110; $ok.DialogResult = 'OK'
$c = New-Object System.Windows.Forms.Button; $c.Text = $env:NM_DLG_CANCEL; $c.Left = 326; $c.Top = 110; $c.DialogResult = 'Cancel'
$f.AcceptButton = $ok; $f.CancelButton = $c
$f.Controls.AddRange(@($l, $t, $ok, $c))
$f.Add_Shown({ $f.Activate(); $t.Focus() })
if ($f.ShowDialog() -eq 'OK') { [Console]::Out.Write('1' + $t.Text) } else { [Console]::Out.Write('0') }`

const psMessage = psPrelude + `[void][System.Windows.Forms.MessageBox]::Show($env:NM_DLG_TEXT, $env:NM_DLG_TITLE, 'OK', $env:NM_DLG_ICON)`
