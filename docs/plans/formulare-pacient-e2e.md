# Formularele pacientului, cap-coadă: email, link, chioșc, bază de date, profil, vizită

> **Stare (2 noiembrie 2026):** livrat — `59a1244`, `96b5dbd`, `ddb4b3a`, `0cab982`, `db53473`, `fa78b38`, `071b6ef`.

Data: 2026-10-22.
Worktree: `../neuralmed-formulare-emailuri`, ramura `feat/formulare-emailuri`.

## Ce vrea utilizatorul

1. Emailuri cu brand (skill-ul `email-template`) pentru linkurile de formulare:
   - cele trei consimțăminte: contact, înregistrare, prelucrare date;
   - formularul de pre-consultație, care diferă de la un cabinet la altul.
2. Linkurile duc la ecrane de completare reale. Butonul „Trimite” sau „Sunt de acord” e activ **doar** când tot ce e obligatoriu e completat.
3. Aceeași cale funcționează și la cabinet, pe chioșc (tableta), dacă pacientul nu a completat online. Pentru fiecare pacient există un **cod QR** pe care tableta îl citește ca să deschidă formularele lui.
4. Fluxul cap-coadă se vede pe **demo** și pe **aplicația de bază**:
   - pacientul nou e creat de recepție (om sau AI);
   - pleacă emailurile;
   - baza de date și **profilul pacientului** arată ce a completat;
   - pre-consultația completată e marcată și apare **în datele vizitei**.

## Ce există azi

Hărțile complete, cu fișiere și linii, sunt în cele trei rapoarte de explorare din conversație. Pe scurt:

### Două sisteme de formulare în paralel

- **Sistemul B, cel bun:** `form_assignment` + `patient_invitation`, link `/f/<token>`.
  - Se creează la **orice** programare (`assignForAppointment`) și se trimite prin cron, la 15 minute (`send-invitations`).
  - Un singur link per programare deschide **toate** formularele datorate (consimțăminte + chestionare).
  - La trimitere scrie în `consents` și `intake_responses` și marchează `form_assignment` ca `completed`.
- **Sistemul A, vechi:** `intake_tokens`, link `/intake/<token>`.
  - Există doar în confirmarea WhatsApp sau vocală a agentului și conține un singur chestionar.
  - Nu închide nimic în sistemul B.

### Consimțămintele

Starterele sunt `consent_gdpr_contact`, `consent_gdpr_health_data` și `consent_audio_recording`.

- Toate bifele au `legalCore`.
- Contactul are o bifă **opțională**: follow-up.
- **Înregistrarea audio e `in_office_only`** (Legea 46/2003):
  - nu apare pe linkul `/f`;
  - se poate completa doar pe chioșc.

### Validarea

Câmpurile obligatorii sunt deja verificate de zod, în browser la trimitere și pe server.

- Butonul nu e niciodată dezactivat; erorile apar abia după apăsare.
- Bifele nu declanșează `onBlur`, deci nu arată eroarea înainte de trimitere.
- Toate suprafețele folosesc același `FormRenderer`: `/f`, `/intake`, chioșcul.

### Emailul de invitație

E doar text, fără frame. Subiect: „X — formulare înainte de consultație”. Regulă: **niciun conținut clinic în mesaj**.

### Demo

Trimiterea e blocată în trei straturi:

- cheile lipsesc;
- `sendViaResend` simulează succes;
- garda de `fetch` blochează `api.resend.com`.

În plus, `send-invitations` nu e înregistrat în Inngest pe demo. Pacienții seed au adrese `@example.com`.

### Defecte găsite

