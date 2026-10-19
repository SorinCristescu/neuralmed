# CNAS PIAS integration spec (SIUI + SIPE)

Status: research output, 2026-10-19. Nothing here was tested against CNAS.
Every statement carries a citation. Anything not in a primary source is marked
**UNKNOWN**, and the open questions in §9 say how to settle it.

## 0. Sources and citation keys

The spec version is **v3.7.32 of 07.04.2026**. The CNAS portal lists every
"Aplicatii" document and annexes 001 to 017 at that version [PORTAL]. The
GitHub repo `portal-pias/specificatii` is one release behind: HEAD
`4d8ea47d25054951e86197019f2fb4bd9f0c5733` (committed 2026-04-02) carries
**v3.7.31 of 01.04.2026** (`Aplicatii:p1`, `Anexa001:p1`). v3.7.32 is an
"ERATA" (`Aplicatii:p3`). For the files used here, these are the only
differences between the portal v3.7.32 ZIPs/PDFs and GitHub v3.7.31:

- `xsd/validare/CommonReportingTypes.xsd:101`: the documentation of the `PNCC`
  enum value of `patientType` changed from "Persoana neasigurata cu suspiciune
  de afectiune oncologica" to "Pacient asigurat cu afectiune oncologica". The
  value itself did not change. `Anexa001:p18` changed to match.
- `wsdl/SiuiWS.wsdl` differs only in line endings.
- One line was added to the revision history of each PDF. Page numbers are
  unchanged, so every page cited below is valid for both versions.

| Key | File |
|---|---|
| `Aplicatii` | `Specificatie Interfatare PIAS - Aplicatii_de_Raportare_pentru_Furnizori.pdf` (105 pp) |
| `Anexa001` | `Specificatie Interfatare PIAS - Anexa 001 - Descriere_Servicii_WEB.pdf` (25 pp) |
| `Anexa006` | `… - Anexa 006 - Descriere_Structura_MediciFamilie.pdf` (114 pp) |
| `Anexa007` | `… - Anexa 007 - Descriere_Structura_Clinice.pdf` (89 pp) |
| `Anexa017` | `… - Anexa 017 - Descriere_Structura_PrescriptieElectronica.pdf` (36 pp; on the portal it is titled "Medicii cu convenţii de prescriere") |
| `Anexa101` | `… - Anexa 101 - Metode_Obtinere_CID.pdf` (v1.0.1, 25.03.2016, 11 pp) |
| `wsdl/…`, `xsd/…` | The schema files copied verbatim to `src/lib/cnas/schemas/v3.7.32/` (see its README). Line numbers refer to those files. |
| `PORTAL` | https://portal.cnas.ro/cnas/pias/specificatii (fetched 2026-10-19; page dated "7 Aprilie 2026") |
| `TestConn` | `Cnas.Siui.TestConnectivity-src.zip`, CNAS's sample C# client, linked from PORTAL (sha256 `6bce8934…d0d1d9`). Read only, never run. |

Page numbers are the PDF page index, which equals the "Pagina N" footer.

Note: the GitHub README's link for "Anexa 017" points to the Anexa 016
(Dializa) PDF. The repo's `pdf/` folder does contain the right Anexa 017 file.

---

## 1. Transport

### 1.1 Endpoints

| Service | Production | Test | Binding |
|---|---|---|---|
| SiuiWS (catalogues, personalisation, `sendReport`, prescription series) | `https://www.siui.ro/svapntws/services/SiuiWS` (`wsdl/SiuiWS.wsdl:772`, `Aplicatii:p47`) | `https://testsiui.siui.ro/svapntws/services/SiuiWS` (host per PORTAL; path assumed identical, **UNKNOWN**) | SOAP 1.1 **document/literal** (`wsdl/SiuiWS.wsdl:543`) |
| SiuiInsuredWS (insured status) | `https://www.siui.ro/svapntws/services/SiuiInsuredWS` (`wsdl/SiuiInsuredWS.wsdl:77`) | `https://testsiui.siui.ro/...` (same caveat) | SOAP 1.1 **rpc/encoded** (`wsdl/SiuiInsuredWS.wsdl:46,50`) |
| SiuiValidateWS (referrals, online validation) | `https://www.siui.ro/svapntws/services/SiuiValidateWS` (`wsdl/SiuiValidateWS.wsdl:222`) | `https://testsiui.siui.ro/...` | SOAP 1.1 **rpc/encoded** (`wsdl/SiuiValidateWS.wsdl:128,132`) |
| EPrescriptionWS (SIPE) | `https://sipe.siui.ro/svapntws/services/EPrescriptionWS` (`wsdl/EPrescriptionWS.wsdl:378`) | `https://testsipe.siui.ro/svapntws/services/EPrescriptionWS` (host per PORTAL; path assumed) | SOAP 1.1 **rpc/encoded** (`wsdl/EPrescriptionWS.wsdl:218,222`) |
| OCSP/session-token service | `https://www.siui.ro/OCSP/validator` (`Aplicatii:p47`, `Anexa001:p4`) | **UNKNOWN** (probably `https://testsiui.siui.ro/OCSP/validator`) | plain HTTPS GET |

The only test URL in the published files is
`https://testsiui.siui.ro/svapntws/services/SiuiEInvoiceWS`
(`SiuiEInvoiceWS.wsdl:229` in the GitHub repo, a service we do not use). That
supports the assumption that test paths mirror production.

Prescription series (`generatePrescriptionSeries`, `getPrescriptionSeriesInfo`)
are SIUI operations. They must be called at the **SIUI URL, not SIPE**
(`Anexa017:p29`; `wsdl/SiuiWS.wsdl:194,214`).

### 1.2 Port rules (PORTAL)

- Port **443** (default): certSIGN, DigiSign, Trans Sped, STS.
- Port **444**: AlfaSign and CertDigital. The URLs become
  `https://www.siui.ro:444/...` and `https://sipe.siui.ro:444/...`. PORTAL gives
  the same 443/444 split for the test hosts.
- Choose the port from the **issuer of the physician's certificate**.

### 1.3 SOAP details

- **SOAP 1.1.** Every WSDL uses the `http://schemas.xmlsoap.org/wsdl/soap/`
  binding namespace.
- **SOAPAction is `""` for every operation** (for example
  `wsdl/SiuiInsuredWS.wsdl:48`, `wsdl/EPrescriptionWS.wsdl:220`,
  `wsdl/SiuiWS.wsdl` binding). Send the header `SOAPAction: ""`.
- **RPC/encoded services** (Insured, Validate, EPrescription). The body wrapper
  element is the operation name in the binding namespace:
  - `http://webservices.utils.svapnt.siveco.ro` for Insured (`wsdl/SiuiInsuredWS.wsdl:50`)
  - `http://siuiValidate.webservices.utils.svapnt.siveco.ro` for Validate (`wsdl/SiuiValidateWS.wsdl:132`)
  - `http://processPrescription.webservices.utils.svapnt.siveco.ro` for EPrescription (`wsdl/EPrescriptionWS.wsdl:222`)

  Parts are unqualified child elements, in `parameterOrder`. They are encoded
  with `encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"`.
- **SiuiWS is document/literal.** The body is the `impl:<operation>` element in
  `http://webservices.utils.svapnt.siveco.ro`, with `elementFormDefault="qualified"`
  (`wsdl/SiuiWS.wsdl:11`), so child elements are namespace-qualified too.
