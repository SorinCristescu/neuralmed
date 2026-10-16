# Elementele de extras în consultația de cardiologie și unde populează fișa medicală

> Scris 2026-10-12. Inventar de referință: ce trebuie să rezulte dintr-o consultație
> de cardiologie de specialitate, în ce câmp/tabel ajunge fiecare element, și ce
> poate sau nu poate stoca platforma azi.
>
> **Surse.** (1) Template-urile reale din cod — `src/features/forms/starters/spine.ts`
> (scheletul clinic generic, spec §8.3), blocul `CARDIOLOGY` din
> `starters/specialties.ts:113-229`, și template-ul cabinetului pilot
> `starters/cardiology.ts:8-127`. (2) Template-ul activ în baza de date
> (`Notă consultație cardiologie` v2 — doar 5 câmpuri, provenit din
> `scripts/seed-mock-data.ts:153-161`). (3) Schema reală a fișei
> (`tier2.*`, migrațiile 0060–0067). (4) Nomenclatoarele deja populate. (5) Practica
> curentă din cabinetele de cardiologie din România.
>
> **Legendă status**
> `✅` există în template și are unde să se stocheze · `⚠️` coloana există dar
> **nimic nu scrie în ea** · `📝` se captează azi doar ca text liber ·
> `❌` platforma nu o poate exprima încă.

---

## 1. Rezumat executiv — ce trebuie știut înainte

Patru constatări care schimbă felul în care se citește restul documentului:

1. **Template-ul activ azi e un demo de 5 câmpuri**, nu unul clinic. În baza de date,
   `Cabinet Dr. House` rulează `motiv_prezentare`, `tensiune_arteriala`,
   `diagnostic`, `tratament`, `observatii` — confirmat prin interogarea
   `tier2.visit_note_field`, care nu conține alte chei. În cod există însă **două**
   note de cardiologie mult mai bogate (19 și 16 câmpuri), care aterizează ca
   *draft* și așteaptă publicarea.
2. **`tier2.visit_vitals` e un tabel mort.** Coloanele există (`systolic_mmhg`,
   `diastolic_mmhg`, `heart_rate_bpm`, `bmi`, `glycemia_mgdl`…), cu index pe
   `(patient_id, measured_at DESC)` — exact interogarea de trend. Verificat
   2026-10-12: **nicio linie de cod din `src/` nu scrie și nu citește tabelul.**
   Singurul writer e scriptul de seed (`scripts/seed-patient-record.ts:525`), de la
   care provin cele 4 rânduri existente. Singura referință din `src/` este un
   *comentariu* (`starters/specialties.ts:29-30`) care afirmă că „tab-urile fișei îl
   interoghează" — afirmația nu mai corespunde codului. TA și AV aterizează azi în
   `visit_note_field` ca simple câmpuri `number`. Pentru cardiologie **aceasta este
   cea mai importantă lipsă**: un grafic de evoluție a tensiunii nu se poate face
   peste `visit_note_field`.
3. **`tier2.investigation_order` nu are niciun writer** (lucru declarat explicit în
   `db/migrations/0064_*.sql:181-195`; verificat: **0 rânduri** în baza de date).
   Investigațiile recomandate sunt azi text liber în `investigatii_recomandate`,
   deci nu sunt nici cu cod CNAS, nici urmăribile.
4. **Scorurile nu se calculează, se consemnează.** NYHA și CCS sunt `select`-uri în
   care medicul alege clasa. Nu există și nu trebuie să existe un câmp care *derivă*
   o clasă funcțională sau un risc SCORE2 — asta ar trece în software medical
   reglementat. `visit_vitals` nu are coloană `bmi_category`, iar absența ei este
   chiar mecanismul de aplicare a regulii.

---

## 2. Ce poate exprima platforma

**Tipuri de câmp** — `src/features/forms/schema.ts:12-22`, exact nouă:

```
text · textarea · number · scale · checkbox · select · multiselect · date · section
```

Nu există: `attachment`/`file`, `lab_test`, `vitals_*`, `time`/`datetime`, grupuri
repetabile, câmpuri condiționale. `unit` se poate pune doar pe `number`; `options`
doar pe `select`/`multiselect`/`scale`; `locale` este fixat `"ro"`.

**Tipuri de siguranță** — `schema.ts:32`, exact patru. Comportamentul călătorește cu
tipul, pe suprafețe (`cabinet` vs `patient`):

