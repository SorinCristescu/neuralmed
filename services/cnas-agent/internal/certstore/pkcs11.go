//go:build cgo

package certstore

import (
	"bytes"
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/rsa"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"
	"sync"
	"time"
	"unsafe"

	"github.com/miekg/pkcs11"

	"github.com/neuralmed/cnas-agent/internal/protocol"
)

// p11Module is the subset of *pkcs11.Ctx the store uses. Tests substitute a
// fake token.
type p11Module interface {
	GetSlotList(tokenPresent bool) ([]uint, error)
	GetTokenInfo(slotID uint) (pkcs11.TokenInfo, error)
	OpenSession(slotID uint, flags uint) (pkcs11.SessionHandle, error)
	CloseSession(sh pkcs11.SessionHandle) error
	GetSessionInfo(sh pkcs11.SessionHandle) (pkcs11.SessionInfo, error)
	Login(sh pkcs11.SessionHandle, userType uint, pin string) error
	Logout(sh pkcs11.SessionHandle) error
	FindObjectsInit(sh pkcs11.SessionHandle, temp []*pkcs11.Attribute) error
	FindObjects(sh pkcs11.SessionHandle, max int) ([]pkcs11.ObjectHandle, bool, error)
	FindObjectsFinal(sh pkcs11.SessionHandle) error
	GetAttributeValue(sh pkcs11.SessionHandle, o pkcs11.ObjectHandle, a []*pkcs11.Attribute) ([]*pkcs11.Attribute, error)
	SignInit(sh pkcs11.SessionHandle, m []*pkcs11.Mechanism, o pkcs11.ObjectHandle) error
	Sign(sh pkcs11.SessionHandle, message []byte) ([]byte, error)
}

type p11mod struct {
	path string
	m    p11Module
	ctx  *pkcs11.Ctx // nil for fakes
	mu   sync.Mutex  // one operation per module at a time

	// logins holds one logged-in session per slot (§10.4: at most one PIN
	// prompt per working session). Guarded by mu.
	logins map[uint]*p11login
}

type p11login struct {
	sh pkcs11.SessionHandle
	at time.Time
}

// MaxLogin is how long a PKCS#11 login is reused (§10.4).
const MaxLogin = 10 * time.Hour

// dropLogin logs out and closes the slot's cached session. Caller holds mu.
func (m *p11mod) dropLogin(slot uint) {
	l := m.logins[slot]
	if l == nil {
		return
	}
	delete(m.logins, slot)
	_ = m.m.Logout(l.sh)
	_ = m.m.CloseSession(l.sh)
}

func (m *p11mod) dropAll() {
	for slot := range m.logins {
		m.dropLogin(slot)
	}
}

// gone reports errors that mean the token or our login went away.
func gone(err error) bool {
	for _, c := range []uint{
		pkcs11.CKR_DEVICE_REMOVED, pkcs11.CKR_TOKEN_NOT_PRESENT, pkcs11.CKR_DEVICE_ERROR,
		pkcs11.CKR_SESSION_HANDLE_INVALID, pkcs11.CKR_SESSION_CLOSED, pkcs11.CKR_USER_NOT_LOGGED_IN,
		pkcs11.CKR_TOKEN_NOT_RECOGNIZED,
	} {
		if isCKR(err, c) {
			return true
		}
	}
	return false
}

// PKCS11Store reads certificates from PKCS#11 tokens (SafeNet eToken etc.).
type PKCS11Store struct {
	mods []*p11mod
	pin  PinPrompter
	log  *slog.Logger
	now  func() time.Time // tests
}

func (s *PKCS11Store) clock() time.Time {
	if s.now != nil {
		return s.now()
	}
	return time.Now()
}

// DropLogins logs out of every token now (quit, screen lock).
func (s *PKCS11Store) DropLogins() {
	for _, m := range s.mods {
		m.mu.Lock()
		m.dropAll()
		m.mu.Unlock()
	}
}

// PKCS11Available reports whether this build can load PKCS#11 modules.
const PKCS11Available = true

// OpenPKCS11 loads every module path that exists. Modules that fail to load
// are logged and skipped. It returns ErrUnavailable if none loaded.
func OpenPKCS11(paths []string, pin PinPrompter, log *slog.Logger) (*PKCS11Store, error) {
	if log == nil {
		log = slog.New(slog.DiscardHandler)
	}
	s := &PKCS11Store{pin: pin, log: log}
	for _, p := range paths {
		if _, err := os.Stat(p); err != nil {
			continue
		}
		ctx := pkcs11.New(p)
		if ctx == nil {
			log.Warn("pkcs11: modulul nu a putut fi încărcat", "module", p)
			continue
		}
		if err := ctx.Initialize(); err != nil && !isCKR(err, pkcs11.CKR_CRYPTOKI_ALREADY_INITIALIZED) {
			log.Warn("pkcs11: inițializare eșuată", "module", p, "err", err)
			ctx.Destroy()
			continue
		}
		log.Info("pkcs11: modul încărcat", "module", p)
		s.mods = append(s.mods, &p11mod{path: p, m: ctx, ctx: ctx})
	}
	if len(s.mods) == 0 {
		return nil, ErrUnavailable
	}
	return s, nil
}