- **XML payloads travel as strings.** Most operations take or return an XML
  document as a `string` part (`reportXml`, `getInsuredReturn`, …). It must be
  XML-escaped inside the SOAP body; this is standard SOAP string encoding.
- **Server stack:** Apache Axis 1.3 on Tomcat 5.5 and JBoss 4.0.5
  (`Aplicatii:p45`).
- **Request content type** in the CNAS sample: `text/xml`
  (`TestConn:Cnas.Siui.TestConnectivity/Services/Abstracts/AbstractOnlineRemoteService.cs:96`).

Example envelope for `getInsured`. This is *derived* from the WSDL binding using
SOAP 1.1 §7 RPC/encoded rules; CNAS publishes no envelope example:

```xml
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
    xmlns:xsd="http://www.w3.org/2001/XMLSchema"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xmlns:soapenc="http://schemas.xmlsoap.org/soap/encoding/">
  <soapenv:Body>
    <ns1:getInsured xmlns:ns1="http://webservices.utils.svapnt.siveco.ro"
        soapenv:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
      <pid xsi:type="soapenc:string">1234567890123</pid>
      <requestDate xsi:type="xsd:dateTime">2026-10-19T00:00:00.000Z</requestDate>
    </ns1:getInsured>
  </soapenv:Body>
</soapenv:Envelope>
```

### 1.4 TLS and mTLS

- HTTPS is mandatory, with TLS; SSL has been refused since 2015
  (`Aplicatii:p44`). The **minimum or maximum TLS version is UNKNOWN**. The
  sample code enables `Ssl3 | Tls`, which is TLS 1.0 on .NET 4.0
  (`Aplicatii:p48`; `TestConn:…/Utils/RequestHelper.cs:32`).
- **Client certificate (mTLS) is required.** It must be a qualified X.509
  certificate from a CA recognised by SIUI, and it must be registered in SIUI
  against the provider by the county CAS (`Aplicatii:p13`). The SSL accelerator
  checks the certificate when the session opens and forwards it to an
  authorisation server that runs an OCSP check (`Aplicatii:p13-14`). The
  certificate is attached on every request, including the OCSP/token call
  (`Aplicatii:p48-49`; `TestConn:…/Abstracts/AbstractRemoteService.cs:96-100`).
- The physician's key pair must be RSA (`Aplicatii:p78`).
- HTTP errors (`Aplicatii:p14`):
  - **401**: certificate expired or revoked, or user not authorised.
  - **403**: certificate valid, but no right to this service or method; for
    example, a physician calling pharmacy methods.
- **HTTP/1.0 is required** "to work with Axis with basic authentication"
  (`Aplicatii:p45`, `p48`; `TestConn:…/RequestHelper.cs:38`). The sample also
  sets:
  - `KeepAlive=false`, `AllowAutoRedirect=false`, `Expect100Continue=false`
    (the last avoids "505 HTTP version not supported");
  - a cookie container shared across calls (`RequestHelper.cs:34-47`).
- **Server certificate:** the CNAS sample *disables* server-certificate
  validation (`Aplicatii:p49`; `RequestHelper.cs:33`). The server CA chain is
  **UNKNOWN**. Do not copy the bypass; see §9.

---

## 2. Authentication

Every call uses **three layers at once**:

1. **mTLS** with the registered qualified certificate (§1.4).
2. **HTTP Basic auth**, not WS-Security and not a body field (`Aplicatii:p45-49`).
   - **Username:** the provider's unique code (the CUI, or the CNP for
     individual practices) + `_` + the SIUI code of the contracting CAS.
     Example: `123456789_CODCAS` (`Aplicatii:p46`). This confirms `CUI_CODCAS`.
   - **Password:** the **licence series / activation key** printed on the
     "convenţie de utilizare" that the county CAS issues after the contract is
     signed. Example: `AB012-C345-D678-E910`; it contains a checksum
     (`Aplicatii:p46`, `p17`). This confirms "password = licence key".
   - The sample registers both `Basic` and `Digest` for the URL
     (`TestConn:…/AbstractOnlineRemoteService.cs:103-110`). With a
     `CredentialCache`, .NET sends `Authorization` only after a 401 challenge.
     **UNKNOWN** whether pre-emptive Basic is accepted; it very likely is.
3. **Session token header `OSCP_RESPONSE`.** The spelling is `OSCP`, not `OCSP`.
   - **Obtaining it:** `GET https://www.siui.ro/OCSP/validator?username=<CUI_CODCAS>`
     with the client certificate and Basic credentials. The token comes back in
     the **response header** `OSCP_RESPONSE` (`Aplicatii:p47-48`;
     `TestConn:…/Services/CheckOcspRemoteService.cs:53,71-75`).
   - **Using it:** every web-service call carries `OSCP_RESPONSE: <token>` as a
     request header (`Aplicatii:p49`; `AbstractOnlineRemoteService.cs:94`).
   - **Lifetime:** limited, and the duration is **UNKNOWN**. When it expires,
     fetch a new one (`Aplicatii:p48`). The sample caches the token and, on any
     `WebException`, clears it and retries once
     (`AbstractOnlineRemoteService.cs:69-81`).
   - The sample uses the **www.siui.ro** OCSP URL for **SIPE** calls too
     (`TestConn:…/Forms/MainForm.cs:135`; `app.config:13-14`). PIAS says SIPE
     uses the same certificates and credentials as SIUI (`Aplicatii:p47`).
   - A legacy variant exists only for certificates issued by
     `C=RO, ST=ROMANIA, L=BUCURESTI, O=MINISTERUL SANATATII, CN=MSANATATII CA`.
     It uses `?urlParams=true&username=…&serialNumber=<decimal>&authorityName=…&clientCertNotAfter=yyyy-MM-dd`
     (`CheckOcspRemoteService.cs:55-63`; `TestConn:Cnas.Siui.WebServices/app.config:18-24`).
     This does not apply to commercial qualified certificates.

`Aplicatii:p14` gives an older account: a "session-id-hash" appended to the end
of the URL. That conflicts with the header mechanism on p47-49 and in the sample
code. **Use the header** and treat the URL form as obsolete (§9).

Separate from authentication, the `AppKey` attribute (string ≤ 20) on the root
of request XMLs identifies the third-party software. The recommended form is
company plus product name, with no version (`Aplicatii:p18`;
`xsd/prescriere/CommonReportingTypesPE.xsd:200`).

**Consequence for NeuralMed:** the licence key and the `CUI_CODCAS` username
belong to the *practice* (one per contract), while the certificate belongs to
the physician or operator. The certificate must also be registered in SIUI for
that CUI. On the test environment a certificate can be registered on only one
CUI (PORTAL).

---

## 3. Insured status: `SiuiInsuredWS.getInsured`

### 3.1 Operations

| Operation | Parts (in order) | Return |
|---|---|---|
| `getInsured` | `pid`: `soapenc:string` (CNP); `requestDate`: `xsd:dateTime` (`wsdl/SiuiInsuredWS.wsdl:27-30,32`) | `getInsuredReturn`: `soapenc:string`, an XML document (`:24-26`) |
| `getInsuredByCID` | `cid`: `soapenc:string`; `requestDate`: `xsd:dateTime` (`:20-23,36`) | `getInsuredByCIDReturn`: string, same XML (`:17-19`; `Aplicatii:p64`) |
| `getPersonInfo` | `pid`: string; `fromDate`: `xsd:dateTime` (`:10-13,40`) | string. **Semantics and response schema UNKNOWN**: listed in `Anexa001:p7`, described nowhere. |