| `safetyType` | Ce face | Forma valorii extrase de AI |
|---|---|---|
| `icd10` | În cabinet: text declarat, codificarea se face la confirmare. La pacient: **refuzat explicit**. | AI propune `string[]` de **termeni de căutare în română**, niciodată coduri |
| `medication` | Confirmare **per linie** în revizuire | `{drug, dose, frequency, duration}[]` |
| `allergy` | Picker de catalog (`tier1.terminology_item`, 35 alergeni) pe ambele suprafețe | **nu se extrage de AI**; `string[]` de coduri, prefix `free:` pentru necodificat |
| `red_flag` | Marcare escaladabilă către medicul curant | tipul de bază |

**Per câmp** se poate adăuga `aiInstructions` (≤500 caractere) — instrucțiunea care
ajunge în descrierea proprietății din schema tool-ului, deci singura pârghie de
reglaj fin a extracției. Și `legalCore: true`, care blochează câmpul la fork.

**Contractul de extracție.** Tool forțat `complete_clinical_note`. Pentru **fiecare**
câmp non-`section`, modelul trebuie să întoarcă obligatoriu trei lucruri:

```
{ value, confidence: [0,1], evidence: citat VERBATIM din transcriere | null }
```

Reguli aplicate de server, nu doar cerute în prompt
(`src/lib/ai/extraction/extract.ts`): codurile ICD-10 sunt **șterse la nivel de
token** chiar și când modelul le strecoară în interiorul termenului
(„fibrilație atrială (I48)" → „fibrilație atrială"); numerele trebuie să respecte
`/^-?\d+([.,]\d+)?$/`; valorile de `select` trebuie să fie în setul de opțiuni;
`evidence` trebuie să fie subșir **verbatim** al transcrierii și de minim 10
caractere, altfel devine `null`; orice eșec de sanitizare colapsează intrarea la
`{value: null, confidence: 0, evidence: null}`. Extracția emite **întotdeauna**
`status: "pending"` — nimic nu intră confirmat.

---

## 3. Scheletul consultației (spec §8.3) și elementele pe fiecare secțiune

Ordinea este structurală, nu o sugestie: `composeClinicalNote()`
(`spine.ts:174-204`) îmbină scheletul generic cu blocul de examinare al
specialității, care se inserează în secțiunea `examen_clinic`.

### 3.1 Anamneză

| Element clinic | Cheie | Tip | Oblig. | Unde se stochează | Status |
|---|---|---|---|---|---|
| Motivul prezentării | `motivul_prezentarii` | textarea | **da** | `visit_note_field.value_text` | ✅ |
| Istoricul bolii actuale — debut, durată, factori agravanți/amelioranți, tratamente încercate | `istoricul_bolii_actuale` | textarea | nu | `value_text` | ✅ |
| Caracterul durerii toracice — localizare, iradiere, tip, durată, relația cu efortul | *(în `istoricul_bolii_actuale`)* | — | — | `value_text` | 📝 |
| Istoric relevant **nou** (doar ce apare nou la această consultație) | `istoric_relevant_nou` | textarea | nu | `value_text` | ✅ |
| Istoric cardiovascular explicit (HTA, IMA, intervenții) | `istoric_cardiovascular` | textarea | nu | `value_text` | ✅ *(doar în template-ul pilot)* |
| Antecedente personale patologice codificate | — | — | — | `tier2.patient_history_item` (`category='personal_pathological'`, `icd10_code`) | ⚠️ scribe-ul nu scrie aici |
| Antecedente heredocolaterale (infarct precoce, moarte subită) | — | — | — | `patient_history_item` (`category='family'`); vocabular `family_condition` are deja `fam.infarct_precoce`→I21, `fam.cardiovascular`→I25, `fam.htn`→I10 | ⚠️ |
| Medicație curentă și aderență | — | — | — | `tier2.patient_medication` (`dci`, `dose`, `frequency`, `prescribed_externally`, `status`) | ⚠️ scrisă doar din portal/intake, nu din consultație |
| Alergii — relevante cardiologic: salicilați, AINS, contrast iodat, heparine | — | multiselect cu `safetyType: "allergy"` | nu | `tier2.patient_allergy` (`allergen_code`, `severity`, `reaction_code`) | ✅ prin formular de declarație, **nu** prin scribe |