// newPKCS11StoreWith wraps already-open modules (tests).
func newPKCS11StoreWith(mods map[string]p11Module, pin PinPrompter, log *slog.Logger) *PKCS11Store {
	if log == nil {
		log = slog.New(slog.DiscardHandler)
	}
	s := &PKCS11Store{pin: pin, log: log}
	for p, m := range mods {
		s.mods = append(s.mods, &p11mod{path: p, m: m})
	}
	return s
}

func (s *PKCS11Store) Name() string { return "pkcs11" }

// Close logs out and finalizes all loaded modules.
func (s *PKCS11Store) Close() error {
	s.DropLogins()
	for _, m := range s.mods {
		if m.ctx != nil {
			m.mu.Lock()
			_ = m.ctx.Finalize()
			m.ctx.Destroy()
			m.mu.Unlock()
		}
	}
	s.mods = nil
	return nil
}

type p11entry struct {
	mod  *p11mod
	slot uint
	id   []byte
	cert Cert
}

func (s *PKCS11Store) entries() ([]p11entry, error) {
	var out []p11entry
	var errs []error
	for _, m := range s.mods {
		es, err := m.list()
		if err != nil {
			errs = append(errs, fmt.Errorf("%s: %w", m.path, err))
		}
		out = append(out, es...)
	}
	if len(out) == 0 && len(errs) > 0 {
		return nil, errors.Join(errs...)
	}
	return out, nil
}

// List returns end-entity certificates that sit next to a private key. Before
// login most tokens hide private keys, so on a login-required token a
// certificate with a non-empty CKA_ID counts as usable.
func (s *PKCS11Store) List(ctx context.Context) ([]Cert, error) {
	es, err := s.entries()
	if err != nil {
		return nil, err
	}
	out := make([]Cert, 0, len(es))
	for _, e := range es {
		out = append(out, e.cert)
	}
	return out, nil
}

// Signer finds the certificate and returns a signer that logs in on Sign.
func (s *PKCS11Store) Signer(ctx context.Context, thumbprint string) (crypto.Signer, Cert, error) {
	es, err := s.entries()
	if err != nil {
		return nil, Cert{}, err
	}
	for _, e := range es {
		if e.cert.Thumbprint == strings.ToLower(thumbprint) {
			switch e.cert.X509.PublicKey.(type) {
			case *rsa.PublicKey, *ecdsa.PublicKey:
			default:
				return nil, Cert{}, fmt.Errorf("pkcs11: unsupported key type %T", e.cert.X509.PublicKey)
			}
			return &p11Signer{store: s, e: e, ctx: ctx}, e.cert, nil
		}
	}
	return nil, Cert{}, ErrNotFound
}

func (m *p11mod) list() ([]p11entry, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	slots, err := m.m.GetSlotList(true)
	if err != nil {
		return nil, err
	}
	present := map[uint]bool{}
	for _, sl := range slots {
		present[sl] = true
	}
	for sl := range m.logins {
		if !present[sl] {
			m.dropLogin(sl) // token removed
		}
	}
	var out []p11entry
	for _, slot := range slots {
		ti, err := m.m.GetTokenInfo(slot)
		if err != nil {
			continue
		}
		es, err := m.listSlot(slot, ti)
		if err != nil {
			continue
		}
		out = append(out, es...)
	}
	return out, nil
}