| # | Defect | Efect |
|---|---|---|
| G1 | Vizita citește `intake_responses ... LIMIT 1` | Ca „chestionar pre-consultație” poate apărea răspunsul la un **consimțământ**; se vede un singur formular. |
| G2 | Chestionarul apare doar în timpul înregistrării | Lipsește la revizuire, în nota manuală și la vizitele nelegate de programare. |
| G3 | Consimțământul dat la recepție (`grantConsent`) nu închide `form_assignment` | Aproape toți pacienții rămân „La cabinet ▲”. |
| G4 | Trimiterea pe `/intake` vechi nu închide asignarea | Pacientul primește și invitația pentru același formular. |
| G5 | Două linkuri la o programare prin agent; linkul vechi dispare când șablonul WhatsApp e configurat | Confuzie; link pierdut. |
| G6 | Motorul supra-asignează | „Pacient nou” = fără cont Clerk; R6 se adaugă mereu; R7 dublează consimțământul. |
| G7 | Chestionarul **construit de cabinet** (fără `sourceStarterKey`) nu e asignat niciodată prin invitații | Pre-consultația „specifică cabinetului” nu ajunge pe `/f`. |
| G8 | Linkul listează formularele pacientului din **toate** programările | Același formular poate apărea de două ori. |
| G9 | Anularea nu revocă invitația, iar cron-ul nu verifică statusul programării | Pleacă invitații pentru programări anulate. |
| G10 | Profilul nu are secțiune de formulare; „gata de vizită” e vizibil doar pe dashboard, pe care recepția nu îl poate deschide | Recepția nu vede ce lipsește. |
| G11 | Schema Drizzle pentru `intake_responses` e în urma migrării 0075 | Risc la cod nou. |

## Decizii pe care le iau eu, cu motivul

- **Un singur email per programare,** care **listează** formularele de completat și are **un singur buton**. Trimiterea are deja un link care deschide toate formularele. Patru emailuri separate, cu același link, ar arăta a spam, iar pacientul nu ar ști cu care să înceapă.
  - Conținutul emailului se adaptează după ce conține invitația:
    - doar consimțăminte;
    - doar pre-consultație;
    - ambele.
  - Fiecare consimțământ are numele și o frază scurtă despre ce acoperă, fără nimic clinic.
  - Consimțământul de înregistrare apare într-o notă separată: „Se semnează la cabinet, înainte de consultație”, fără link, cum cere legea.
  - Șabloanele sunt două, plus variantele de mai sus:
    - **Invitația la formulare;**
    - **Mementoul**, dacă nu s-au completat cu 24 de ore înainte.
- **Pre-consultația cabinetului merge prin același link.** Regula pe tipul de vizită asignează direct `intake_template_id` al cabinetului, nu doar starterul. Linkul vechi `/intake` nu se mai trimite; vechile linkuri rămân valabile până expiră.
- **Chioșcul și linkul au aceleași ecrane și aceeași validare.** Diferențe:
  - chioșcul permite și consimțământul de înregistrare, fiind la cabinet;
  - marcajul în baza de date e `channel = kiosk`, respectiv `link`.

## Plan, pe pași

Fiecare pas e livrabil separat, cu teste. Ordinea urmează prioritatea cerută: emailuri, ecrane, date, demo.

### Pas 1. Validarea care blochează butonul (mic, toate suprafețele)

- În `FormRenderer`:
  - `mode: "onChange"`;
  - butonul primește `disabled={disabled || isSubmitting || !isValid}`;
  - sub buton apare textul „Completați câmpurile marcate cu * ca să continuați”.
- În `CheckRow`, bifa apelează și `onBlur`. Eroarea pe câmp apare după prima atingere, nu la încărcare.
- Testele (a11y/jsdom) verifică:
  - consimțământul are butonul inactiv până se bifează toate bifele obligatorii;
  - bifa opțională de follow-up nu blochează butonul;
  - același comportament pe `/f`, `/intake` și pe chioșc.
- Serverul rămâne autoritatea; validarea zod de acolo nu se schimbă.

### Pas 2. Emailurile (skill `email-template`)

1. **Textul îl stabilim împreună înainte de cod.** Ciorna e în secțiunea „Ciorna textelor” de mai jos.
2. `src/features/onboarding/email.ts` conține:
   - `formInvitationEmail({ practiceName, patientName?, forms, inOffice, link, appointment?, expiresAt, assetBase })`;
   - `formReminderEmail(...)`;
   - ambele construite pe `brandedEmail`, cu geamăn text;
   - toate valorile scrise de oameni trec prin `escapeHtml`.
