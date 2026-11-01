# Telemedicina, v1

> **Stare (2 noiembrie 2026):** amânat — etapa 5 din [plan-unic.md](plan-unic.md), fără tichete încă.

Etapa 5 din `docs/plans/plan-unic.md`.
- **Depinde de:** Contul de pacient și portal (etapa 2), Stripe (etapa 4).
- **Decizii:** Q31–Q51 din interviul din 24 oct. 2026.
- **Fapte și surse:** `docs/plans/telemedicina-cercetare.md`.
- **Termeni:** Teleconsultație, Taxa de serviciu, Cont de pacient, Notă de la medic (`GLOSSARY.md`).
- **Următorul pas:** `/to-spec`, apoi `/to-tickets`.

## Ce construim
Cabinetele care vor oferă **Teleconsultații**: video, la o oră programată, în Portalul pacientului. Pacientul plătește cu cardul prin platformă, iar banii ajung direct la Cabinet.

**Livrăm în două faze (Q32):**
- **Faza A, pacienții proprii:** un Cabinet oferă Teleconsultații doar Pacienților lui, care îl văd deja în portal.
- **Faza B, marketplace:** orice Cont de pacient găsește un Cabinet nou. Pornește după avizul juridic (Q51) și după normele de la art. 30¹² (pacientul nou).

**Nu intră în v1:**
- consultația „acum”, cu medic de gardă;
- întrebarea scrisă plătită (Q33 c, vine imediat după v1);
- recenziile;
- înregistrarea apelului;
- Teleconsultațiile CNAS.

## Decizii

### Cabinet și medic (Q34, Q36, Q47)
- Telemedicina e o opțiune pe care Cabinetul o pornește singur, în toate abonamentele.
- Adminul alege ce Medici fac Teleconsultații și ce tipuri de vizită sunt video.
- **Prețul** îl stabilește Cabinetul pe fiecare tip de Teleconsultație (de exemplu „Consultație video cardiologie, 20 min, 250 lei”). Platforma nu fixează și nu influențează prețuri (Codul CMR, art. 41).
- Telemedicina se poate porni doar pentru **Medicii cu o specialitate din cele 49 din HG 1133/2022**.
- Fiecare specialitate are un comutator în Platformă, pentru regulile viitoare de la art. 30¹² (de exemplu „față în față obligatoriu la prima consultație”).

### Bani (Q35, Q44, Q45, Q46)
- **Câștigul platformei e configurabil:** procent, sumă fixă, **Taxă de serviciu** plătită de Pacient, sau zero.
  - Până la avizul juridic, Faza A pornește cu **Taxa de serviciu** (de exemplu 250 lei tariful + 9 lei taxa).
  - Comisionul procentual din tarif (riscul CMR art. 41(2)(f)) rămâne oprit până la aviz.
- **Plata:**
  - **direct charges** pe contul Stripe al Cabinetului, cu `application_fee` pentru platformă;
  - banii nu trec prin NeuralMed;
  - Cabinetul suportă rambursările și disputele.
- **Plata se încasează la programare.** Viramentul către Cabinet se face **manual, după consultație**: după ce trec 24 h fără semnalarea „Nu s-a ținut”.
- **Anulări:**
  - pacientul anulează cu mai mult de 24 h înainte → banii înapoi integral; mai târziu → nimic;
  - pacientul nu intră → nimic;
  - Cabinetul anulează sau medicul nu intră în 15 minute → banii înapoi integral, automat.
- **Factura către pacient:**
  - Cabinetul își conectează contul **SmartBill sau Oblio**, iar factura se emite la plată și ajunge în e-Factura;
  - rezervă: Cabinetul o face singur, iar platforma îi arată ce are de facturat;
  - NeuralMed își facturează separat Taxa de serviciu.

### Pacient (Q37, Q39, Q40, Q48)
- **Înainte de plată**, pacientul vede informațiile obligatorii din HG 1133:
  - medicul și calificarea lui;
  - contactul;
  - tariful și plata;
  - suportul tehnic;
  - limitele telemedicinei și dreptul la consultație la cabinet;
  - datele personale;
  - cum decurge sesiunea.