- `requestDate` is the date to check: today, or the date of the service
  (`Aplicatii:p64`).
- `getInsured` can be called by any provider category; there is no category
  parameter (`Aplicatii:p65`).
- Validate the CNP checksum locally before calling (`Aplicatii:p65`).
- `getInsured` is also **the online way to get the CID** (20-digit insured
  number) for a CNP (`Anexa101:p9-10`). The CID is needed later as
  `personCID` on prescriptions (§5.3).

### 3.2 Response XML (`xsd/validare/GetInsuredResponse.xsd`, `Anexa001:p19-20`)

Namespace `http://www.cnas.ro/siui/2.0`, `elementFormDefault="qualified"`
(`GetInsuredResponse.xsd:3-5`).

```
insuredResponse                         [1..1]              (:8)
└── insured                             [1..1]              (:11)
    @pid    pidType   optional  [0-9]{13}, length 13         (:77, :126-135)
    @cid    cidType   optional  [0-9]{20}, length 20         (:82, :136-145)
    @state  xs:short  REQUIRED  enum:                        (:87-119)
              -1 Eroare (error) · 0 Inexistent (unknown person)
               1 Asigurat (insured) · 2 Neasigurat (not insured)
               3 Decedat (deceased)
    ├── categories                      [0..1]              (:14)
    │   └── category                    [0..n]              (:20)
    │       @code       string REQUIRED  insured-category code from the
    │                                    PersonCategories nomenclature (:25)
    │       @validFrom  xs:date optional (:30)
    │       @validTo    xs:date optional (:35)
    └── states                          [0..1]  "insurance states used on prescriptions" (:45-47)
        └── state                       [0..n]              (:51)
            @code       string REQUIRED  code from the PersonStates nomenclature (:56)
            @validFrom  xs:date optional · @validTo xs:date optional (:61,:66)
```

**Meaning of the key fields**

- **Insured or not:** `insured/@state`. Only `1` means insured.
- **Category:** `category/@code`. When several are returned, the client should
  pre-fill the most favourable one for the patient (`Aplicatii:p65`).
- **State:** `state/@code` is the value used on prescriptions. Our assumption is
  that it feeds `pacientType`/copayment logic; the exact mapping is
  **UNKNOWN** (§9).
- **CAS of record:** **not present in the response.** The XSD has no
  county-house field. The only CAS fields we found are on referrals
  (`patientInsuranceHouse`) and on the provider's own contract.
- **Errors:** "-1 plus an error description" (`Aplicatii:p64`; `Anexa101:p9`),
  but the XSD has no element for the description. **UNKNOWN** where that text
  appears: probably a SOAP Fault or a non-conforming body (§9). Transport
  failures surface as exceptions, that is SOAP Faults (`Aplicatii:p65`). This
  WSDL declares no typed fault (`wsdl/SiuiInsuredWS.wsdl`, no `wsdl:fault`), so
  expect a generic Axis fault (`faultcode`/`faultstring`).

---

## 4. Referral validation

PIAS has **two distinct referral flows**. P2's "validate an incoming referral"
is the **receiver** side, `getClinicReferral`.

### 4.1 Receiver side (specialist or lab receives a referral): `SiuiValidateWS.getClinicReferral` / `getLabReferral`

Referrals validated by SIUI can be queried by the providers who perform the
service. A referral is identified by **series + number + patient CNP +
issuing physician's parafă**; this combination is mandatory, to prevent abusive
lookups (`Aplicatii:p21-23`).

| Operation | Parts (in order, all `soapenc:string`) | Return |
|---|---|---|
| `getClinicReferral` (clinical specialties) | `serial`, `number`, `pid`, `stencil` (`wsdl/SiuiValidateWS.wsdl:15-20,90`) | `getClinicReferralReturn`: string, an XML document (`:40-42`) |
| `getLabReferral` (lab investigations) | same four (`:34-39,94`) | `getLabReferralReturn`: string (`:52-54`) |

Part meanings (`Aplicatii:p74-75`):

- `serial`: referral series.
- `number`: referral number.
- `pid`: beneficiary CNP.
- `stencil`: parafă of the issuing physician.

**Response XML: `xsd/validare/GetReferralResponse.xsd`** (`Anexa001:p22-23`).
Namespace `http://www.cnas.ro/siui/2.0`. It includes `CommonReportingTypes.xsd` (`:8`).

```
response   extends getResponseBase                                  (:9-15)
  @responseDate  xs:dateTime REQUIRED  (CommonReportingTypes.xsd:789-805)
  ├── errors  errorsCollection [0..1]  → error [0..n]               (CRT:622-633)
  │     error = text content (may carry SIUI operator comments)
  │       @code       string REQUIRED (SIUI error nomenclature)     (CRT:589-599)
  │       @errorType  unsignedInt optional: 0 Avertizare (warning), 1 Eroare (error)  (CRT:600-618)
  └── referral [1..1]                                               (:17)
      @stencilNo            string ≤10   REQUIRED  issuing physician's parafă (:51-60)
      @personPID            pidType      REQUIRED  ([0-9]{13})       (:61)
      @patientInsuranceHouse string ≤20  optional  CAS code (InsuranceHouses nomenclature) (:66)
      @serialNo             string ≤20   optional  referral number   (:76)
      @serialCode           string ≤20   optional  referral series   (:86)
      @issueDate            xs:date      REQUIRED                    (:96)
      @ticketType           unsignedInt  REQUIRED  1 MEDIC SPECIALIST · 2 INVESTIGATII DE LABORATOR (:101-119)
      @diagnostic           string ≤20   optional  main diagnosis (diagnosis nomenclature) (:120)
      @specialty            string ≤20   optional  issuing physician's specialty (:130)
      @personType           patientType  optional  (:140); enum (CRT:59-…):
            ASIGURAT · ACCI_PROF · PREJ_DAUN · CARD_EURO · CETA_CONV · FORM_CEE ·
            OUGMGR · PNCC · PNHS · PNCCS
      ├── foreignPerson  foreignPersonType [0..1]                   (:23; CRT:156)
      │     @personIdentifier ≤20 REQUIRED; @personFirstName ≤40; @personLastName ≤40;
      │     @birthDate date; @countryCode ≤20; @cardCode ≤40; @cardExpireDate date;
      │     @emissiveOrgUnitCode ≤30; @emissiveOrgUnitName ≤100; @emissiveOrgUnitAddress ≤100
      └── investigation [0..n]   (lab referrals)                      (:28-49)
            @no unsignedInt REQUIRED · @investigation string REQUIRED (lab nomenclature) ·
            @quantity unsignedInt REQUIRED
```

**Interpreting the result**

- **Found and valid:** `referral` is present, the response has no `errors` with
  `errorType=1`, and the returned `personPID`, `stencilNo` and `issueDate`
  match what was entered.
- **Not found:** `referral` is mandatory (`minOccurs` defaults to 1, `:17`), so
  a "not found" outcome cannot be a schema-valid document. It is probably an
  `errors/error` or a SOAP Fault. **UNKNOWN** (§9).
- **Already consumed:** the service also guards against a referral already used
  by another provider (`Aplicatii:p22`). **UNKNOWN** how that is signalled:
  presumably an `error` code from the SIUI Errors nomenclature.