func (m *p11mod) listSlot(slot uint, ti pkcs11.TokenInfo) ([]p11entry, error) {
	sh, err := m.m.OpenSession(slot, pkcs11.CKF_SERIAL_SESSION)
	if err != nil {
		return nil, err
	}
	defer m.m.CloseSession(sh)

	certs, err := m.find(sh, []*pkcs11.Attribute{
		pkcs11.NewAttribute(pkcs11.CKA_CLASS, pkcs11.CKO_CERTIFICATE),
		pkcs11.NewAttribute(pkcs11.CKA_CERTIFICATE_TYPE, pkcs11.CKC_X_509),
	})
	if err != nil {
		return nil, err
	}
	loginRequired := ti.Flags&pkcs11.CKF_LOGIN_REQUIRED != 0
	var out []p11entry
	for _, oh := range certs {
		attrs, err := m.m.GetAttributeValue(sh, oh, []*pkcs11.Attribute{
			pkcs11.NewAttribute(pkcs11.CKA_VALUE, nil),
			pkcs11.NewAttribute(pkcs11.CKA_ID, nil),
		})
		if err != nil || len(attrs) != 2 {
			continue
		}
		der, id := attrs[0].Value, attrs[1].Value
		c, err := NewCert(bytes.Clone(der), protocol.SourcePKCS11, ti.Label)
		if err != nil || !isEndEntity(c.X509) || len(id) == 0 {
			continue
		}
		keys, _ := m.find(sh, []*pkcs11.Attribute{
			pkcs11.NewAttribute(pkcs11.CKA_CLASS, pkcs11.CKO_PRIVATE_KEY),
			pkcs11.NewAttribute(pkcs11.CKA_ID, id),
		})
		if len(keys) == 0 && !loginRequired {
			continue
		}
		out = append(out, p11entry{mod: m, slot: slot, id: bytes.Clone(id), cert: c})
	}
	return out, nil
}

func (m *p11mod) find(sh pkcs11.SessionHandle, tmpl []*pkcs11.Attribute) ([]pkcs11.ObjectHandle, error) {
	if err := m.m.FindObjectsInit(sh, tmpl); err != nil {
		return nil, err
	}
	defer m.m.FindObjectsFinal(sh)
	var out []pkcs11.ObjectHandle
	for {
		hs, _, err := m.m.FindObjects(sh, 32)
		if err != nil {
			return nil, err
		}
		if len(hs) == 0 {
			return out, nil
		}
		out = append(out, hs...)
	}
}

// p11Signer signs with the token's private key. The PIN is asked for inside
// Sign, used, and zeroed before Sign returns.
type p11Signer struct {
	store *PKCS11Store
	e     p11entry
	ctx   context.Context
}

func (p *p11Signer) Public() crypto.PublicKey { return p.e.cert.X509.PublicKey }

// Sign implements crypto.Signer. RSA: PKCS#1 v1.5 via CKM_RSA_PKCS over
// DigestInfo(hash, digest). ECDSA: CKM_ECDSA over the digest, converted to
// ASN.1 DER. RSA-PSS is not supported yet.
func (p *p11Signer) Sign(_ io.Reader, digest []byte, opts crypto.SignerOpts) ([]byte, error) {
	var mech uint
	var input []byte
	switch p.Public().(type) {
	case *rsa.PublicKey:
		if _, pss := opts.(*rsa.PSSOptions); pss {
			return nil, errors.New("pkcs11: RSA-PSS not supported")
		}
		di, err := rsaPKCS1DigestInfo(opts.HashFunc(), digest)
		if err != nil {
			return nil, err
		}
		mech, input = pkcs11.CKM_RSA_PKCS, di
	case *ecdsa.PublicKey:
		mech, input = pkcs11.CKM_ECDSA, digest
	default:
		return nil, errors.New("pkcs11: unsupported key type")
	}

	m := p.e.mod
	m.mu.Lock()
	defer m.mu.Unlock()

	sig, err := p.signLocked(m, mech, input)
	if gone(err) {
		m.dropLogin(p.e.slot)
	}
	if err != nil {
		return nil, err
	}
	if mech == pkcs11.CKM_ECDSA {
		return ecdsaRawToDER(sig)
	}
	return sig, nil
}

func (p *p11Signer) promptPIN(ti pkcs11.TokenInfo) ([]byte, error) {
	if p.store.pin == nil {
		return nil, errors.New("pkcs11: no PIN prompter")
	}
	ctx := p.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return p.store.pin.PromptPIN(ctx, PinRequest{
		TokenLabel: strings.TrimSpace(ti.Label),
		CertName:   p.e.cert.X509.Subject.CommonName,
		Warning:    pinWarning(ti.Flags),
	})
}