**Notă despre „pulled from cumulative".** Spec §8.3 spune că antecedentele se preiau
din dosarul cumulativ. Nu există mecanism de câmp pentru asta și `spine.ts` nu
inventează unul: dosarul ajunge la medic prin *pre-visit brief*
(`getPreVisitBriefForContext`) și prin tab-urile fișei, care citesc direct
`patient_history_item`. Scheletul captează **doar ce e nou**. A cere AI-ului să
reafirme tot istoricul ar duplica un dosar confirmat într-un câmp neconfirmat —
exact direcția pe care poarta de confirmare există ca să o împiedice.

### 3.2 Factori de risc cardiovascular

| Element | Cheie | Tip | Opțiuni / vocabular | Status |
|---|---|---|---|---|
| Factori de risc | `factori_de_risc` | multiselect | `fumat`, `hta`, `diabet`, `dislipidemie`, `obezitate`, `sedentarism`, `istoric_familial` | ✅ |
| Fumat — pachete-an, status activ/fost/pasiv | — | — | `tier1.terminology_item` are `rf.fumat_activ`→Z72.0, `rf.fumat_fost`→Z86.43, `rf.fumat_pasiv`; cantitatea (pachete-an) nu are câmp | 📝 |
| Sedentarism, alimentație, alcool, stres | — | — | `rf.sedentarism`→Z72.3, `rf.alimentatie`→Z72.4, `rf.alcool`→Z72.1, `rf.stres` | ⚠️ vocabular există, scribe nu scrie în `patient_history_item` |
| Circumferință abdominală | — | — | nicio coloană, nici în `visit_vitals` | ❌ |
| Scor de risc (SCORE2 / Framingham) | — | — | intenționat absent — ar fi calcul, nu captare | ❌ *prin design* |

### 3.3 Examen clinic — blocul de cardiologie

Din `starters/specialties.ts:113-229`, spliced în `examen_clinic`:

| Element | Cheie | Tip | Oblig. | Unitate / opțiuni | Status |
|---|---|---|---|---|---|
| TA sistolică | `tensiune_sistolica` | number | **da** | mmHg | ⚠️ ajunge în `value_text` + `value_num`, **nu** în `visit_vitals.systolic_mmhg` |
| TA diastolică | `tensiune_diastolica` | number | **da** | mmHg | ⚠️ idem |
| Frecvență cardiacă | `frecventa_cardiaca` | number | **da** | bpm | ⚠️ idem |
| Ritm | `ritm` | select | nu | `sinusal`, `fibrilatie_atriala`, `flutter_atrial`, `alt_ritm` | ✅ |
| Zgomote cardiace și sufluri | `zgomote_sufluri` | textarea | nu | ai: *„Doar ce este descris explicit la auscultație."* | ✅ |
| Edeme | `edeme` | select | nu | `absente`, `gambiere`, `pana_la_genunchi`, `generalizate` | ✅ |
| Clasă funcțională NYHA (consemnată) | `clasa_functionala_nyha` | select | nu | I–IV | ✅ |
| Clasă funcțională CCS, angină (consemnată) | `clasa_functionala_ccs` | select | nu | I–IV | ✅ |
| ECG — descriere | `ecg` | textarea | nu | ai: *„Traseul ECG așa cum îl descrie medicul. Nu interpreta."* | 📝 |
| Ecocardiografie — descriere, inclusiv FEVS | `ecocardiografie` | textarea | nu | ai: *„Constatările ecografice menționate, inclusiv FEVS dacă e dictată."* | 📝 |
| Status anticoagulare (anticoagulant, indicație, INR) | `status_anticoagulare` | textarea | nu | — | 📝 |
| Semne de alarmă (durere toracică acută, sincopă, dispnee severă) | `semne_de_alarma` | checkbox | nu | `value_json` (ca să nu se confunde `false` cu string gol) | ✅ *fără escaladare — vezi §5* |

**Elemente din practica reală care nu au câmp azi:**

