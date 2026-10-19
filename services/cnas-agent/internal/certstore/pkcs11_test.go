//go:build cgo

package certstore

import (
	"bytes"
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"errors"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/miekg/pkcs11"

	"github.com/neuralmed/cnas-agent/internal/testpki"
)

// fakeToken is an in-memory PKCS#11 token with software keys.
type fakeToken struct {
	label     string
	flags     uint
	pin       string
	objs      []fakeObj
	loggedIn  bool
	ctxAuth   bool
	found     []pkcs11.ObjectHandle
	signKey   int
	signMech  uint
	logins    []uint // user types
	open      int    // open sessions; closing the last one logs out
	nextSH    pkcs11.SessionHandle
	removed   bool
	lastPins  []string
	lastInput []byte
}

type fakeObj struct {
	attrs      []*pkcs11.Attribute
	private    bool
	key        crypto.Signer
	alwaysAuth bool
}

func (f *fakeToken) addCert(der, id []byte) {
	f.objs = append(f.objs, fakeObj{attrs: []*pkcs11.Attribute{
		pkcs11.NewAttribute(pkcs11.CKA_CLASS, pkcs11.CKO_CERTIFICATE),
		pkcs11.NewAttribute(pkcs11.CKA_CERTIFICATE_TYPE, pkcs11.CKC_X_509),
		pkcs11.NewAttribute(pkcs11.CKA_VALUE, der),
		pkcs11.NewAttribute(pkcs11.CKA_ID, id),
	}})
}

func (f *fakeToken) addKey(k crypto.Signer, id []byte, alwaysAuth bool) {
	f.objs = append(f.objs, fakeObj{private: true, key: k, alwaysAuth: alwaysAuth, attrs: []*pkcs11.Attribute{
		pkcs11.NewAttribute(pkcs11.CKA_CLASS, pkcs11.CKO_PRIVATE_KEY),
		pkcs11.NewAttribute(pkcs11.CKA_ID, id),
		pkcs11.NewAttribute(pkcs11.CKA_ALWAYS_AUTHENTICATE, alwaysAuth),
	}})
}