- Pacientul bifează **consimțământul expres**, păstrat cu dată și oră.
- **Identitatea:**
  - profilul are nume, data nașterii și CNP înainte de prima Teleconsultație;
  - la început, medicul confirmă identitatea („am verificat actul”).
- **Intrarea în apel:**
  - memento pe email și push cu 10 minute înainte;
  - pacientul intră din portal și face verificarea camerei și a microfonului;
  - așteaptă în **sala de așteptare** până îl primește medicul.
- **Persoana în grijă:** Aparținătorul programează, plătește și intră în apel cu ea.
- **Chat și fișiere:** deschise de la plată până la sfârșitul apelului. Sunt Date clinice și se păstrează în baza noastră.
- **După apel**, documentele (rețetă, scrisoare medicală, recomandări) ajung ca Notă de la medic sau document în Fișa din portal.

### Medic (Q39, Q41, Q48, Q49)
- **Pornirea:** „Începe teleconsultația” din Azi sau din Programări. Apelul se deschide în aplicație, cu **video într-o parte și Fișa în cealaltă** (HG 1133, art. 9(3)).
- **Scribe-ul** ascultă apelul doar cu un **consimțământ separat** al pacientului. Sunetul nu se păstrează.
- **După apel, Fișa primește automat** (HG 1133, art. 10):
  - canalul;
  - data și intervalul;
  - participanții;
  - documentele emise;
  - incidentele tehnice.
- **Butoane pentru situațiile speciale:**
  - **„Transformă în consultație la cabinet”**;
  - **„Mută teleconsultația”**, fără cost;
  - **„Neefectuată din motive tehnice”**, cu banii înapoi integral.
- **Pacientul** poate semnala „Nu s-a ținut” în 24 h, iar platforma decide.

### Video (Q38)
- **Furnizorul:** Whereby Embedded, cu apelul în doi direct între participanți (criptat de la un capăt la altul) și centre de date din SEE.
- **Fără înregistrare.**
- **Înainte de contract**, de confirmat cu Whereby: subprocesatorii, apelul direct și limita de participanți.
- **Pe iPhone:**
  - tot apelul stă pe o singură pagină, fără navigare;
  - permisiunea pentru cameră se cere la fiecare pornire (bug Apple).

### Platformă și marketplace (Q42, Q43, Q50)
- **Pagina „Teleconsultații” din Platformă:**
  - arată plăți, câștigul platformei, rambursări și dispute, pe Cabinet, plus semnalările „Nu s-a ținut”;
  - nu arată nicio Dată clinică.
- **Faza B, marketplace:**
  - **căutare** după specialitate, prima oră liberă și preț;
  - **profilul Cabinetului**: Medicii cu poză, specialitate, descriere, tipurile de Teleconsultație cu preț și durată, intervale libere;
  - **fără** stele, recenzii, clasamente sau superlative;
  - ordinea implicită e „prima oră liberă”, iar criteriul se afișează (P2B art. 5);
  - datele comerciantului (Cabinetului) sunt afișate (DSA art. 30).

## Pașii

### T1 — Cabinetul se conectează la Stripe
- Cont conectat cu „controller properties”: tabloul Express, KYC făcut de Stripe, MCC 8011 sau 8099.
- **Viramentele sunt manuale** (le pornește platforma după consultație).
- Onboarding-ul pornește din Organizație › Telemedicină; Stripe poate cere licențe, pentru că telemedicina e o activitate restricționată la ei.
- **Webhook Connect separat.** Webhook-ul de abonamente filtrează `mode === "subscription"` (riscul găsit în codul Stripe nelivrat).

### T2 — Setările de telemedicină (Organizație)
- Comutatorul Cabinetului.
- Medicii care fac Teleconsultații: doar cu specialitate HG 1133 și comutatorul specialității pornit.
- Tipurile de Teleconsultație: durată, preț, ce Medic.
- Termenul de anulare (implicit 24 h).
- Conectarea SmartBill sau Oblio.

### T3 — Programarea și plata în portal
- Tipul de Teleconsultație și ora liberă.
- Informațiile obligatorii, consimțământul și profilul complet.
- Plata: tariful plus Taxa de serviciu, cu `application_fee`.
- Programarea se creează la plata reușită, cu Canalul „portal”, de tip Teleconsultație.
- Email de confirmare cu informațiile obligatorii.