| Element | Observație | Status |
|---|---|---|
| TA la ambele brațe / în ortostatism | relevant pentru HTA și hipotensiune ortostatică | ❌ |
| Greutate, talie, IMC | coloane există în `visit_vitals` (`weight_kg`, `height_cm`, `bmi`) | ⚠️ |
| SpO₂, frecvență respiratorie, temperatură | `spo2_percent`, `resp_rate`, `temperature_c` | ⚠️ |
| Glicemie | `glycemia_mgdl` | ⚠️ |
| Jugulare turgescente, reflux hepatojugular, hepatomegalie de stază, raluri de stază | termeni **există** în keyterms STT, dar nu au câmp propriu | 📝 în `zgomote_sufluri`/`examen_obiectiv` |
| Pulsuri periferice, index gleznă-braț, sufluri carotidiene | — | ❌ |
| Intervale ECG (PR, QRS, QTc), ax, hipertrofie, blocuri | doar text liber în `ecg` | 📝 |
| FEVS ca **număr** (pentru trend) | doar text liber în `ecocardiografie` | 📝 |

### 3.4 Investigații

| Element | Cheie / tabel | Status |
|---|---|---|
| Investigații efectuate | `investigatii_efectuate` (textarea) | ✅ text liber |
| Investigații recomandate | `investigatii_recomandate` (textarea) | ✅ text liber |
| Comandă structurată de investigație — cu `lab_test_ref`, `imaging_code`, `cnas_code`, `cnas_tariff`, `urgency` | `tier2.investigation_order` | ⚠️ **fără writer** |
| Rezultate de laborator | `tier2.lab_results` (`test_name`, `value_text`, `unit`, `reference_range`, `collected_at`) | ✅ prin pipeline-ul de documente de laborator, nu prin scribe |

Panelul uzual de cardiologie, de recunoscut în transcriere (toate prezente în
keyterms STT): colesterol total, LDL, HDL, trigliceride, glicemie à jeun,
hemoglobină glicozilată, creatinină serică, rată de filtrare glomerulară,
potasemie, natremie, NT-proBNP, troponină, INR, D-dimeri, hemoleucogramă, TSH.
Explorări: ECG, ecocardiografie transtoracică/transesofagiană, Holter ECG, Holter
tensional, test de efort, coronarografie, angio-CT coronarian, RMN cardiac,
ecografie Doppler, indice gleznă-braț, scintigrafie miocardică.

### 3.5 Diagnostic și plan

| Element | Cheie / tabel | Tip | Status |
|---|---|---|---|
| Diagnostic | `diagnostic` | text, `safetyType: "icd10"`, **obligatoriu** | ✅ |
| Cod ICD-10 validat | `tier2.visit_diagnosis` (`icd10_code` re-validat contra `tier1.icd10_codes`, `icd10_label` snapshot) | — | ✅ scris la confirmarea notei |
| Rang: principal vs secundar | `visit_diagnosis.rank` (`CHECK IN ('principal','secondary')`, unic parțial pe `(visit_id) WHERE rank='principal'`) | — | ⚠️ nu se alege; primul devine principal implicit |
| Certitudine: suspiciune vs confirmat | `visit_diagnosis.certainty` (`CHECK IN ('suspected','confirmed')`) | — | ⚠️ **nicio cale de cod nu o scrie** |
| Plan terapeutic | `plan_terapeutic` | textarea | ✅ |
| Tratament — linii structurate | `tratament` | textarea, `safetyType: "medication"` | ✅ |
| Rețetă | `tier2.prescriptions` + `prescription_line` | — | ✅ |
| Rețetă compensată CNAS | `prescriptions.kind` | — | ⚠️ rămâne mereu `'simple'`, intenționat (un `kind` greșit raportează greșit la CNAS) |
| Recomandări și regim de viață | `recomandari` | textarea | ✅ *(template pilot)* |
| Ținte terapeutice (TA <130/80, LDL <55 mg/dL etc.) | — | — | 📝 în `plan_terapeutic` |
| Urmărire | `urmarire` | textarea | ✅ |
| Data următorului control | `data_control` | date → `value_date` | ✅ *(template pilot)* |

**Linia de prescripție** — `tier2.prescription_line`, ce poate purta fiecare
medicament: `cim_code` (NULL = necodificat, vizibil ca atare, niciodată
auto-mapat), `commercial_name`, `dci`, `dose`, `frequency`, `duration_text`
(**autoritativ**), `duration_days` (derivat — „la nevoie" nu încape într-un
întreg), `quantity`, `route`, `sublist`, `reference_price`, `retail_price`,
`copay_percent`, `price_as_of`. Nomenclatorul are **5.947 de medicamente cu ATC
„C"** (cardiovascular) din 32.043 total.

### 3.6 Documente emise