// session returns the slot's logged-in session, logging in (one PIN prompt)
// when there is none, it is older than MaxLogin, or it is no longer valid.
// pin is non-nil only when this call prompted; the caller zeroes it.
func (p *p11Signer) session(m *p11mod, ti pkcs11.TokenInfo) (sh pkcs11.SessionHandle, pin []byte, err error) {
	slot := p.e.slot
	if l := m.logins[slot]; l != nil {
		if p.store.clock().Sub(l.at) < MaxLogin {
			if info, err := m.m.GetSessionInfo(l.sh); err == nil &&
				(info.State == pkcs11.CKS_RO_USER_FUNCTIONS || info.State == pkcs11.CKS_RW_USER_FUNCTIONS) {
				return l.sh, nil, nil
			}
		}
		m.dropLogin(slot)
	}
	sh, err = m.m.OpenSession(slot, pkcs11.CKF_SERIAL_SESSION)
	if err != nil {
		return 0, nil, err
	}
	if ti.Flags&pkcs11.CKF_PROTECTED_AUTHENTICATION_PATH == 0 {
		if pin, err = p.promptPIN(ti); err != nil {
			m.m.CloseSession(sh)
			return 0, nil, err
		}
	}
	// With a protected authentication path the driver shows its own prompt;
	// miekg/pkcs11 passes an empty (non-NULL) PIN, which drivers accept.
	if err := m.m.Login(sh, pkcs11.CKU_USER, pinString(pin)); err != nil && !isCKR(err, pkcs11.CKR_USER_ALREADY_LOGGED_IN) {
		Zero(pin)
		m.m.CloseSession(sh)
		return 0, nil, mapPinErr(err)
	}
	if m.logins == nil {
		m.logins = map[uint]*p11login{}
	}
	m.logins[slot] = &p11login{sh: sh, at: p.store.clock()}
	return sh, pin, nil
}

func (p *p11Signer) signLocked(m *p11mod, mech uint, input []byte) ([]byte, error) {
	ti, err := m.m.GetTokenInfo(p.e.slot)
	if err != nil {
		return nil, err
	}
	sh, pin, err := p.session(m, ti)
	defer func() { Zero(pin) }()
	if err != nil {
		return nil, err
	}

	keys, err := m.find(sh, []*pkcs11.Attribute{
		pkcs11.NewAttribute(pkcs11.CKA_CLASS, pkcs11.CKO_PRIVATE_KEY),
		pkcs11.NewAttribute(pkcs11.CKA_ID, p.e.id),
	})
	if err != nil {
		return nil, err
	}
	if len(keys) == 0 {
		return nil, ErrNotFound
	}
	key := keys[0]
	alwaysAuth := false
	if a, err := m.m.GetAttributeValue(sh, key, []*pkcs11.Attribute{pkcs11.NewAttribute(pkcs11.CKA_ALWAYS_AUTHENTICATE, nil)}); err == nil && len(a) == 1 && len(a[0].Value) > 0 {
		alwaysAuth = a[0].Value[0] != 0
	}

	if err := m.m.SignInit(sh, []*pkcs11.Mechanism{pkcs11.NewMechanism(mech, nil)}, key); err != nil {
		return nil, err
	}
	// Qualified-signature keys usually carry CKA_ALWAYS_AUTHENTICATE: log in
	// again for this one operation. The PIN is never cached, so a reused
	// session prompts again here.
	if alwaysAuth {
		if pin == nil && ti.Flags&pkcs11.CKF_PROTECTED_AUTHENTICATION_PATH == 0 {
			if pin, err = p.promptPIN(ti); err != nil {
				return nil, err
			}
		}
		if err := m.m.Login(sh, pkcs11.CKU_CONTEXT_SPECIFIC, pinString(pin)); err != nil {
			return nil, mapPinErr(err)
		}
	}
	sig, err := m.m.Sign(sh, input)
	if err != nil {
		return nil, mapPinErr(err)
	}
	return sig, nil
}

// pinString views pin as a string without copying, so zeroing pin also
// clears what we passed in. miekg/pkcs11 copies it into C memory (C.CString)
// and frees that copy without zeroing it; we cannot reach it.
func pinString(pin []byte) string {
	if len(pin) == 0 {
		return ""
	}
	return unsafe.String(unsafe.SliceData(pin), len(pin))
}

func pinWarning(flags uint) string {
	switch {
	case flags&pkcs11.CKF_USER_PIN_FINAL_TRY != 0:
		return "Atenție: aceasta este ultima încercare înainte de blocarea PIN-ului."
	case flags&pkcs11.CKF_USER_PIN_COUNT_LOW != 0:
		return "Atenție: a fost introdus anterior un PIN greșit."
	}
	return ""
}

func isCKR(err error, code uint) bool {
	var e pkcs11.Error
	return errors.As(err, &e) && uint(e) == code
}

func mapPinErr(err error) error {
	switch {
	case isCKR(err, pkcs11.CKR_PIN_INCORRECT), isCKR(err, pkcs11.CKR_PIN_INVALID), isCKR(err, pkcs11.CKR_PIN_LEN_RANGE):
		return ErrPinIncorrect
	case isCKR(err, pkcs11.CKR_PIN_LOCKED):
		return ErrPinLocked
	case isCKR(err, pkcs11.CKR_FUNCTION_CANCELED):
		return ErrPinCancelled
	}
	return err
}
