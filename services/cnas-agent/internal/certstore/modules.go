package certstore

import (
	"os"
	"path/filepath"
	"runtime"
)

// DefaultPKCS11Modules lists candidate PKCS#11 modules for this OS. SafeNet
// Authentication Client (eToken; used by certSIGN, DigiSign and Trans Sped
// tokens) comes first; Thales IDPrime is a common alternative. Only paths
// that exist are loaded. $NM_PKCS11_MODULES (OS path-list separated)
// overrides the list.
func DefaultPKCS11Modules() []string {
	if v := os.Getenv("NM_PKCS11_MODULES"); v != "" {
		return filepath.SplitList(v)
	}
	switch runtime.GOOS {
	case "darwin":
		return []string{
			"/usr/local/lib/libeTPkcs11.dylib",
			"/Library/Frameworks/eToken.framework/Versions/Current/libeToken.dylib",
			"/usr/local/lib/libIDPrimePKCS11.dylib",
		}
	case "windows":
		return []string{
			`C:\Windows\System32\eTPKCS11.dll`,
			`C:\Windows\System32\IDPrimePKCS11.dll`,
		}
	default:
		return []string{
			"/usr/lib/libeTPkcs11.so",
			"/usr/lib/x86_64-linux-gnu/libeTPkcs11.so",
			"/usr/lib/libIDPrimePKCS11.so",
		}
	}
}