| Document | Tabel | Status |
|---|---|---|
| Scrisoare medicală / trimitere | `tier2.referral_letters` (`kind`, `target_specialty_code`, `diagnosis_codes[]`, `requested_items` jsonb, `question_asked`, `is_cnas_form`, `cnas_series`/`cnas_number`, `valid_until`) | ✅ |
| Concediu medical, aviz de aptitudine, aviz sportiv, scutire, atestat, dosar de handicap | `tier2.medical_certificate` (`kind`, `series`, `number`, `icd10_code` — **obligatoriu din `visit_diagnosis`, niciodată text liber**, `start_date`, `end_date`, `days_count`, `benefit_code`) | ✅ |
| Rezumat pentru pacient | `tier2.visit_summaries` | ✅ generat **strict** din nota confirmată |

---

## 4. Unde aterizează valoarea, în funcție de tip

Codecul din `src/features/scribe/server/note-fields.ts:50-111`. Un câmp folosește
**exact una** din cele cinci coloane:

| Tip câmp | Coloană | Observație |
|---|---|---|
| `null` / neconsemnat | toate null | „nu s-a răspuns" ≠ `""` ≠ `0` |
| `date` cu ISO valid | `value_date` | un string care arată ca o dată într-un câmp `text` rămâne în `value_text` |
| `number` | `value_text` **autoritativ** + `value_num` **derivat** | `„36,6"` păstrează virgula românească, `value_num = 36.6`; `„aprox. 120"` → `value_num: null`, textul se păstrează; `„120.0"` păstrează zeroul final |
| `text`, `textarea`, `select`, `scale` | `value_text` | |
| `checkbox` | `value_json` | ca `false` să nu se confunde cu string gol |
| `multiselect`, linii de medicație, selecții ICD-10 | `value_json` | `line_statuses` ține starea de revizuire per linie, în aceeași ordine |

**Numerele sunt string-uri, deliberat.** `value_num` există doar ca un trend de
vitale sau o serie numerică să fie o interogare, nu o plimbare prin jsonb.
`decodeValue` nu îl citește niciodată. Nimic nu are dreptul să trateze `value_num`
ca fiind dosarul.

---

## 5. Ce NU se extrage automat, prin design

- **Alergiile.** `safetyType: "allergy"` se completează din catalog, de om. AI-ul nu
  propune alergii — o alergie inventată e o vătămare, nu o greșeală de redactare.
- **Codurile ICD-10.** AI-ul propune doar termeni de căutare în română. Un câmp
  `icd10` care încă ține string-uri brute de la AI **nu se poate confirma**:
  *„Alegeți diagnosticul din nomenclatorul ICD-10 — termenii propuși de AI nu se pot
  confirma direct."*
- **Medicația, în bloc.** Fiecare linie se confirmă individual:
  *„Confirmați fiecare medicament individual."*
- **Scorurile și clasele funcționale.** Se consemnează ce a stabilit medicul. Nimic
  nu derivă NYHA, CCS, IMC-categorie sau risc cardiovascular.
- **Istoricul deja cunoscut.** Vezi nota din §3.1.
- **`semne_de_alarma` nu escaladează.** Câmpul există, dar eticheta
  `safetyType: "red_flag"` a fost **scoasă** intenționat
  (`starters/cardiology.ts:90-93`): promitea o escaladare către medic pe care
  runtime-ul nu o implementa, și fusese livrată fiecărei practici care adopta
  template-ul. Rămâne un checkbox onest până la re-etichetare.

Peste toate acestea stă poarta de confirmare: un câmp obligatoriu e rezolvat doar
printr-o valoare **non-null** confirmată sau editată, fiecare linie de medicație are
nevoie de propriul `lineStatuses[i] !== "pending"`, iar `confirm.ts` re-verifică
totul sub lock pe rândul din `note_drafts` — nu se are încredere în client.

---

## 6. Gap-uri, în ordinea importanței pentru cardiologie

1. **`visit_vitals` nescris și necitit de aplicație.** TA, AV, greutate, IMC,
   glicemie stau în `visit_note_field` ca text. Consecința clinică directă: **nu
   există curbă de tensiune per pacient**, deși indexul
   `(patient_id, measured_at DESC)` a fost creat exact pentru ea. Pentru un cabinet de cardiologie aceasta e lipsa cu cel
   mai mare cost. Proiecția la confirmarea notei (`tensiune_sistolica` →
   `systolic_mmhg` etc.) e o schimbare mică și bine delimitată.
