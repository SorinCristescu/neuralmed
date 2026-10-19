# CNAS PIAS schemas, v3.7.32 (07.04.2026)

These files are verbatim copies of the CNAS interface definitions. Do not edit
them; to change a version, add a new `vX.Y.Z/` folder. The spec built on them is
`docs/cnas-pias-integration.md`.

## Provenance

- Copied on 2026-10-19.
- **Source of the bytes:** the official v3.7.32 archives on
  https://portal.cnas.ro/cnas/pias/specificatii. The page lists the PDFs as
  "v3.7.32 - 07.04.2026", the WSDL ZIP as dated 01.04.2026 and the XSD ZIPs as
  dated 07.04.2026.

  | Archive | sha256 |
  |---|---|
  | `DefinitiiServiciiWeb.zip` | `1c527b4e729114e20b3160e3458cde38d9b80fb6d6451e69e1e9706a02a63b9e` |
  | `StructuriValidare.zip` | `343152bbe1426208a8b75f7f2a7d3ce552d7a419c5e8bee3adc1f8339e40bae4` |
  | `StructuriPrescriptie.zip` | `a402e073a5daf680ffe33ed3cfe6a1da94ab48af080718fee33e55834f81cce5` |

- **Cross-checked against GitHub:** https://github.com/portal-pias/specificatii
  at commit `4d8ea47d25054951e86197019f2fb4bd9f0c5733` (2026-04-02, spec
  v3.7.31). The folder layout below mirrors that repo (`wsdl/`, `xsd/validare/`,
  `xsd/prescriere/`). Every file is byte-identical to the GitHub copy except:
  - `wsdl/SiuiWS.wsdl`: line endings only.
  - `xsd/validare/CommonReportingTypes.xsd`: line 101, the documentation text
    of enum value `PNCC` ("Pacient asigurat cu afectiune oncologica" in v3.7.32;
    v3.7.31 had "Persoana neasigurata cu suspiciune de afectiune oncologica").

## Files

| Path | Used for | sha256 |
|---|---|---|
| `wsdl/SiuiInsuredWS.wsdl` | `getInsured`, `getInsuredByCID` | `243e033e2a22cbcf45a43245729b247fab2cef1ffca10cef2f0b35d5ee04d4b7` |
| `wsdl/SiuiValidateWS.wsdl` | `getClinicReferral`, `getLabReferral`, `validateClinicReferral`, `validateLabReferral`, `validateReport` | `4d563d5402a9a5684a49577162f14f08198f728b75d0d346069723042e28ab80` |
| `wsdl/EPrescriptionWS.wsdl` | `processPrescribedPrescription`, `getPrescribedPrescription`, `cancelPrescribedPrescription`, `downloadNotReportedPrescriptionsReport` | `31a560326f45e61d3cd7373b64fd6f0684a0b712385dc2be048176b5ce2091d1` |
| `wsdl/SiuiWS.wsdl` | `generatePrescriptionSeries`, `getPrescriptionSeriesInfo`, `getCatalogues`, `getProviderInfo`, `getPhysicianCatalogues` | `8389febbda72cc178e8e3dd8cad18b6952392148996846fcef5ad84bd75600fa` |
| `xsd/validare/GetInsuredResponse.xsd` | `getInsured` response | `70b855ab7a2503486574d8b44fe7809a9a2413d3f1b68835ed04a55506c9b3ea` |
| `xsd/validare/GetReferralResponse.xsd` | `getClinicReferral`/`getLabReferral` response | `1b6c9633ace475cfae52cc5bf5ef765dce427b4bebcd296068d242510b11e4e7` |
| `xsd/validare/PhysicianReferralsValidateRequest.xsd` | `validateClinicReferral` request | `f248b93efac5c4e1f1d6722b8ce2bff9ec0e8f579ba3d339cba2014b21e102ac` |
| `xsd/validare/PhysicianReferralsValidateResponse.xsd` | `validateClinicReferral` response | `60bd31d1ea50c1832f0cac507ded0516f90ee001cfcbbd2b38e83fa1d1243cbf` |
| `xsd/validare/CommonReportingTypes.xsd` | included by the four files above | `976bad562183591b57de016a56c9bc0c1d17d395587ea4bdf4cf8b00c452a6e9` |
| `xsd/prescriere/PhysicianDrugPERequest.xsd` | `processPrescribedPrescription` request | `4f0e8bca0a59c7761b908065591b05a2b7d11fe5a2eeff25028024a7083492ad` |
| `xsd/prescriere/PhysicianDrugPEResponse.xsd` | `processPrescribedPrescription`/`getPrescribedPrescription` response | `cd189b635142859b0f2497e203ce9e9f0f54a61ebe5e6035016f0677daebddd0` |
| `xsd/prescriere/CommonReportingTypesPE.xsd` | included by the two files above | `a493706cb4def149ab906893998ba127f4d1d8a27475ed2f85eb944c9fc63ef9` |
| `xsd/prescriere/ePrescriptionSeries.xsd` | file downloaded after `generatePrescriptionSeries`/`getPrescriptionSeriesInfo` | `6ea3ec923275a36edaafcee1368f5c375a1be64abcd64208e85c22223453031d` |
| `xsd/prescriere/PEBarcode.xsd` | DataMatrix payload printed on the e-prescription | `5825ccdf2c8f9cb90786598a63d674bf8cf70b5a45a7ccedfdf659047adaa1c3` |

## Imports

The only include relationships are:

- `xsd/validare/*` includes `CommonReportingTypes.xsd`.
- `xsd/prescriere/PhysicianDrugPE*.xsd` includes `CommonReportingTypesPE.xsd`.

No other imports exist. The WSDLs embed their own types and reference no XSD
file.

## Not copied (needed later)

These come from the same release, under `xsd/raportare/`:

- the nomenclature and personalisation schemas, needed to parse `getCatalogues`
  and `getProviderInfo` downloads (for example `NomenclatoareClinic.xsd`,
  `NomenclaturesMF.xsd`, `PersonalizedFileClinic.xsd`, `PersonalizedFileMF.xsd`);
- `NomenclatoareMedici.xsd`.