**Downstream use.** When the clinic later validates or reports the service, it
cites the referral through `refferedClaimItemType` attributes (sic, double "f"):
`refferedBySerialCode`, `refferedBySerialNo`, `refferedByStencilNo`,
`refferedByDate` (string ≤10), `refferedBySpecialty`, `refferedByContractNo`
(≤40) and `refferedByOrgUnitCode` (`CommonReportingTypes.xsd:481-…`;
`Anexa001:p15`). It also sets `clinicPresentationMode=2` ("BILET DE TRIMITERE")
or `13` ("BILET DE TRIMITERE - MANAGEMENT DE CAZ")
(`CommonReportingTypes.xsd:365-…`). That is outside P2, but the fields come from
this response.

### 4.2 Issuer side (physician issues a referral): `SiuiValidateWS.validateClinicReferral` / `validateLabReferral`

The issuing physician sends the referral when saving it. SIUI validates it and
then makes it available to receivers (`Aplicatii:p21`, `p70-71`).

- **Parts:** `reportXml` (`soapenc:string`), then `reportType` (`soapenc:string`)
  (`wsdl/SiuiValidateWS.wsdl:24-27,110`).
- **reportType:** the provider-type code, for example `MF`, `CLIN`, `PARA` or
  `STOM` (`Aplicatii:p67`, table under `validateReport`).
- **Equivalent call:** `validateReport(reportXml, reportType, "RQ_REFERRAL")`
  gives the same result (`Aplicatii:p68`, `p71`).

Request `xsd/validare/PhysicianReferralsValidateRequest.xsd`
(`Anexa007:p54`, `Anexa006:p81`), namespace `http://www.cnas.ro/siui/2.0`:

```
request  extends requestContractType                                 (:9-15)
  @AppKey ≤20 opt · @providerCode ≤20 REQ · @providerName ≤100 REQ ·
  @workPlace ≤20 opt · @insuranceHouse ≤20 REQ                       (CRT:634-688)
  @contractNo ≤40 REQ · @contractType ≤20 REQ · @reportDate date REQ ·
  @reportType ≤20 REQ  (must equal the web-method reportType)        (CRT:689-732)
  @stencil stencilType opt  (holder physician, family medicine)      (:204)
  └── referral [1..n]  extends claimItemType                          (:17-23)
      @AppID ≤40 REQ (the app's own record id) · @deleted bool opt    (CRT:461-…)
      @stencilNo ≤10 REQ · @personPID pidType REQ · @patientInsuranceHouse ≤20 opt
      @serialNo ≤20 REQ · @serialCode ≤20 REQ · @issueDate date REQ
      @merNo ≤20 opt (consult register no.) · @merDate date opt
      @ticketType 1|2 REQ · @diagnostic ≤20 opt · @specialty ≤20 opt
      @personType patientType opt · @personCID ≤20 opt · @cardNo length 16 opt
      @signature base64 opt: the PATIENT's card signature over
                 "cid|cardNo|medicalNoteData|serialCode/serialNo" (:186-193)
      @signHash hexBinary: "no longer used" (:194-198)
      ├── foreignPerson [0..1]
      └── investigation [0..n] extends claimItemType
            @AppID REQ · @no REQ · @investigation REQ · @quantity REQ (:30-55)
```

Response `xsd/validare/PhysicianReferralsValidateResponse.xsd`:

```
response extends responseType
  @validationDate dateTime REQ
  @state feedbackState REQ: 0 INVALID · 1 VALID · 2 PARTIAL VALID   (CRT:439, 767-788)
  ├── errors [0..1]
  └── referral [0..n] extends feedbackType: @AppID REQ, @state REQ, errors [0..1]  (CRT:562-588)
      └── investigation feedbackType [0..n]
```

Re-validating an edited record must reuse the same `AppID`; otherwise SIUI
treats it as a new record and invalidates it (`Aplicatii:p20`, `p68`).

Who allocates referral series and numbers is **UNKNOWN**. This spec defines no
series generator for referrals (§9).

---

## 5. E-prescription submission (SIPE)

### 5.1 Operation

`EPrescriptionWS.processPrescribedPrescription(reportXml: xsd:string) → processPrescribedPrescriptionReturn: xsd:string`
(`wsdl/EPrescriptionWS.wsdl:22-24,69-71,151-155`; `Aplicatii:p76`).

- **Input:** an XML document valid against `PhysicianDrugPERequest.xsd`.
- **Output:** an XML document valid against `PhysicianDrugPEResponse.xsd`. It
  mirrors the request and adds warnings at prescription level and per drug
  (`Aplicatii:p76`).
- **Fault:** `EPrescriptionException { errorCode: xsd:int, message: soapenc:string (nillable) }`
  in namespace `http://exceptions.webservices.utils.svapnt.siveco.ro`
  (`wsdl/EPrescriptionWS.wsdl:12-20,43-45`, binding fault encoded `:228`).

`errorCode` values (`Anexa017:p36`; same list in `Anexa007:p88-89`):

| Code | Meaning |
|---|---|
| -1 | Prescription not found |
| -2 | File contains more than one prescription |
| -3 | File contains no prescription |
| -4 | Unknown CAS code |
| -5 | Partner category not found |
| -6 / -7 | Reporting calendar not found, or error looking it up |
| -8 | Prescription was cancelled |
| -9 | Cannot cancel: not printed |
| -10 | Cannot release partially |
| -11 | Cannot cancel: already released (fully or partially) |
| -12 | Already released (fully or partially) |
| -13 | Already printed; a new version is not allowed |

### 5.2 Payload wrapping and signature

The flow on `Aplicatii:p77`:

1. Generate the XML and validate it against the XSD.
2. **If the physician has a qualified certificate**, sign the XML with **CMS
   (RFC 5652)** and **encode the result in Base64**.
3. Call `processPrescribedPrescription` with that content.

| Aspect | What the spec says | Source |
|---|---|---|
| Wrapping | **CMS → Base64. No ZIP** for SIPE prescriptions. Unsigned, the plain XML string is sent. | `Aplicatii:p77` |
| Contrast with `sendReport` | That flow is XML → CMS → **ZIP → Base64** | `Aplicatii:p56-57` |
| Digest algorithm | **SHA-1** ("folosind algoritmul SHA-1"). There is no mention of SHA-256 anywhere in the spec. | `Aplicatii:p78` |
| Key / signature algorithm | RSA key pair, X.509 qualified certificate from a Romanian accredited CA | `Aplicatii:p78`, `p57` |
| Attached vs detached | **UNKNOWN.** Not stated. The Base64 CMS is the *only* payload and the server reads the prescription from it, so encapsulated (attached) content (`SignedData` with `eContent`) is the only workable reading. Treat that as inference. | inferred from `Aplicatii:p77` |
| Signed attributes | **UNKNOWN**: contentType, messageDigest, signingTime not specified. | — |
| Certificate inclusion | **UNKNOWN**: whether the signer certificate or chain must be inside `certificates`. Including the signer certificate is the safe default. | — |
| Mandatory? | "required only for online transmission, and **optional in the first implementation phase**" per CNAS norms. A 2026 legal requirement is not stated here. | `Aplicatii:p78` |
| Effects | Only online prescriptions carrying an electronic signature can be partially released at the pharmacy. The response flag `isSigned` tells whether the server saw a signed file. | `Aplicatii:p79`; `PhysicianDrugPEResponse.xsd:177-181` |

The literal sentence on `Aplicatii:p77`, "Se apelează metoda
processPrescribedPrescription trimițând conținutul fișierul…", is clipped in the
PDF itself; layout extraction confirms the truncation. So the exact phrase
"content of the signed Base64 file" is not fully legible.