func (f *fakeToken) GetSlotList(bool) ([]uint, error) {
	if f.removed {
		return nil, nil
	}
	return []uint{7}, nil
}
func (f *fakeToken) GetTokenInfo(uint) (pkcs11.TokenInfo, error) {
	return pkcs11.TokenInfo{Label: f.label + "   ", Flags: f.flags}, nil
}
func (f *fakeToken) OpenSession(uint, uint) (pkcs11.SessionHandle, error) {
	if f.removed {
		return 0, pkcs11.Error(pkcs11.CKR_TOKEN_NOT_PRESENT)
	}
	f.open++
	f.nextSH++
	return f.nextSH, nil
}
func (f *fakeToken) CloseSession(pkcs11.SessionHandle) error {
	if f.open > 0 {
		f.open--
	}
	if f.open == 0 {
		f.loggedIn = false
	}
	return nil
}
func (f *fakeToken) GetSessionInfo(pkcs11.SessionHandle) (pkcs11.SessionInfo, error) {
	if f.removed {
		return pkcs11.SessionInfo{}, pkcs11.Error(pkcs11.CKR_DEVICE_REMOVED)
	}
	st := uint(pkcs11.CKS_RO_PUBLIC_SESSION)
	if f.loggedIn {
		st = pkcs11.CKS_RO_USER_FUNCTIONS
	}
	return pkcs11.SessionInfo{State: st}, nil
}
func (f *fakeToken) Login(_ pkcs11.SessionHandle, ut uint, pin string) error {
	f.logins = append(f.logins, ut)
	f.lastPins = append(f.lastPins, strings.Clone(pin))
	if f.flags&pkcs11.CKF_PROTECTED_AUTHENTICATION_PATH != 0 {
		if pin != "" {
			return pkcs11.Error(pkcs11.CKR_ARGUMENTS_BAD)
		}
	} else if pin != f.pin {
		return pkcs11.Error(pkcs11.CKR_PIN_INCORRECT)
	}
	if ut == pkcs11.CKU_CONTEXT_SPECIFIC {
		f.ctxAuth = true
	} else {
		f.loggedIn = true
	}
	return nil
}
func (f *fakeToken) Logout(pkcs11.SessionHandle) error { f.loggedIn = false; return nil }
func (f *fakeToken) FindObjectsInit(_ pkcs11.SessionHandle, tmpl []*pkcs11.Attribute) error {
	f.found = nil
	for i, o := range f.objs {
		if o.private && !f.loggedIn && f.flags&pkcs11.CKF_LOGIN_REQUIRED != 0 {
			continue
		}
		if matches(o.attrs, tmpl) {
			f.found = append(f.found, pkcs11.ObjectHandle(i+1))
		}
	}
	return nil
}
func matches(have, want []*pkcs11.Attribute) bool {
	for _, w := range want {
		ok := false
		for _, h := range have {
			if h.Type == w.Type && bytes.Equal(h.Value, w.Value) {
				ok = true
			}
		}
		if !ok {
			return false
		}
	}
	return true
}
func (f *fakeToken) FindObjects(_ pkcs11.SessionHandle, max int) ([]pkcs11.ObjectHandle, bool, error) {
	n := min(max, len(f.found))
	out := f.found[:n]
	f.found = f.found[n:]
	return out, false, nil
}
func (f *fakeToken) FindObjectsFinal(pkcs11.SessionHandle) error { return nil }
func (f *fakeToken) GetAttributeValue(_ pkcs11.SessionHandle, o pkcs11.ObjectHandle, a []*pkcs11.Attribute) ([]*pkcs11.Attribute, error) {
	obj := f.objs[int(o)-1]
	var out []*pkcs11.Attribute
	for _, w := range a {
		found := false
		for _, h := range obj.attrs {
			if h.Type == w.Type {
				out = append(out, &pkcs11.Attribute{Type: h.Type, Value: bytes.Clone(h.Value)})
				found = true
			}
		}
		if !found {
			return nil, pkcs11.Error(pkcs11.CKR_ATTRIBUTE_TYPE_INVALID)
		}
	}
	return out, nil
}
func (f *fakeToken) SignInit(_ pkcs11.SessionHandle, m []*pkcs11.Mechanism, o pkcs11.ObjectHandle) error {
	if f.removed {
		return pkcs11.Error(pkcs11.CKR_DEVICE_REMOVED)
	}
	if !f.loggedIn {
		return pkcs11.Error(pkcs11.CKR_USER_NOT_LOGGED_IN)
	}
	f.signKey, f.signMech, f.ctxAuth = int(o)-1, m[0].Mechanism, false
	return nil
}
func (f *fakeToken) Sign(_ pkcs11.SessionHandle, data []byte) ([]byte, error) {
	obj := f.objs[f.signKey]
	if obj.alwaysAuth && !f.ctxAuth {
		return nil, pkcs11.Error(pkcs11.CKR_USER_NOT_LOGGED_IN)
	}
	f.lastInput = bytes.Clone(data)
	switch k := obj.key.(type) {
	case *rsa.PrivateKey:
		if f.signMech != pkcs11.CKM_RSA_PKCS {
			return nil, pkcs11.Error(pkcs11.CKR_MECHANISM_INVALID)
		}
		// CKM_RSA_PKCS: PKCS#1 v1.5 type-1 padding over the given bytes, no
		// hashing, no DigestInfo added. Go does exactly this with Hash(0).
		return rsa.SignPKCS1v15(nil, k, crypto.Hash(0), data)
	case *ecdsa.PrivateKey:
		if f.signMech != pkcs11.CKM_ECDSA {
			return nil, pkcs11.Error(pkcs11.CKR_MECHANISM_INVALID)
		}
		r, s, err := ecdsa.Sign(rand.Reader, k, data)
		if err != nil {
			return nil, err
		}
		out := make([]byte, 64)
		r.FillBytes(out[:32])
		s.FillBytes(out[32:])
		return out, nil
	}
	return nil, pkcs11.Error(pkcs11.CKR_KEY_TYPE_INCONSISTENT)
}