3. Testele, după modelul `demo-email.test.ts`, verifică:
   - subiectul;
   - textul cheie;
   - `href`-ul butonului;
   - URL-urile absolute ale imaginilor;
   - escape-ul valorilor;
   - variantele (doar consimțăminte, doar chestionar, ambele, cu sau fără notă de cabinet).
4. **Previzualizare:** randez HTML-ul în scratchpad, fac capturi pentru fiecare variantă și ți le trimit pe email dacă vrei.
5. **Abia după aprobare** `sendInvitation` și mementoul T-24 trec pe noile șabloane.
   - Fallback-ul pe email al mementoului din webhook-ul de status primește același frame.
   - WhatsApp-ul rămâne text scurt, pe șablonul aprobat de Meta.

### Pas 3. Ecranele la care duc linkurile

- `/f/<token>`:
  - listează **doar formularele programării** din invitație (G8);
  - păstrează ordinea: consimțăminte întâi, apoi chestionarele;
  - pentru consimțământul de înregistrare apare un rând informativ, „Se semnează la cabinet”;
  - la final apare un ecran „Mulțumim” care spune ce s-a trimis și ce mai rămâne la cabinet.
- Pre-consultația cabinetului (G7): regula `visit_type` asignează `intake_template_id` direct când șablonul nu are `sourceStarterKey`.
- Sistemul A se oprește (G4, G5):
  - confirmarea de programare nu mai pune linkul `/intake`;
  - mementoul T-24 folosește doar invitația;
  - `submitIntake` închide asignarea potrivită, pentru vechile linkuri încă valabile.
- Motorul nu mai supra-asignează (G6). „Pacient nou” înseamnă: fără vizite și fără programări efectuate anterior la cabinet, nu „fără cont”. R6 rămâne oprit cât timp nu există dată de reîmprospătare. R7 nu mai dublează consimțământul.

### Pas 3b. Chestionarul standard de pre-consultație (Platformă → Șabloane, activ în toate cabinetele)

**Cerința:** chestionarul completează direct fișa pacientului:
- Date de identificare și asigurare;
- Alergii;
- Antecedente.

**Ce există deja:**
- Legăturile câmp → fișă (`record-targets.ts`) pentru sex, cetățenie, act, adresă, medic de familie, asigurat, casă, categorie și scutire.
- Antecedentele: personale patologice, heredo-colaterale, chirurgicale, fiziologice, factori de risc, imunizări.
- Medicația și suplimentele.
- Alergiile, prin tipul de siguranță `allergy`.
- Tot ce trimite pacientul intră ca **declarație neconfirmată** sau **propunere de modificare**. Medicul sau recepția confirmă din blocul „De la pacient”. Nimic nu devine automat dată confirmată, regulă din §10.3 pe care o păstrăm.