The certificate used for signing: for individual practices (CMI) it may be the
same certificate as for the connection, if it is issued in the physician's name.
Physicians working at providers whose certificate is in the legal
representative's name need their own certificate (`Aplicatii:p30`).

### 5.3 Request XML: `xsd/prescriere/PhysicianDrugPERequest.xsd`

- **Namespace:** `http://www.cnas.ro/pel/1.0`, `elementFormDefault="qualified"`
  (`PhysicianDrugPERequest.xsd:2`).
- **Includes:** `CommonReportingTypesPE.xsd` (`:6`).
- **Documented in:** `Anexa017:p26-27`, `Anexa007:p64`, `Anexa006:p91`.
- `CRTPE` below means `CommonReportingTypesPE.xsd`.

**Root `request`** (`:7`) extends `requestContractType` (`CRTPE:254-289`) →
`requestType` (`CRTPE:196-253`):

| Attribute | Type / constraint | Use | Notes |
|---|---|---|---|
| `AppKey` | string ≤20 | opt | Software identifier (§2) |
| `providerCode` | string 1-20 | **req** | Provider CUI (or CNP) |
| `providerName` | string 1-100 | **req** | |
| `workPlace` | string ≤20 | opt | Work point code |
| `insuranceHouse` | string 1-20 | **req** | CAS code (InsuranceHouses nomenclature) |
| `contractNo` | string 1-40 | **req** | |
| `contractType` | string 1-3 | **req** | From the personalisation file (§7) |
| `reportDate` | xs:date | **req** | "Month (first or any day) being reported"; all records fall in that month (`CRTPE:282-286`) |
| `senderType` | `M` \| `F` (length 1) | opt | M = physician; F = pharmacist (when the physician is offline) (`:151-162`) |

**Child `prescription`, exactly 1** (`:15`; `-2`/`-3` faults enforce this).
It extends `prescriptionType` (`CRTPE:290-736`) → `claimItemType` (`CRTPE:100-119`):

| Attribute | Type / constraint | Use | Notes |
|---|---|---|---|
| `AppID` | string ≤**20** | **req** | App's record id. The PE limit is 20, unlike 40 in SIUI validation. |
| `deleted` | boolean | opt | |
| `series` | `prescriptionSeriesType`: string 5-10, `[A-Za-z]*` | **req** | `CRTPE:18-31`. Business rule: 6 letters (`Aplicatii:p28`) |
| `no` | `prescriptionNoType`: string 1-20, `[0-9]*` | **req** | `CRTPE:32-45`. Business rule: 10 digits (`Aplicatii:p28`) |
| `physicianStencilNo` | `stencilType`: `[0-9A-Z]{5,6}` | **req** | **The parafă** (§6) |
| `physicianContract` | string 1-40 | **req** | Prescriber's contract number |
| `physicianContractType` | string ≤5 | opt | |
| `physicianUIC` | string 1-20 | **req** | CUI of the prescriber's employing unit |
| `source` | enum | **req** | 0 family doctor · 1 outpatient (ambulatoriu) · 2 hospital · 3 ambulance (unused) · 4 other · 5 MF-MM · 6 other1 · 7 other2 · 8 other3 (`CRTPE:343-396`) |
| `pacientType` (sic) | string 1-20 | **req** | "Patient type": nomenclature code. Exact source list **UNKNOWN** (likely PersonStates/PersonTypes; §9) |
| `nhpInsured` | string ≤20 | opt | NHP (national programme) number the patient is insured under |
| `nhpNo` | string ≤20 | opt | NHP number the patient is enrolled in |
| `diagnostic` | string ≤2000 | opt | "List of diagnosis codes". Separator **UNKNOWN** |
| `prescriptionDate` | xs:date | **req** | |
| `recomendedByStencilNo` (sic) | string ≤20 | opt | Recommending specialist's parafă |
| `prescriptionType` | string ≤20 | opt | PrescriptionTypes nomenclature |
| `personCID` | string 1-20 | **req** | Identifier: CID, CE, PASS or CIF depending on category. Get the CID via `getInsured` (§3) |
| `europeanCardNo` | string 1-20 | opt | For category CE |
| `passportNo` | string 1-20 | opt | For ACORD / ALTE3 |
| `identifDocNo` | string 1-20 | opt | For ALTE4 |
| `identifDocType` | string 1-20 | opt | From DocumentTypes |
| `cardNo` | string, length 16 | opt | Patient's health-card number |
| `sex` | `genderType`: 1 M · 2 F · 3 · 4 unknown | **req** | |
| `birthdate` | xs:date | **req** | |
| `citizenship` | string 1-20 | **req** | Country code of the issuing country of the category document |
| `approvedByComission` (sic) | boolean | opt | |
| `decisionDisease` | string ≤20 | opt | Treatment-file decision |
| `decisionNo` | string ≤20 | opt | Treatment-file decision |
| `decisionDate` | date | opt | Treatment-file decision |
| `specialLowNo` (sic) | string ≤30 | opt | Special law granting 100% copayment |
| `merNo` | string 1-20 | **req** | Consultation register (observation sheet) number |
| `noDaysTreatment` | int | opt | Legacy, unused |
| `reportedOnline` | `0` \| `1` | **req** | 0 offline (validated by pharmacy) · 1 online (`CRTPE:605-623`) |
| `issuedType` | `0`-`4` | **req** | 0 prescribed, not yet released · 1 fully · 2 partially · 3 fractioned · 4 partial+fractioned. A physician sends 0. |
| `houseCallPrescription` | boolean | **req** | Pre-printed home-visit pad |
| `isReplacement` | boolean | opt | Substitute physician (MF contracts) |
| `physicianValidated` | `0` \| `1` \| `2` | **req** | **0 = DA (yes), 1 = NU (no), 2 = N/A.** Inverted from intuition (`CRTPE:668-692`) |
| `validationReason` | string ≤300 | opt | Reason when the physician overrides a system invalidation |
| `formEu` | string 1-10 | opt | For ALTE3 |
| `docTypeAcord` | string ≤20 | opt | |
| `approvedForDrug` | boolean | opt | |
| `certificateDate` | date | opt | Insured certificate date |
| `signature` | base64Binary | opt | **Patient's** card signature over `"personCID\|cardNo\|prescriptionDate\|series/no"`. **Not** the physician's CMS (`:90-97`) |
| `signHash` | hexBinary | opt | "No longer used" |
| `physicianPhone` | string 1-25 | opt | With country code |
| `physicianEmail` | string 1-100 | opt | |
| `physicianAddress` | string 1-2000 | opt | |
| `isPrinted` | boolean | opt | "Prescription printed": the finalisation flag, see §5.5 |
| `isCancelled` | boolean | opt | |

**Child `prescriptionDrug`, 1..n** (`:23`). It extends `prescriptionDrugType`
(`CRTPE:737-929`):