type recPin struct {
	pin  string
	reqs []PinRequest
	err  error
}

func (r *recPin) PromptPIN(_ context.Context, req PinRequest) ([]byte, error) {
	r.reqs = append(r.reqs, req)
	if r.err != nil {
		return nil, r.err
	}
	return []byte(r.pin), nil
}

func newFake(t *testing.T, key crypto.Signer, alwaysAuth bool, flags uint) (*fakeToken, Cert) {
	t.Helper()
	ft := &fakeToken{label: "eToken 5110", pin: "1234", flags: flags | pkcs11.CKF_LOGIN_REQUIRED}
	der := testpki.Cert("POP ION", key.Public())
	ft.addCert(der, []byte{0xAB})
	ft.addKey(key, []byte{0xAB}, alwaysAuth)
	// A CA certificate on the token must not be listed.
	ft.addCert(testpki.CA(), []byte{0xCD})
	c, err := NewCert(der, "pkcs11", "eToken 5110")
	if err != nil {
		t.Fatal(err)
	}
	return ft, c
}

func TestDigestInfoPrefix(t *testing.T) {
	d := sha256.Sum256([]byte("x"))
	di, err := rsaPKCS1DigestInfo(crypto.SHA256, d[:])
	if err != nil {
		t.Fatal(err)
	}
	// DER: SEQUENCE { SEQUENCE { OID 2.16.840.1.101.3.4.2.1, NULL }, OCTET STRING(32) }
	wantHdr := []byte{0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20}
	if !bytes.Equal(di[:len(wantHdr)], wantHdr) || !bytes.Equal(di[len(wantHdr):], d[:]) {
		t.Fatalf("DigestInfo = %x", di)
	}
	// CKM_RSA_PKCS over DigestInfo must equal RSASSA-PKCS1-v1_5/SHA-256.
	k := testpki.RSAKey()
	raw, _ := rsa.SignPKCS1v15(nil, k, crypto.Hash(0), di)
	if err := rsa.VerifyPKCS1v15(&k.PublicKey, crypto.SHA256, d[:], raw); err != nil {
		t.Fatal(err)
	}
	if _, err := rsaPKCS1DigestInfo(crypto.SHA256, d[:20]); err == nil {
		t.Fatal("wrong digest length accepted")
	}
	for _, h := range []crypto.Hash{crypto.SHA1, crypto.SHA224, crypto.SHA384, crypto.SHA512} {
		hh := h.New()
		hh.Write([]byte("x"))
		sum := hh.Sum(nil)
		di, err := rsaPKCS1DigestInfo(h, sum)
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := rsa.SignPKCS1v15(nil, k, crypto.Hash(0), di)
		if err := rsa.VerifyPKCS1v15(&k.PublicKey, h, sum, raw); err != nil {
			t.Fatalf("%v: %v", h, err)
		}
	}
}

func TestECDSARawToDER(t *testing.T) {
	k := testpki.ECKey()
	d := sha256.Sum256([]byte("y"))
	r, s, _ := ecdsa.Sign(rand.Reader, k, d[:])
	raw := make([]byte, 64)
	r.FillBytes(raw[:32])
	s.FillBytes(raw[32:])
	der, err := ecdsaRawToDER(raw)
	if err != nil {
		t.Fatal(err)
	}
	if !ecdsa.VerifyASN1(&k.PublicKey, d[:], der) {
		t.Fatal("converted signature does not verify")
	}
	if _, err := ecdsaRawToDER(raw[:63]); err == nil {
		t.Fatal("odd length accepted")
	}
}