### T4 — Apelul
- **Camerele Whereby** se creează pe Teleconsultație, cu linkuri separate pentru medic și pacient, valabile doar în jurul orei.
- **Pacientul** face verificarea camerei și intră în sala de așteptare.
- **Medicul** are video plus Fișa, confirmă identitatea, are chat-ul și fișierele (Supabase Storage).
- **Scribe-ul** pornește doar cu consimțământul separat.

### T5 — După apel
- Jurnalul automat în Fișă; documentele și Nota de la medic ajung în portal.
- Butoanele „Transformă în consultație la cabinet”, „Mută” și „Neefectuată din motive tehnice”.
- Semnalarea „Nu s-a ținut” (24 h).
- Viramentul către Cabinet după 24 h fără semnalare.

### T6 — Anulări și rambursări
- Regulile din Q35, automat.
- Rambursările se fac cu `reverse_transfer`. Taxa de serviciu se întoarce doar când vina e a Cabinetului sau tehnică.

### T7 — Facturi
- La plată se emite factura Cabinetului prin SmartBill sau Oblio, cu e-Factura; rezerva e lista „de facturat”.
- Factura NeuralMed pentru Taxa de serviciu.

### T8 — Platformă
- Pagina „Teleconsultații”.
- Comutatoarele pe specialități.
- Rezolvarea semnalărilor.

### T9 — Faza B, marketplace
- Profilul public al Cabinetului.
- Căutarea și pagina publică de programare (cere Cont de pacient la plată).
- Ordinea afișată și datele comerciantului.
- **Pornește doar** după aviz și după verificarea normelor de la art. 30¹².

### T10 — Demo și documentație
- **În demo:** o Teleconsultație simulată, pe care vizitatorul o vede ca Medic și ca Pacient, fără plată reală (Stripe în modul de test).
- **Documentație:** pagini pentru Cabinet (pornire, Stripe, prețuri, apel) și pentru Pacient (programare, plată, apel, anulare).

## Acțiunile tale (blochează plățile reale, nu construcția)
- **Avizul unui avocat român** pe cele 9 întrebări din `telemedicina-cercetare.md`: forma câștigului (art. 41 CMR), pacienții noi, ANMCS, bonul fiscal la un SRL, TVA pe Taxa de serviciu, rețete și concedii fără CNAS, recenziile, rolul GDPR în marketplace, PSD2. Eventual și un aviz CMR.
- **Un contabil:** facturarea Taxei de serviciu și dacă o poate încasa contul Stripe al Cabinetului în numele NeuralMed.
- **Stripe:** activarea Connect pe contul platformei și verificarea de „activitate restricționată”.
- **Whereby:** contract și DPA, cu cele trei confirmări.
- **DPIA pentru telemedicină** și actualizarea DPA-ului cu Cabinetele: Whereby ca subprocesator; NeuralMed ca operator pentru marketplace.
- **Asigurarea de malpraxis:** de verificat că acoperă actele la distanță (o spunem Cabinetelor în documentație).

## Riscuri
- **Normele de la art. 30¹²** pot restrânge pacienții noi sau unele specialități. Le acoperim cu comutatoarele pe specialități; Faza B poate întârzia.
- **Încasarea Taxei de serviciu** pe contul Cabinetului poate fi problematică fiscal. Dacă avocatul sau contabilul spun nu, trecem la abonament sau sumă fixă, fără schimbări mari, pentru că modelul e configurabil.
- **Camera pe iPhone:** permisiunea cerută de fiecare dată, plus comportamentul în fundal, neverificat. Testăm pe telefoane reale înainte de lansare.
- **Verificarea Stripe** a fiecărui Cabinet poate întârzia activarea.

## Verificare
- Ca la orice livrare: tsc, lint, teste, teste de izolare în CI, verificare pe demo.
- **Plăți:** fluxurile complete în Stripe test mode (plată, anulare la timp și târzie, neprezentare, medic absent, „Nu s-a ținut”, dispută), plus webhook-urile pe demo.
- **Apel:** pe un iPhone și un Android reale, cu aplicația instalată și în browser, plus un desktop pentru medic.
- **Conformitate:** listă de verificare HG 1133 (informațiile dinainte, consimțământul, jurnalul în Fișă), bifată pe demo înainte de prima Teleconsultație reală.