| Attribute | Type | Use | Notes |
|---|---|---|---|
| `AppID` | string ≤20 | **req** | |
| `pos` | xs:integer | **req** | Position on the prescription |
| `drugCode` | string ≤20 | opt | Drugs nomenclature code |
| `diseaseCode` | string ≤20 | opt | ICD-10 (ICD10S nomenclature) |
| `diseaseCodeCIM` | string ≤50 | opt | CIM-10 (Cim10s nomenclature) |
| `diseaseCategoryCode` | string ≤20 | opt | DiseaseCategories |
| `diagnosticType` | `0`-`3` | **req** | 0 acute · 1 subacute · 2 chronic · 3 prevention |
| `copaymentListTypeCode` | string ≤20 | opt | CopaymentListTypes |
| `copaymentListPercent` | decimal | opt | |
| `testMonthNo` | double | opt | Self-monitoring tests |
| `testPatientType` | `0` adult \| `1` child | opt | Self-monitoring tests |
| `isInitialTreatment` | `1` initial \| `0` continuation | opt | |
| `byProtocol` | boolean | **req** | Released under a therapeutic protocol |
| `supplyType` | `2` drug \| `4` test | **req** | |
| `issuedType` | `0`-`3` | **req** | 0 prescribed · 1 fully released · 2 cancelled · 3 fractioned. A physician sends 0. |
| `isRecommended` | boolean | opt | Recommended by a specialist |
| `noDaysTreatment` | int | opt | Prescribed treatment days |
| `noDaysAdministered` | int | opt | Released days (pharmacy) |
| `activeSubstance` | string ≤150 | opt | Active-substance code (`:30`) |
| `concentration` | string ≤30 | opt | |
| `pharmaceuticalForm` | string ≤100 | opt | |
| `dose` | string ≤20 | **req** | Prescribed dose (`:60-69`) |
| `prescriptedQuantity` (sic) | double | opt | |
| `medicalMotivation` | string ≤100 | opt | Justification for prescribing by brand name |

A `drugCode`-vs-`activeSubstance` rule (prescribe by INN unless motivated) is
implied by `medicalMotivation`'s description. The validation rules themselves
are in the per-provider annexes and are not extracted here.

### 5.4 Response XML: `xsd/prescriere/PhysicianDrugPEResponse.xsd`

(`Anexa017:p27-29`.) The root `response` extends `requestContractType`, with the
same root attributes and `senderType` as the request (`:7-13,192-203`).

- **`prescription`, 1..1.** All `prescriptionType` attributes plus:
  - `physicianPhone`, `physicianEmail`, `physicianAddress`, `isPrinted`,
    `isCancelled`.
  - **`RefID`** (string ≤40, opt): "validation transaction identifier (the
    unique registration number in the system)" (`:162-171`). **This is the
    closest thing to a prescription id returned by SIPE.** The real identity
    used everywhere else is the *(series, no)* pair plus the physician's
    `providerCode`, parafă, contract and `prescriptionDate` (cancel/get
    signatures, §5.6).
  - `fractionNo` (integer, **req**) (`:172-176`).
  - `isSigned` (boolean, opt): "whether the file sent by the physician was
    signed" (`:177-181`).
  - **`errors`** [0..1] at prescription level (`:116-120`).
- **`prescriptionDrug`, 1..n.** All drug attributes plus `errors` [0..1]
  (`:31-35`), `RefID` ≤40 (`:92-101`), `fractionNo` (`:102`) and
  `issuedQuantity` (`:107`). In the response `dose` is optional (`:67`).
- **Root `errors`** [0..1] (`:186-190`).
- **`errorType` in PE** (`CRTPE:120-183`): text content plus
  - `code` (req, ≤20, SIUI Errors nomenclature)
  - `comments` (≤2000, plain-language description)
  - `alertLevel`: `E` error · `I` info · `W` warning
  - `alertType` (≤100, "per the practice guide")
- The PE response has **no `state`/`feedbackState` attribute**. Valid is
  presumably "no `alertLevel="E"` error anywhere". **UNKNOWN** (§9).

### 5.5 Lifecycle (validate → print → cancel)

- **Validate before printing.** The application sends the prescription for
  validation before printing and shows the messages. The physician may correct
  it, or override medical warnings with a reason (`validationReason`), then
  re-send and print (`Aplicatii:p26`).
- **Printing ends edits.** A prescription can be modified "only while not yet
  printed"; after that it can only be cancelled, and not once released
  (`Aplicatii:p78`). Fault `-13` is "already printed, a new version cannot be
  entered" (`Anexa017:p36`).
- **Only printed prescriptions reach pharmacies.** Pharmacies see only
  prescriptions "reported online as printed/finalised" (`Aplicatii:p87`), and
  `getPrescribedPrescription` returns one only if it was validated and is in
  the issued (printed) state (`Aplicatii:p82`).
- **Inference: finalising = re-sending with `isPrinted="true"`.** The schema
  flag is `isPrinted` (`PhysicianDrugPERequest.xsd:136`), and fault `-9`
  ("cannot cancel, not printed") shows printing is a server-side state. The
  spec never states in one sentence that finalising is done by re-sending with
  `isPrinted="true"`. **Strong inference, confirm on test (§9).**
- **Offline:** offline prescriptions use the same method with
  `reportedOnline="0"` (`Aplicatii:p78`).

### 5.6 Series/number allocation, lookup, cancel

**Who allocates series and numbers: CNAS (SIUI), in pads ("calupuri").** The
application then takes the **next code from the pad** for each online
prescription (`Aplicatii:p26`, `p27-28`, `p87-89`).

**`SiuiWS.generatePrescriptionSeries`** (document/literal on the **SIUI** URL;
`wsdl/SiuiWS.wsdl:194-213`):

| Element | Type | Meaning |
|---|---|---|
| `categoryCode` | string | Provider category. The value list is promised "below" in `Aplicatii:p87` but never given; **UNKNOWN**. Probably the contract `categoryCode` from the personalisation file (`Anexa017:p19`; `Anexa007:p27`). |
| `orgUnitCode` | string | CAS code |
| `uic` | string | Provider CUI or CNP |
| `subUnitCode` | string | `null` for providers contracting directly; else the `partnerCode` from personalisation |
| `validFrom` | dateTime | |
| `isOnLine` | boolean | true = online/app series; false = pre-printed pads |
| `quantity` | int | Number of prescriptions in the pad |

Return: `generatePrescriptionSeriesReturn` string[] of length 2:
`[0]` a download URL, `[1]` the file size. The URL is per request and expires
(`Aplicatii:p88`).

- **Downloading the file:** the CNAS sample resolves `[0]` *relative to the
  service URL* and downloads it with the same certificate, Basic credentials and
  `OSCP_RESPONSE` header. It is a **ZIP holding one XML file**
  (`TestConn:…/Services/PrescriptionSeriesDownloaderWebService.cs:58-62`;
  `PrescriptionSeriesFileDownloadedRemoteService.cs:42-74`).
- **XML schema:** `xsd/prescriere/ePrescriptionSeries.xsd`, namespace
  `http://www.cnas.ro/siui/2.0`:

  ```
  provider @code ≤20 · @name ≤100 · @uic · @validFrom? · @attorney? · @issueDate dateTime
  ├── Series/Serie*  @series ≤20 · @firstNo · @lastNo · @validFrom · @validTo? ·
  │                  @generationDate · @orgUnitCode? · @isOnline (string)
  └── cancelSeries/cancelSerie*  @series · @firstNo(int) · @lastNo · @cancellationDate · @orgUnitCode?
  ```

- **`getPrescriptionSeriesInfo(categoryCode, orgUnitCode, uic, subUnitCode)`**
  re-downloads previously generated pads in the same way
  (`wsdl/SiuiWS.wsdl:214-230`; `Aplicatii:p88`).
- **Format:** electronic prescription series are **6 letters** and numbers are
  **10 digits** (`Aplicatii:p28`). The XSD is looser: series 5-10 letters,
  number 1-20 digits (`CRTPE:18-45`).