2. **`investigation_order` fără writer.** Fără el nu există codificare CNAS a
   recomandărilor, nici urmărirea „am cerut / a venit rezultatul".
3. **`visit_diagnosis.certainty` nescris și `rank` neales.** În cardiologie
   distincția suspiciune/confirmat contează (ex. „angină instabilă — de confirmat
   coronarografic"), iar diagnosticul principal decide raportarea.
4. **Template-ul activ e demo-ul de 5 câmpuri.** Nota de cardiologie bogată există
   în cod dar aterizează ca draft. Până la publicare, extracția nu are ce să umple:
   nu se poate extrage ce nu e în schema pinată.
5. **FEVS și intervalele ECG doar ca text liber.** Două câmpuri `number`
   (`fevs_procent`, `qtc_ms`) ar face posibile trenduri; azi nu sunt interogabile.
6. **Nu există tip de câmp pentru atașamente.** Traseele ECG și imaginile ajung în
   dosar prin calea de upload de documente. Deliberat nu există un câmp text
   „fotografii" care s-ar preface că e atașament.
7. **Fără câmpuri condiționale.** „Dacă fibrilație atrială → scor CHA₂DS₂-VASc" nu se
   poate exprima ca formular.
8. **`patient_medication` și `prescription_line` nu se proiectează una în alta.**
   Ce prescrii nu devine automat medicație curentă în dosar.

---

## 7. Recomandare

Pentru ca o consultație de cardiologie să populeze fișa complet, în ordinea
efortului crescător:

1. **Publică nota de cardiologie compusă** (schelet §8.3 + bloc `CARDIOLOGY`,
   19 câmpuri) în locul demo-ului de 5. Zero cod — adopție de starter. ⚠️ Nota din
   `specialties.ts:18-24` cere explicit **revizuire de către un clinician înainte de
   adopție** (input deschis I-9 din audit).
2. **Proiectează vitalele în `visit_vitals`** la confirmarea notei. Deblochează
   trendul de TA.
3. **Scrie `rank` și `certainty`** în `visit_diagnosis` din suprafața de revizuire.
4. Adaugă `fevs_procent` și intervalele ECG ca `number`, pentru trend.
5. Dă un writer lui `investigation_order`, legat de codurile CNAS.

Adăugarea de câmpuri e ieftină; ce costă e ca un câmp să existe fără ca cineva să
scrie în el — forma de eșec pe care §6 o inventariază.

---

## Anexă — nomenclatoare deja populate

| Nomenclator | Volum | Relevanță cardiologică |
|---|---|---|
| `tier1.icd10_codes` | 12.573 coduri, **470 în capitolul I** | `db/seeds/icd10-starter.csv` e dominat de cardiologie: 28 din 40 de rânduri sunt `I*` |
| `tier1.medicines` | 32.043, **5.947 cu ATC „C"** | cu prețuri, sublistă, compensare |
| `terminology_item / condition` | 51 | `cond.htn`→I10, `cond.dislipidemie`→E78, `cond.fibrilatie_atriala`→I48, `cond.insuficienta_cardiaca`→I50, `cond.cardiopatie_ischemica`→I25, `cond.apnee_somn`→G47.3, `cond.brc`→N18 |
| `terminology_item / family_condition` | 22 | `fam.infarct_precoce`→I21, `fam.cardiovascular`→I25, `fam.htn`→I10, `fam.avc`→I64 |
| `terminology_item / risk_factor` | 15 | `rf.fumat_activ`→Z72.0, `rf.fumat_fost`→Z86.43, `rf.sedentarism`→Z72.3, `rf.obezitate` |
| `terminology_item / allergen` | 35 | `alg.salicilati`, `alg.ains`, `alg.contrast_iodat`, `alg.heparine` |
| `CARDIOLOGY_KEYTERMS_RO` | ~215 termeni | trimiși la ElevenLabs Scribe ca `keyterms`, în șase grupe: diagnostice, simptome, măsurători, explorări, medicație, posologie |

⚠️ Capcană de recunoaștere: **niciun nomenclator nu poartă forma vorbită**.
`icd10_codes` stochează etichete **fără diacritice**, iar `medicines.dci` e nominativ
latin („ATORVASTATINUM"), nu ce spune medicul („atorvastatină") — zero din șase
denumiri curate se potrivesc. De asta lista de keyterms e scrisă de mână și de asta
contează.