**Ce lipsește și adaug:**
- **Valabilitatea asigurării:** ținte noi `insurance.valid_from` și `insurance.valid_to`, câmp de tip dată. Tabelul `patient_insurance` are deja coloanele.
- **Adresa structurată:** ținte separate pentru stradă și număr, localitate și județ. Fișa le are separat (`address_line`, `address_city`, `address_county`).
- **Câmpuri condiționate:** `showWhen`, de exemplu „Casa”, „Categoria” și „Valabilitatea” apar și sunt obligatorii **doar dacă** „Sunteți asigurat?” = Da. Un câmp ascuns nu e obligatoriu. Schema nu are azi condiții; e o extensie mică, folosită de renderer, de validator (client și server) și de builder.
- **Categoria de asigurat:** listă cu toate opțiunile din **nomenclatorul CNAS de categorii de asigurați**. Valoarea salvată e codul CNAS, ca să se potrivească cu verificarea în SIUI (`getInsured`).
  - **Ce am verificat (2026-10-22).** Sursa e nomenclatorul SIUI oficial, `NomenclatoareMF_20261001.xml` (`<PersonCategories>`, 104 categorii), distribuit de CASMB (https://www.casmb.ro/casmb_nomenclatoare_siui).
    - Codurile sunt **numerice**, de exemplu `3` = salariați, `1` = copil sub 18 ani, `314` = pensionari, `22` = femei însărcinate sau lăuze.
    - Fiecare cod are un `personState` (SAL, PENS, COPIL, ELEV, GRAV, HAND, PNS, SOM, PLDIR…), plus `validFrom`, `validTo` și limite de vârstă.
    - Codul `ANGAJAT` din simulator nu există.
  - **Lista din formular:**
    - doar categoriile **în vigoare**;
    - **grupate pe `personState`**, cu etichete scurtate (textele oficiale sunt formulări juridice lungi);
    - **se scot codurile expirate**: coasigurat 9 (din 2025-08-31), vechile coduri de pensionar 4, 5, 214 și altele (înlocuite de 314 și 315), PNS 23, codurile Ucraina 425 și 426.
  - **Datele intră în repo** ca nomenclator versionat (cod, `personState`, etichetă oficială, etichetă scurtă, valabilitate), cu sursa și data fișierului. Așa îl putem actualiza când CNAS publică altul.
  - **De verificat la integrarea SIUI:** că `category@code` din `getInsured` este codul numeric, nu `personState`. Formularul salvează oricum codul numeric.
  - Lista extrasă se află în scratchpad: `nom/pc.txt`.
  - Contextul legal e în nota CNAS despre Legea 141/2025 și în Legea 95/2006, art. 224–225.

**Conținutul chestionarului** (* = obligatoriu):

1. **Motivul vizitei***.
2. **Date de identificare:**
   - Sex* (Masculin / Feminin);
   - Cetățenie* (listă, implicit „Română”);
   - Tip act de identitate* (CI / Pașaport / Alt document);
   - Serie și număr*;
   - Adresă: stradă și număr*, localitate*, județ* (listă);
   - Medic de familie.
3. **Asigurare:**
   - Sunteți asigurat?* (Da / Nu);
   - dacă Da: Casa de asigurări* (listă CJAS), Categorie* (nomenclator CNAS), Valabil de la* și până la*;
   - Scutire de coplată (opțional).
4. **Alergii:**
   - Aveți alergii cunoscute?* (Da / Nu / Nu știu);
   - dacă Da: lista de alergeni (tipul `allergy`), cu reacția.
5. **Antecedente:**
   - personale patologice (catalog);
   - heredo-colaterale (catalog);
   - intervenții chirurgicale;
   - factori de risc (catalog);
   - imunizări;
   - antecedente fiziologice.
6. **Medicație curentă și suplimente.**

**Activ în toate cabinetele:**
- Șablonul de platformă primește un câmp nou, `applies_to_all` (migrare mică). Când e bifat, fiecare cabinet care nu are propria variantă primește automat o copie **publicată**:
  - la bifare;
  - la crearea unui cabinet nou;
  - la fiecare versiune nouă publicată de platformă.
- Un cabinet care și-a modificat varianta nu e suprascris. Vede doar „Există o versiune nouă a platformei” și o poate prelua.
- Chestionarul cabinetului (pre-consultația specifică) rămâne posibil: tipul de vizită poate indica alt chestionar. Cel standard e implicit.
- Chestionarul înlocuiește `intake_generic` ca formular de prima vizită.

### Pas 4. Baza de date și profilul

- **Consimțământul dat la recepție închide asignarea** (G3):
  - `grantConsent` marchează `form_assignment` cu `completed`, `channel = staff_assisted` și `completed_by = staff`;
  - la consimțăminte, regula din DB interzice `staff_assisted`, așa că asta se face doar pentru consimțăminte **verbale sau pe hârtie**; aici am nevoie de decizia ta, vezi întrebările;
  - completează `legal_basis` și `document_version` ca la link.
- **Anularea** revocă invitația, iar cron-ul sare peste programările anulate (G9). **Reprogramarea** mută `due_at`.
- **Profilul pacientului primește secțiunea „Formulare”,** pentru staff. Pe fiecare programare viitoare sau recentă arată:
  - fiecare formular, cu status: de completat, completat online, completat la cabinet sau renunțat;
  - data și canalul completării;
  - invitația: trimisă, deschisă sau completată, plus pe ce canal a plecat;
  - butoanele „Retrimite linkul”, „Arată codul QR” și „Predă tableta”.
  - Răspunsurile la chestionar le vede doar medicul, cum e azi.
- **„Gata de vizită” devine vizibil și pentru recepție** (G10): o insignă pe programare în calendar și în lista zilei de la `/appointments`.

### Pas 5. Vizita

- `getDraftForContext` citește **chestionarele**, nu consimțămintele (G1). Când sunt mai multe, le arată pe toate: întâi cel al cabinetului, apoi cel generic.
- `PreVisitPanel` e vizibil și la revizuire, și în nota manuală (G2).
- Ce anume trimitem din chestionar în ciorna AI decidem separat, cu medicul. Nu intră în acest plan.

### Pas 6. Un singur mecanism de acces: link, QR în email, QR la cabinet, chioșc

**Principiul:** un singur tip de **cheie de acces** la formularele unei programări, mai multe moduri de a o prezenta. Orice scenariu nou devine o cheie nouă cu alt scop și altă durată, nu un flux nou.

**Tabelul nou `tier2.form_access_key`:**
- **Legătura:** cheia aparține invitației, deci pacientului și programării.
- **Câmpuri:** `purpose`, `expires_at`, `used_at`, `revoked_at`, plus hash-ul cheii; cheia propriu-zisă nu se stochează.
- **Scopuri:**
  - `message` (email sau WhatsApp): valabilă cât invitația, 14 zile;
  - `screen` (QR afișat la recepție): **10 minute, o singură folosire**.
- **Mai multe chei pe aceeași invitație.** Retrimiterea emailului nu mai omoară codul de pe ecran, și invers. Azi fiecare retrimitere rotește singurul token.

**Formatul e același peste tot:** URL-ul `/f/<cheie>`. Același URL e linkul din email și conținutul oricărui QR.

| Scenariu | Ce vede sau scanează cineva | Ce se deschide |
|---|---|---|
| Pacientul deschide emailul sau WhatsApp-ul pe telefon | Butonul sau linkul | `/f` pe telefonul lui. Fără consimțământul de înregistrare: nu e la cabinet. |
| Pacientul vine la cabinet cu emailul deschis pe telefon | **Codul QR din email**, scanat de tabletă | Pe tabletă: **sesiunea de chioșc** a pacientului, cu toate formularele, **inclusiv** consimțământul de înregistrare. |
| Pacientul nu are emailul, sau e pacient nou venit direct | Recepția apasă în **dialogul programării** **„Arată codul QR”**; se deschide un dialog cu un QR `screen`, valabil 10 minute | Tableta scanează și deschide sesiunea de chioșc a pacientului. |
| Recepția nu vrea QR | **„Predă tableta”**, ca azi | Aceeași sesiune de chioșc. |
| Pacientul scanează QR-ul de pe ecranul recepției cu telefonul lui | Codul `screen` | `/f` pe telefon. Scopul `screen` e acceptat și pe telefon. |

**Cum distinge tableta scenariile:**
- Chioșcul are butonul **„Scanează codul”**:
  - folosește camera, prin `BarcodeDetector`, cu bibliotecă de rezervă pentru tabletele fără el;
  - trimite cheia la server, nu deschide URL-ul.
- Serverul verifică trei lucruri:
  - cheia e validă;
  - **cabinetul cheii e cabinetul tabletei împerecheate**;
  - pacientul are formulare de completat.
- Abia apoi deschide **aceeași sesiune ca „Predă tableta”** (`openSession`). Același cod, aceleași ecrane, aceeași validare. Marcajul în baza de date e `channel = kiosk`.
- O tabletă a altui cabinet primește „Cod necunoscut”. Nu se scurge nimic.

**QR-ul din email:**
- e o imagine PNG generată pe server și atașată **inline (CID)** prin Resend;
- Gmail nu afișează SVG sau `data:`, iar un URL public de imagine ar expune cheia în logurile serverelor de imagini;
- sub el scrie „La cabinet, arătați acest cod la recepție: tableta îl scanează și deschide formularele”.

**Mementoul pe email (T-24 h)** se leagă tot aici, după cheile multiple. Azi fiecare trimitere rotește singurul token. Un memento pe WhatsApp urmat de unul pe email ar invalida primul link.

**Scalabil:** orice scenariu nou e o cheie cu alt scop, fără alt flux. Exemple:
- SMS;
- o retrimitere manuală din profil;
- un QR tipărit pe programarea de hârtie;
- un portal cu cont.

Ecranele, validarea și scrierea în baza de date rămân aceleași. Diferă doar dacă sesiunea e „la distanță” (`/f`) sau „la cabinet” (chioșc). Doar asta decide accesul la consimțământul de înregistrare.

### Pas 7. Demo cap-coadă

Pe demo se trimit **emailuri reale**, ca prospectul să vadă tot fluxul. WhatsApp și SMS rămân blocate (demo nu are expeditor WhatsApp). Măsuri de siguranță, fără listă fixă de adrese:

- **Adresele seed nu primesc nimic:** `@example.com` și orice domeniu nerutabil sunt sărite.
- **Fiecare email de pe demo e marcat:** subiectul începe cu „[Demo]”, iar în subsol scrie „Mesaj din cabinetul demo NeuralMed — date fictive”.
- **Plafon per cabinet demo:** cel mult 20 de emailuri pe zi. Opresc astfel folosirea demo-ului ca să trimită spam în numele nostru.
- `send-invitations` se înregistrează pe demo, iar garda de `fetch` permite `api.resend.com` doar pentru acest expeditor.
- **Testul `demo-mode`** se actualizează: mesajele WhatsApp, facturile și rapoartele rămân interzise; doar invitațiile pe email sunt permise.
- **Pentru test,** pe demo întârzierea „după înregistrare” e 0, ca linkul să plece la primul tur al cron-ului (≤ 15 minute). Pe un cabinet real rămâne setarea cabinetului.
- **Cheia Resend** pentru demo o adaugi tu în Vercel (proiectul `neuralmed-demo`); eu nu văd valorile secrete.

### Pas 8. Documentație și verificare cap-coadă

- **Documentația:** `agentul-telefonic`, `trimiterea-formularelor`, `receptie-ai` și o pagină nouă despre profilul „Formulare” și codul QR.
- **Verificarea manuală pe demo:**
  1. sun la 0373 804 011 cu un pacient nou;
  2. emailul ajunge;
  3. completez consimțămintele și chestionarul;
  4. profilul arată statusurile;
  5. pe chioșc scanez QR-ul pentru consimțământul de înregistrare;
  6. pornesc vizita și chestionarul apare în panou.
- **Același drum pe producție,** cu cabinetul de test și adresa ta.

## Ciorna textelor (de aprobat înainte de cod)

**Invitația la formulare**

- Subiect: `Cabinet Exemplu: formulare de completat înainte de programarea din 23 octombrie`.
- Preheader: `Durează câteva minute. Le puteți completa de pe telefon.`
- Tag în antet: numele cabinetului.
- Eyebrow: `Înainte de consultație`.
- Titlu: `Bună ziua, {Prenume Nume}`.
- Intro: `{Cabinet} vă roagă să completați câteva formulare înainte de programarea de {joi, 23 octombrie, ora 14:00}. Durează câteva minute și ne ajută să vă primim mai repede.`
- Lista numerotată 01, 02, 03:
  - `Consimțământ contact` — cum vă putem contacta pentru programări și reamintiri.
  - `Consimțământ prelucrare date` — acordul pentru prelucrarea datelor de sănătate, cerut de lege.
  - `Chestionar de pre-consultație` — motivul vizitei, tratamente și alergii.
- Butonul: `Completează formularele`. Nota de sub buton: `Link personal · valabil până pe {data}`.
- Codul QR, cu titlul `La cabinet` și textul: `Dacă nu apucați, arătați acest cod la recepție: tableta cabinetului îl scanează și deschide formularele.`
- Notă, doar când e cazul: `Consimțământul pentru înregistrarea audio a consultației se semnează la cabinet, înainte de consultație.`
- Încheiere: semnătura cabinetului (`Cu stimă, {Cabinet}`), nu „Echipa NeuralMed”.
- Subsol:
  - `Butonul nu funcționează? Deschideți formularele de aici.`
  - `Primiți acest e-mail pentru că aveți o programare la {Cabinet}. Linkul este personal: nu îl redirecționați. Dacă nu apucați, formularele se pot completa și la cabinet, înainte de consultație.`

**Mementoul (T-24 h, ce a rămas necompletat)**

- Subiect: `Mâine la {Cabinet}: mai aveți {2} formulare de completat`.
- Același frame, lista arată doar ce a rămas, butonul e același.

**Regula de conținut:** nimic clinic (fără diagnostic sau motiv). Numele formularelor și ora programării sunt permise, pentru că nu sunt date medicale.

## Decizii luate (2026-10-22)

1. **Un singur email** per programare, care listează formularele. Are un buton și un cod QR.
2. Emailul vorbește **în numele cabinetului** („Cu stimă, {Cabinet}”). Frame-ul vizual rămâne NeuralMed.
3. **Pe demo**, emailurile pleacă real, cu toate trei siguranțele:
   - nimic către `@example.com`;
   - „[Demo]” în subiect;
   - cel mult 20 de emailuri pe zi per cabinet.
4. **Consimțămintele se închid pe ambele căi:**
   - pacientul le completează pe link sau pe tabletă;
   - **sau** recepția înregistrează „obținut pe hârtie” sau „obținut verbal”. Formularul se închide, iar baza de date păstrează cine l-a înregistrat și cum. E nevoie de un canal nou, `paper`, permis la consimțăminte, fiindcă regula actuală interzice `staff_assisted`.
5. QR-ul din email e o imagine **inline (CID)**.

## Întrebări pentru tine (au primit răspuns)

1. **Un email care listează formularele** (propunerea mea) sau **câte un email pentru fiecare consimțământ și pentru chestionar**?
2. **Semnătura:** emailul vorbește în numele cabinetului („Cu stimă, Cabinet X”) cu frame-ul NeuralMed, sau „Echipa NeuralMed”?
3. **Demo:** ești de acord cu siguranțele de la pasul 7 (fără `@example.com`, „[Demo]” în subiect, plafon 20 pe zi per cabinet)?
4. **Consimțământul dat la recepție:** regula din bază spune că un consimțământ nu poate fi completat de staff. Se închide formularul când recepția bifează „consimțământ obținut verbal sau pe hârtie”, sau consimțămintele rămân **numai** pe link sau chioșc?
5. **QR-ul din email:** e ok ca imaginea să fie atașată în email (inline)? E varianta care merge în Gmail și Outlook fără să expună linkul altor servere.

## Ordinea livrării

Fiecare pas: teste unitare și de izolare, `tsc`, lint, commit pe main, deploy pe producție și pe demo.

1. Pas 1, validarea.
2. Pas 2, emailurile: întâi previzualizare, apoi conectare după aprobarea ta.
3. Pas 3, ecranele și sistemele unificate.
   - Pas 3b, chestionarul standard: întâi nomenclatorul CNAS și câmpurile condiționate, apoi șablonul de platformă activ în toate cabinetele.
4. Pas 4, datele și profilul.
5. Pas 5, vizita.
6. Pas 6, chioșcul și codul QR.
7. Pas 7, demo-ul. Cheia Resend o adaugi tu.
8. Pas 8, documentația și verificarea cap-coadă.

Migrările necesare, dacă apar (de exemplu tokenul QR), se aplică pe producție și pe demo înainte de deploy, cu acordul tău. Numerele le iau din `git ls-files db/migrations`.