**Lookup:**
`EPrescriptionWS.getPrescribedPrescription(providerCode, physicianStencilNo, contractNo, contractType, insuranceHouseCode, series, no, prescriptionDate: dateTime) → string`
(`wsdl/EPrescriptionWS.wsdl:137-146,161`).

- `contractType` is optional (`Aplicatii:p82`).
- The response follows `PhysicianDrugPEResponse.xsd`.
- Fault `-1` means not found.
- `downloadNotReportedPrescriptionsReport(insuranceHouseCode, fromDate, toDate, providerCode, stencilNo) → string`
  returns a **ZIP+Base64 PDF** report of prescriptions not transmitted online
  (`wsdl/EPrescriptionWS.wsdl:72-78,186`; `Aplicatii:p86`). The WSDL's 5th part
  is `stencilNo`, while the PDF lists `workPlaceCode`; trust the WSDL.

**Cancel:**
`EPrescriptionWS.cancelPrescribedPrescription(providerCode, physicianStencilNo, contractNo, contractType, insuranceHouseCode, series, no, prescriptionDate: dateTime, cancellationReason) → xsd:int`

- Signature: `wsdl/EPrescriptionWS.wsdl:114-124,166`.
- **Returns `1` on success.** Any other outcome is a Fault (`Aplicatii:p79-80`).
- Only the prescribing physician can cancel, only after printing, and never
  after any release (faults `-9`, `-11`; `Aplicatii:p27`, `p79`).

### 5.7 Printed form

A printed e-prescription carries a DataMatrix 2D barcode:

1. Build an XML valid against `PEBarcode.xsd` (v1.2, namespace
   `http://www.cnas.ro/pel/1.0`, root `P` for online or `O` for offline/pre-printed).
2. Encode it as UTF-8.
3. Compress it with **ZIP (JavaZip)**.
4. Encode it in DataMatrix **Base256** mode.

Sources: `Aplicatii:p32`; `Anexa017:p30-35`; `xsd/prescriere/PEBarcode.xsd:2,7,12`.
The form layout follows Ord. 252/2012 as amended (`Aplicatii:p28-31`).
**UNKNOWN:** whether "JavaZip" means a ZIP container (as with every other
"ZIP (JavaZip)" in the spec) or raw deflate. The CNAS sample uses
`ZipInputStream`, a container, for downloads; confirm with a real barcode.

---

## 6. The parafă field

- **Prescriptions:** the name is **`physicianStencilNo`**, a required attribute
  of `prescription` (`CRTPE:306-310`). It is also the second part of
  `getPrescribedPrescription` and `cancelPrescribedPrescription`
  (`wsdl/EPrescriptionWS.wsdl:116,139`).
- **Format:** `stencilType` = `[0-9A-Z]{5,6}`, "only 5 or 6 uppercase letters
  and digits" (`CRTPE:6-17`; `CommonReportingTypes.xsd:20-…`; `Anexa001:p17`).
- **Other names for the same concept:**

  | Name | Constraint | Where |
  |---|---|---|
  | `stencilNo` | string ≤10 | on referrals (`GetReferralResponse.xsd:51`; `PhysicianReferralsValidateRequest.xsd:57`) |
  | `stencil` | `soapenc:string` | SiuiValidateWS `get*Referral` parts (`wsdl/SiuiValidateWS.wsdl:19`) |
  | `stencilNo` | — | `getProviderInfoForPhysician` (`wsdl/SiuiWS.wsdl:53`) |
  | `stencil` | `stencilType` | referral request root, the holder (family) physician (`PhysicianReferralsValidateRequest.xsd:204`) |
  | `stencil` | ≤6 | physicians nomenclature (`Anexa001:p24`) |
  | `refferedByStencilNo` | ≤20 | reporting (`CommonReportingTypes.xsd:481-…`) |
  | `recomendedByStencilNo` | ≤20 | prescriptions |

- **Validation in practice:** enforce `^[0-9A-Z]{5,6}$` on the physician
  profile. It is the strictest definition and is used on the e-prescription
  path.

---

## 7. Code lists and nomenclatures

All code lists are **downloaded from SIUI**. Nothing is hard-coded except the
enums in the XSDs.

- **General nomenclatures:** `SiuiWS.getCatalogues(partnerCategory, start)`
  (`wsdl/SiuiWS.wsdl:13-27`; `Aplicatii:p50-51`).
  - `partnerCategory` values: `MF` family medicine · `CLIN` clinical
    specialties · `PARA` paraclinical/labs · `STOM` dental · `PHM` · `AMB` ·
    `MD` · `HC` · `REC` · `SPT` · `NHP` · `DIA` · `SICK` · `CBRET`
    (`Aplicatii:p50-51`).
  - Returns `[url, size]`, or `null` when nothing is newer than `start`.
  - The file is a **ZIP with one XML**. The download URL needs the same
    credentials and certificate (`Aplicatii:p50-51`).
  - Schema per category, in `xsd/raportare/` (not copied here):
    - `NomenclatoareClinic.xsd` (CLIN)
    - `NomenclaturesMF.xsd` (MF)
    - `NomenclatoareParaclinic.xsd` (PARA)
    - `NomenclatoareStomatologie.xsd` (STOM)
  - Nomenclatures relevant to these operations (line numbers in
    `NomenclatoareClinic.xsd`):

    | Nomenclature | Contents | Line |
    |---|---|---|
    | `PersonCategories` | insured categories, with `personState` and `priority` | 740 |
    | `PersonStates` | | 914 |
    | `PrescriptionTypes` | | 960 |
    | `Physicians` | | 1011 |
    | `PhysicianSpecialities` | | 1067 |
    | `ICD10S` | ICD-10 diagnoses | 1319 |
    | `Cim10s` | CIM-10 diagnoses | 1375 |
    | `ActiveSubstances` | | 1426 |
    | `CopaymentListTypes` | | 1508 |
    | `Drugs` | `code`, `name`, `isNarcotic`, … | 1757 |
    | `CopaymentListDrugs` | | 1941 |
    | `CopaymentListProtocolTherapeutics` | | 2139 |
    | `Specialities` | | 591 |
    | `InsuranceHouses` | | 398 |
    | `Errors` | SIUI error codes behind `error/@code` | 694 |
    | `ClinicServices` | | 2345 |
    | `LaboratoriesServices` | | 2457 |

- **Contract data:** `SiuiWS.getProviderInfo(partnerCategory, start, stop, uic)`
  (`wsdl/SiuiWS.wsdl:29-45`).
  - It supplies `contractNo`, `contractType`, `categoryCode`, CAS code
    (`orgUnitCode`), employed physicians and their specialties.
  - Its `partnerCategory` list differs slightly from `getCatalogues`
    (`FARMD`/`FARMI`, `RECA`/`RECS`, `FSD`) (`Aplicatii:p52-54`).
  - Schemas: `PersonalizedFileClinic.xsd` (`contract@categoryCode` `:210`,
    `contract@contractType` `:218`), `PersonalizedFileMF.xsd`,
    `PersonalizedFilePara.xsd`, `PersonalizedFileStoma.xsd`.
  - **There is no published enum of contract types.** Take them verbatim from
    the personalisation file.
  - `getProviderInfoForPhysician(..., stencilNo)` is for MF practices with
    several list-holder physicians (`Aplicatii:p53`).
