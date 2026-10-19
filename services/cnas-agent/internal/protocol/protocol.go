// Package protocol holds the wire types and signed strings of the NeuralMed
// agent protocol v1 (docs/cnas-agent-protocol.md). Everything that is signed
// is built here so the exact bytes live in one place.
package protocol

import (
	"encoding/json"
	"strconv"
)

// Error codes a job result may carry (§4).
const (
	CodeUserDeclined = "user_declined"
	CodePinCancelled = "pin_cancelled"
	CodeCertNotFound = "cert_not_found"
	CodeUnsupported  = "unsupported"
	CodeInternal     = "internal"
	CodePinIncorrect = "pin_incorrect"
	CodePinLocked    = "pin_locked"
	CodeInvalidReq   = "invalid_request"
	CodeTimeout      = "timeout"
	CodeBusy         = "busy"
	CodeLicence      = "licence_missing"
)

// Hub close codes (§4).
const (
	CloseTokenExpired = 4401
	CloseRevoked      = 4403
	CloseReplaced     = 4409
)

// Job kinds (§5).
const (
	KindInventory = "inventory"
	KindProve     = "prove"
	KindCNASCall  = "cnas_call"
)

// Certificate sources (§3).
const (
	SourcePKCS11   = "pkcs11"
	SourceCNG      = "cng"
	SourceKeychain = "keychain"
	SourceFile     = "file"
)

// Job is the job object inside a hub "job" message.
type Job struct {
	ID      string          `json:"id"`
	Kind    string          `json:"kind"`
	Payload json.RawMessage `json:"payload"`
}

// JobError is the structured error of a failed job.
type JobError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func (e *JobError) Error() string { return e.Code + ": " + e.Message }

// Result is what a job handler produces. Exactly one of Result / Error is set.
type Result struct {
	OK     bool
	Result any
	Error  *JobError
}

// Success builds an ok result.
func Success(v any) Result { return Result{OK: true, Result: v} }

// Failure builds a failed result.
func Failure(code, message string) Result {
	return Result{Error: &JobError{Code: code, Message: message}}
}

// Agent → hub messages.

type HelloMsg struct {
	Type         string `json:"type"` // "hello"
	AgentVersion string `json:"agentVersion"`
	LicenceSet   bool   `json:"licenceSet"`
}

type RenewMsg struct {
	Type  string `json:"type"` // "renew"
	Token string `json:"token"`
}

type ResultMsg struct {
	Type   string    `json:"type"` // "result"
	JobID  string    `json:"jobId"`
	OK     bool      `json:"ok"`
	Result any       `json:"result,omitempty"`
	Error  *JobError `json:"error,omitempty"`
}

// NewResultMsg wraps a handler result for the wire.
func NewResultMsg(jobID string, r Result) ResultMsg {
	m := ResultMsg{Type: "result", JobID: jobID, OK: r.OK}
	if r.OK {
		m.Result = r.Result
		if m.Result == nil {
			m.Result = struct{}{}
		}
	} else {
		m.Error = r.Error
		if m.Error == nil {
			m.Error = &JobError{Code: CodeInternal, Message: "unknown error"}
		}
	}
	return m
}

// HubMsg is any hub → agent message. Only "job" is defined in v1.
type HubMsg struct {
	Type string `json:"type"`
	Job  *Job   `json:"job,omitempty"`
}

// SessionMessage is the exact byte string the agent signs for POST /session:
// 'nm-agent-session\n' + deviceId + '\n' + ts + '\n' + nonce (§2).
// ts is the decimal unix-ms timestamp, nonce the base64 string as sent.
func SessionMessage(deviceID string, tsMillis int64, nonceB64 string) []byte {
	return []byte("nm-agent-session\n" + deviceID + "\n" + strconv.FormatInt(tsMillis, 10) + "\n" + nonceB64)
}

// ProofMessage is the exact byte string signed by the prove job:
// 'nm-cert-proof\n' + jobId + '\n' + challenge (§5). challenge is the base64
// string as received in the payload.
func ProofMessage(jobID, challengeB64 string) []byte {
	return []byte("nm-cert-proof\n" + jobID + "\n" + challengeB64)
}