func TestPKCS11ListAndSign(t *testing.T) {
	for _, tc := range []struct {
		name       string
		key        crypto.Signer
		alwaysAuth bool
	}{
		{"rsa", testpki.RSAKey(), false},
		{"rsa-always-auth", testpki.RSAKey(), true},
		{"ecdsa", testpki.ECKey(), false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ft, want := newFake(t, tc.key, tc.alwaysAuth, 0)
			pp := &recPin{pin: "1234"}
			var logs bytes.Buffer
			s := newPKCS11StoreWith(map[string]p11Module{"fake": ft}, pp, slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelDebug})))

			certs, err := s.List(context.Background())
			if err != nil || len(certs) != 1 || certs[0].Thumbprint != want.Thumbprint || certs[0].TokenLabel != "eToken 5110" || certs[0].Source != "pkcs11" {
				t.Fatalf("List = %+v, %v", certs, err)
			}
			if len(pp.reqs) != 0 {
				t.Fatal("List prompted for a PIN")
			}
			sg, _, err := s.Signer(context.Background(), strings.ToUpper(want.Thumbprint))
			if err != nil {
				t.Fatal(err)
			}
			if len(pp.reqs) != 0 {
				t.Fatal("Signer prompted for a PIN before Sign")
			}
			d := sha256.Sum256([]byte("nm-cert-proof\nj\nc"))
			sig, err := sg.Sign(rand.Reader, d[:], crypto.SHA256)
			if err != nil {
				t.Fatal(err)
			}
			switch pub := sg.Public().(type) {
			case *rsa.PublicKey:
				if err := rsa.VerifyPKCS1v15(pub, crypto.SHA256, d[:], sig); err != nil {
					t.Fatal(err)
				}
				if !bytes.HasPrefix(ft.lastInput, digestInfoPrefix[crypto.SHA256]) {
					t.Fatalf("token got %x, want DigestInfo", ft.lastInput)
				}
			case *ecdsa.PublicKey:
				if !ecdsa.VerifyASN1(pub, d[:], sig) {
					t.Fatal("ECDSA DER signature does not verify")
				}
				if !bytes.Equal(ft.lastInput, d[:]) {
					t.Fatal("CKM_ECDSA input must be the bare digest")
				}
			}
			if len(pp.reqs) != 1 || pp.reqs[0].TokenLabel != "eToken 5110" || pp.reqs[0].CertName != "POP ION" {
				t.Fatalf("PIN prompts %+v", pp.reqs)
			}
			wantLogins := []uint{pkcs11.CKU_USER}
			if tc.alwaysAuth {
				wantLogins = append(wantLogins, pkcs11.CKU_CONTEXT_SPECIFIC)
			}
			if len(ft.logins) != len(wantLogins) || ft.logins[0] != wantLogins[0] || (tc.alwaysAuth && ft.logins[1] != pkcs11.CKU_CONTEXT_SPECIFIC) {
				t.Fatalf("logins %v, want %v", ft.logins, wantLogins)
			}
			if strings.Contains(logs.String(), "1234") {
				t.Fatalf("PIN in logs: %s", logs.String())
			}
		})
	}
}

func TestPKCS11ProtectedPathNoPrompt(t *testing.T) {
	ft, want := newFake(t, testpki.ECKey(), false, pkcs11.CKF_PROTECTED_AUTHENTICATION_PATH)
	pp := &recPin{pin: "1234"}
	s := newPKCS11StoreWith(map[string]p11Module{"fake": ft}, pp, nil)
	sg, _, err := s.Signer(context.Background(), want.Thumbprint)
	if err != nil {
		t.Fatal(err)
	}
	d := sha256.Sum256([]byte("z"))
	if _, err := sg.Sign(rand.Reader, d[:], crypto.SHA256); err != nil {
		t.Fatal(err)
	}
	if len(pp.reqs) != 0 {
		t.Fatal("agent prompted although the token has a protected authentication path")
	}
	if ft.lastPins[0] != "" {
		t.Fatal("non-empty PIN passed on protected path")
	}
}