- **Physicians under contract with any CAS:** `SiuiWS.getPhysicianCatalogues()`
  takes no parameters (`wsdl/SiuiWS.wsdl:309`).
  - It returns `[url, size]` for a ZIP of two XMLs, one for the county CAS and
    one for CASAOPSNAJ, schema `NomenclatoareMedici.xsd`
    (`Aplicatii:p55`; `Anexa001:p23-25`).
  - Use it to check that a referring physician's parafă exists.
- **CID:** `getInsured` returns it (`Anexa101:p9`). CNAS also distributes a
  Windows-only CNP→CID hash library whose algorithm is not public
  (`Anexa101:p3-8`).
- **Enums fixed in the XSDs** (no download needed):
  - `patientType`, `genderType`, `diagnosticType`, `feedbackState`,
    `clinicPresentationMode`, `clinicServiceType` (`CommonReportingTypes.xsd`)
  - `source`, `reportedOnline`, `issuedType`, `physicianValidated`,
    `supplyType` (`CommonReportingTypesPE.xsd`)
- `requestType` values for `validateReport`, such as `RQ_PRESCRIPTION`,
  `RQ_REFERRAL`, `RQ_CLIN_SRV`, `RQ_PARA_SRV`, `RQ_STOM_SRV` and
  `RQ_MF_SERVICES`, are listed on `Aplicatii:p68`.

---

## 8. Test environment

From PORTAL unless noted.

- **Hosts** (443/444 port split as in §1.2):
  - `https://testsiui.siui.ro`
  - `https://testsipe.siui.ro`
  - `tcp://testumceas.siui.ro:443` for eCard.SDK
- **Access requirements:**
  - Buy a qualified certificate from a CA recognised by SIUI: certSIGN,
    DigiSign, Trans Sped, AlfaSign or CertDigital.
  - Complete the access form (`https://portal.cnas.ro/cnas/pias/docs/cerere%20de%20access.pdf`)
    and send it to CNAS IT at **sipe@casan.ro**, with:
    - the certificate's serial number and issuing CA;
    - the provider type the app targets.
  - CNAS registers the certificate in the test DB and links it to a test
    provider with a valid contract of that type.
  - One certificate can be bound to one CUI only; a CUI can have any number of
    certificates.
  - Presumably CNAS then hands out test credentials (`CUI_CODCAS` and licence
    key); **UNKNOWN**.
- **Test CNPs and patients: none published.** No test CNP, CID, parafă or
  referral series appears in any PDF, XSD or WSDL in the repo, or on PORTAL.
  **UNKNOWN**: ask CNAS IT when registering (§9).
- **Data constraints:** test providers are CNAS-assigned, and the certificate's
  CUI binding means the test provider is CNAS's, not the clinic's (PORTAL).
  Reporting calendars and contracts exist server-side; SIPE faults `-5`/`-6`
  name the partner category and calendar (`Anexa017:p36`).
- **Support channels** (PORTAL): Google Groups `cnas-siui`, `cnas-sipe`,
  `cnas-ceas`.
- **Connectivity check:** CNAS's sample client fetches `<service URL>?wsdl`
  with full auth and expects a root `wsdl:definitions`. That is a safe
  "can I connect" probe for the agent
  (`TestConn:…/Services/ConnectivityCheckerRemoteService.cs:40-70`).

---

## 9. Open questions

Each question lists how to settle it. Most need the test environment.

1. **Session token details.**
   - Questions: how long `OSCP_RESPONSE` lives; whether Basic auth is also
     required on the `/OCSP/validator` call (the sample sends it); whether
     SIPE accepts a token minted by `www.siui.ro`; whether the test
     environment has its own `/OCSP/validator`. `Aplicatii:p14` (URL suffix)
     conflicts with `p47-49` (header).
   - Resolve: on test, log the validator response headers and expiry
     behaviour, and try SIPE with a SIUI token. Ask on `cnas-sipe`.
2. **Pre-emptive Basic auth and HTTP/1.0.**
   - Question: whether the server issues a 401 challenge first.
   - Resolve: capture one exchange on test. Implement challenge-response
     tolerance and HTTP/1.0 regardless.
3. **TLS versions and server trust.**
   - Questions: which TLS versions are accepted (1.2? 1.3?); which CA chain
     `www.siui.ro`, `sipe.siui.ro` and the test hosts present (the sample
     disables validation).
   - Resolve: `openssl s_client -connect www.siui.ro:443` and `:444` from a
     clinic PC; pin the observed chain.
4. **CMS profile for SIPE.**
   - Questions: attached vs detached; signed attributes (`signingTime`?);
     whether SHA-256 is accepted alongside the documented SHA-1; certificate
     inclusion; whether the agent's PKCS#11 token can even produce SHA-1 RSA
     signatures (some qualified-signature devices refuse SHA-1).
   - Resolve: submit test prescriptions signed each way and read `isSigned` in
     the response. Ask on `cnas-sipe`. This is the **highest-risk item** for P3.
5. **Is signing mandatory in 2026?**
   - The spec calls it optional "in the first implementation phase"
     (`Aplicatii:p78`).
   - Resolve: current CNAS norms (Ord. on e-prescription) and ask CNAS.
6. **Finalising a prescription.**
   - Question: is "print" = re-submit with `isPrinted="true"`?
   - Resolve: on test, submit with `isPrinted` absent or false, then true; then
     `getPrescribedPrescription` and `cancelPrescribedPrescription` (fault `-9`
     vs `1`).
7. **Success criterion for the SIPE response.**
   - Question: there is no `state` attribute. Is "valid" = no `error` with
     `alertLevel="E"`?
   - Resolve: test submissions with deliberate errors.
8. **The `-1` error body of `getInsured` and "not found" for `getClinicReferral`.**
   - Question: the XSDs have no place for the description, and `referral` is
     mandatory.
   - Resolve: call with an unknown CNP and a bogus referral on test, and record
     the raw response or Fault.
9. **`pacientType` code list, and mapping from `getInsured` `state/@code` and `category/@code`.**
   - Resolve: compare a nomenclature download (PersonStates, PersonCategories
     and any PersonTypes) with `Anexa006`/`Anexa007` validation rules. Not yet
     read: the per-annex validation-rule chapters.
10. **`diagnostic` list separator** on `prescription` (≤2000).
    - Resolve: the Anexa 006/007 validation rules, or test.
11. **`generatePrescriptionSeries.categoryCode` values.**
    - Resolve: use `contract@categoryCode` from `getProviderInfo` on test; ask
      CNAS if rejected.
12. **Referral series/number allocation** for referrals our physicians issue,
    and whether paper or electronic referrals are in scope.
    - Resolve: CNAS norms 2026 and the Anexa 006/007 rules.
13. **Test data:** test CNPs, partner physicians' parafe and existing
    referrals.
    - Resolve: request them in the access form or e-mail to sipe@casan.ro.
14. **Test URL paths and test OCSP URL.**
    - Resolve: GET `https://testsiui.siui.ro/svapntws/services/SiuiInsuredWS?wsdl`
      once credentials exist.
15. **`getPersonInfo` semantics** (undocumented).
    - Resolve: ask CNAS, or avoid.
16. **`sendReport` return type mismatch:** the WSDL says `xsd:int`
    (`wsdl/SiuiWS.wsdl:72-77`), the PDF says Boolean (`Aplicatii:p55`). Not
    needed for P2/P3.
    - Resolve: test.
17. **DataMatrix "ZIP (JavaZip)":** ZIP container or raw deflate.
    - Resolve: decode a real printed CNAS prescription.