func TestPKCS11PinErrors(t *testing.T) {
	ft, want := newFake(t, testpki.RSAKey(), false, pkcs11.CKF_USER_PIN_FINAL_TRY)
	pp := &recPin{pin: "0000"}
	s := newPKCS11StoreWith(map[string]p11Module{"fake": ft}, pp, nil)
	sg, _, _ := s.Signer(context.Background(), want.Thumbprint)
	d := sha256.Sum256([]byte("z"))
	if _, err := sg.Sign(rand.Reader, d[:], crypto.SHA256); !errors.Is(err, ErrPinIncorrect) {
		t.Fatalf("want ErrPinIncorrect, got %v", err)
	}
	if !strings.Contains(pp.reqs[0].Warning, "ultima încercare") {
		t.Fatalf("final-try warning missing: %q", pp.reqs[0].Warning)
	}
	pp.err = ErrPinCancelled
	if _, err := sg.Sign(rand.Reader, d[:], crypto.SHA256); !errors.Is(err, ErrPinCancelled) {
		t.Fatalf("want ErrPinCancelled, got %v", err)
	}
	if _, _, err := s.Signer(context.Background(), strings.Repeat("00", 32)); !errors.Is(err, ErrNotFound) {
		t.Fatalf("want ErrNotFound, got %v", err)
	}
}

func TestPinStringZeroed(t *testing.T) {
	b := []byte("4321")
	s := pinString(b)
	Zero(b)
	if s != "\x00\x00\x00\x00" {
		t.Fatal("pinString must alias the zeroed buffer")
	}
}

func TestPKCS11LoginSession(t *testing.T) {
	ft, want := newFake(t, testpki.RSAKey(), false, 0)
	pp := &recPin{pin: "1234"}
	s := newPKCS11StoreWith(map[string]p11Module{"fake": ft}, pp, nil)
	now := time.Unix(1_760_000_000, 0)
	s.now = func() time.Time { return now }
	d := sha256.Sum256([]byte("z"))
	sign := func() error {
		sg, _, err := s.Signer(context.Background(), want.Thumbprint)
		if err != nil {
			return err
		}
		_, err = sg.Sign(rand.Reader, d[:], crypto.SHA256)
		return err
	}
	// Several handshakes in one working session: one PIN prompt.
	for i := 0; i < 3; i++ {
		if err := sign(); err != nil {
			t.Fatal(err)
		}
	}
	if len(pp.reqs) != 1 {
		t.Fatalf("PIN prompts = %d, want 1", len(pp.reqs))
	}
	// After 10 h the login is dropped.
	now = now.Add(MaxLogin)
	if err := sign(); err != nil {
		t.Fatal(err)
	}
	if len(pp.reqs) != 2 {
		t.Fatalf("after 10 h: prompts = %d, want 2", len(pp.reqs))
	}
	// Token removed: the operation fails and the login is gone.
	ft.removed = true
	d2 := sha256.Sum256([]byte("y"))
	sg, _, err := s.Signer(context.Background(), want.Thumbprint)
	if err == nil {
		_, err = sg.Sign(rand.Reader, d2[:], crypto.SHA256)
	}
	if err == nil {
		t.Fatal("signing with a removed token succeeded")
	}
	ft.removed = false
	if err := sign(); err != nil {
		t.Fatal(err)
	}
	if len(pp.reqs) != 3 {
		t.Fatalf("after re-insert: prompts = %d, want 3", len(pp.reqs))
	}
	// Quit / screen lock.
	s.DropLogins()
	if ft.loggedIn {
		t.Fatal("DropLogins left the token logged in")
	}
	if err := sign(); err != nil || len(pp.reqs) != 4 {
		t.Fatalf("after DropLogins: %v, prompts %d", err, len(pp.reqs))
	}
}

func TestPKCS11AlwaysAuthPromptsEachTime(t *testing.T) {
	ft, want := newFake(t, testpki.RSAKey(), true, 0)
	pp := &recPin{pin: "1234"}
	s := newPKCS11StoreWith(map[string]p11Module{"fake": ft}, pp, nil)
	d := sha256.Sum256([]byte("z"))
	for i := 0; i < 2; i++ {
		sg, _, _ := s.Signer(context.Background(), want.Thumbprint)
		if _, err := sg.Sign(rand.Reader, d[:], crypto.SHA256); err != nil {
			t.Fatal(err)
		}
	}
	// The PIN is never cached: a CKA_ALWAYS_AUTHENTICATE key asks every time.
	if len(pp.reqs) != 2 {
		t.Fatalf("prompts = %d, want 2", len(pp.reqs))
	}
}
