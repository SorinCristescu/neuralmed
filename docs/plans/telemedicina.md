# Telemedicina, v1

> **Stare (3 noiembrie 2026):** în lucru — tichetul părinte #249 (5.1–5.13: #250–#262); 5.1 livrat (#264), 5.2 livrat (#267), 5.3 livrat (#270), 5.4 livrat (#274, #275), 5.7 livrat (#276, #277), 5.5 livrat (#278), 5.6 livrat (#293), 5.8 demo și documentație în PR; ecranul împărțit și QR-ul s-au mutat în #294, după #95. Etapa 5 din [plan-unic.md](plan-unic.md).

- **Designul:** [telemedicina-design/index.html](telemedicina-design/index.html). Conține parcursurile, machetele și tabelul cu toate deciziile.
- **Depinde de:** Contul de pacient și portalul (etapa 2, aproape gata pe `main`). Plata depinde de Stripe Connect.
- **Decizii:**
  - Q31–Q51 din interviul din 24 oct. 2026;
  - Q-A1…Q-G3 și Q-P1…Q-P5 din designul din 2 nov. 2026.
- **Fapte și surse:** [telemedicina-cercetare.md](telemedicina-cercetare.md).
- **Termeni:** Teleconsultație, Taxa de serviciu, Cont de pacient, Notă de la medic (`GLOSSARY.md`).
- **Tichete:** #249 (părinte), T1–T13 = #250–#262.

## Ce construim
Cabinetele care vor oferă **Teleconsultații**: video, la o oră programată, în Portalul pacientului.
- Medicul are Fișa deschisă lângă video. Scribe-ul poate asculta apelul, doar cu acordul pacientului.
- După apel, Fișa primește automat jurnalul, iar documentele ajung în portal.
- Pacientul plătește cu cardul în portal, iar banii ajung direct la Cabinet.

**Trei faze:**
- **Faza A, apelul, fără bani (acum):** activarea, programarea video, sala de așteptare, apelul, scribe-ul, după apel, demo. Stă în spatele comutatorului `TELEMEDICINE_ENABLED`, pornit doar pe demo până la Faza B (Q-F2).
- **Faza B, banii:** Stripe Connect pentru cabinet, plata în portal, anulările și rambursările, facturile. Abia după Faza B pornim telemedicina la cabinetele reale.
- **Faza C, marketplace (în afara v1):** orice Cont de pacient găsește un Cabinet nou. Pornește după avizul juridic și normele de la art. 30¹².

**Nu intră în v1:**
- consultația „acum”, cu medic de gardă;
- întrebarea scrisă plătită;
- recenziile și înregistrarea apelului;
- Teleconsultațiile CNAS;
- al treilea participant în apel (Q-B8);
- asistenta care primește pacientul înaintea medicului (Q-C6).

## Ce s-a schimbat față de 24 oct.
- **Ordinea:** video întâi, plata după. Vechiul T1 (Stripe) trece în Faza B.
- **Video (Q38):** **Whereby Browser SDK** în loc de iframe, ca scribe-ul să primească sunetul apelului. Interfața apelului o facem noi.
- **Pornirea (Q-A1):** adminul pornește telemedicina singur. Platforma nu verifică și nu aprobă, doar vede cine a pornit. Adminul bifează, pe propria răspundere, că cabinetul e unitate medicală autorizată.
- **Rambursări:** la direct charges, rambursarea se face pe contul Stripe al cabinetului, cu `refund_application_fee` acolo unde se întoarce și taxa. `reverse_transfer` se folosește doar la destination charges.
- **Fără teleconsultații gratuite (Q-P4):** un tip video are mereu un preț peste zero.

## Decizii

### Activarea în cabinet
- **Tabul Organizație › Telemedicină**, ca listă de pași cu progres; fiecare pas trimite unde se rezolvă (Q-A2):
  1. pornirea, cu declarația „unitate medicală autorizată”;
  2. specialitățile eligibile;
  3. medicii;
  4. tipurile video și prețurile;
  5. programul video;
  6. textele pentru pacient;
  7. apelul de test;
  8. (Faza B) conectarea Stripe.
- **Programul:** fiecare interval din Disponibilitate se marchează La cabinet / Video / Ambele (Q-A3).
- **Tipul video:** un tip de vizită separat, creat cu bifa „Video” în Prețuri, cu prețul și durata lui (Q-A4). Prețul îl stabilește cabinetul (Q36) și e mereu peste zero (Q-P4).
- **Abonamente:** telemedicina intră în toate (Q34, Q-A5).
- **Specialități:** doar cele 51 din HG 1133 (textul actual, citit pe 2 nov. 2026; cercetarea din oct. spunea 49). Medicul fără o astfel de specialitate apare gri, cu motivul scris (Q-A6).
- **Platforma** are, pentru fiecare specialitate, comutatoarele „permisă” și „prima consultație la cabinet obligatorie”, pentru normele viitoare de la art. 30¹².
- **Apelul de test** e obligatoriu, o dată pentru fiecare medic, cu un pacient simulat. Pacienții văd „Video” abia după primul test reușit (Q-A7).
- **Textele HG 1133:** șablonul NeuralMed se completează automat din datele cabinetului; adminul editează doar contactul și suportul tehnic (Q-A8).
- **Cabinetul fără telemedicină** vede tabul cu o descriere scurtă și butonul „Pornește telemedicina” (Q-G3). Nu apare o intrare nouă în meniu (Q-G2).

### Pacientul
- **Intrarea:** un rând „Teleconsultație” pe Acasă, plus alegerea La cabinet / Video în Programare nouă (Q-B1). În ecrane spunem „Teleconsultație”, cu subtitlul „consultație prin video, de acasă” acolo unde apare prima dată (Q-G1).
- **La fiecare programare:**
  - informațiile obligatorii din HG 1133 (Q37);
  - consimțământul expres, cu data și ora (Q-B2);
  - acordul separat, nebifat, pentru scribe, pe care pacientul îl poate schimba până la intrarea în apel (Q-B3).
- **Profilul complet** (nume, data nașterii, CNP) e obligatoriu înainte de prima Teleconsultație.
- **Pacientul programat la telefon sau de recepție** intră în cont cu un cod pe email și acceptă informațiile în portal. Fără cont nu se poate (Q-B7).
- **Intrarea în apel:**
  - memento pe email și push cu 10 minute înainte; intrarea se deschide de la T-10 (Q-B4);
  - verificarea camerei, care trece singură dacă totul merge (Q-B5);
  - sala de așteptare, cu starea, mesajele rapide ale medicului și chat-ul (Q-B6).
- **Apelul** stă pe o singură pagină, din cauza permisiunii de cameră pe iPhone.
- **Chat și fișiere:** deschise de la programare până la sfârșitul apelului; imagini și PDF, cel mult 3 pe mesaj, 10 MB fiecare (Q-B11). Sunt Date clinice și rămân în baza noastră.
- **Pacientul întârzie:** teleconsultația rămâne deschisă până la sfârșitul intervalului. După 10 minute, medicul poate marca „Pacientul nu a venit” (Q-B10).
- **După apel**, pacientul vede (Q-B9):
  - documentele emise;
  - Nota de la medic;
  - rezumatul, dacă medicul îl trimite;
  - „Programați controlul”;
  - „Nu s-a ținut”, timp de 24 h.
- **Persoana în grijă:** Aparținătorul programează și intră în apel cu ea, de pe același dispozitiv (Q-B8).

### Medicul
- **Cum află că pacientul așteaptă** (Q-C2): rândul din Azi se colorează și arată de cât timp așteaptă; vine o notificare în clopoțel și un sunet scurt, o dată.
- **„Intră în apel”** apare cu 10 minute înainte, în Azi și în dialogul programării din Programări (Q-C8).
- **Layout A** (Q-C1, cerut de HG 1133 art. 9(3)):
  - Fișa la stânga, video îngust la dreapta, chat-ul sub video;
  - pe ecran mic, video-ul se restrânge la o bandă;
  - pe tabletă, video-ul plutește peste Fișă.
- **Identitatea:** pacientul arată actul la cameră, medicul bifează. La pacienții cunoscuți la cabinet, bifa ajunge (Q-C3).
- **Scribe-ul** e pregătit; îl pornește medicul, ca la cabinet (Q-C4). Sunetul nu se păstrează.
- **Mesaje rapide** (Q-C5): „Întârzii 5 minute”, „Vă primesc imediat”, „Vă rog să reîncercați conexiunea”.
- **Legătura ruptă:** reconectare automată timp de 60 de secunde, iar incidentul intră în jurnal. Apoi medicul alege Continuă / Mută / Neefectuată (Q-C7).
- **La închidere**, Fișa primește automat jurnalul (HG 1133, art. 10): canalul, intervalul, participanții, documentele, incidentele. Butoanele de închidere:
  - „Încheiată normal”;
  - „Transformă în consultație la cabinet”;
  - „Mută teleconsultația”, fără cost;
  - „Neefectuată (motive tehnice)”.
- **Medicul care nu intră în 15 minute:** teleconsultația se marchează automat, iar pacientul e anunțat.

### Recepția și calendarul
- **Recepția face programări video** din calendar. Pacientul acceptă informațiile și plătește în portal (Q-D1, Q-P3).
- **Teleconsultațiile apar în Programări**, cu marcajul „Video” și un filtru. Nu primesc pagină nouă (Q-D2).
- **Recepția vede doar starea:** în sala de așteptare / în apel / încheiată, fără conținut (Q-D3).

### Platforma
- **Pagina „Teleconsultații”:**
  - cabinetele pornite și medicii gata;
  - specialitățile;
  - semnalările „Nu s-a ținut”;
  - calitatea apelurilor: durata, reconectările, incidentele, fără conținut (Q-E1);
  - în Faza B, plățile.
- **„Nu s-a ținut”** îl decide platforma, după ce cabinetul își spune versiunea (Q-E2).

### Plata (Faza B)
- **Direct charges** pe contul Stripe al cabinetului, cu `application_fee` pentru platformă. Banii nu trec prin NeuralMed, iar pe extrasul pacientului apare numele cabinetului (Q45).
- **Câștigul platformei e configurabil:** Taxă de serviciu, sumă fixă, procent sau zero. Faza B pornește cu Taxa de serviciu (de exemplu 250 lei + 9 lei). Procentul rămâne oprit până la aviz (Q35, Q46).
- **Plata se face la programare**, în portal, cu formularul Stripe înglobat în pagină (Q-P1).
  - Metodele: card, Apple Pay, Google Pay. Cardul nu se salvează (Q-P2).
  - Ora se ține 15 minute cât durează plata.
- **Programarea făcută de recepție** se plătește în portal până cu 2 ore înainte, cu un memento la 24 h. Neplătită, ora se eliberează automat, iar pacientul și recepția sunt anunțați. Nu există „Plătit la cabinet” (Q-P3).
- **Viramentul** către cabinet e manual și pleacă la 24 h după apel, dacă pacientul nu a semnalat „Nu s-a ținut” (Q44).
- **Anulări** (Q35):
  - pacientul anulează cu peste 24 h înainte → banii înapoi integral; mai târziu sau dacă nu intră → nimic;
  - cabinetul anulează, medicul nu intră sau apelul nu se face din motive tehnice → banii înapoi integral, inclusiv taxa.
- **Facturi:**
  - factura cabinetului se emite prin SmartBill sau Oblio, cu e-Factura; rezerva e lista „De facturat”;
  - NeuralMed facturează separat Taxa de serviciu;
  - pacientul le primește pe email și le vede în Profil › Plăți, alături de plăți și rambursări (Q-P5).

### Video
- **Whereby Browser SDK**, cu o cameră pentru fiecare teleconsultație:
  - `roomMode: normal`, adică direct între participanți și criptat cap-coadă la două persoane;
  - încuiată, cu sala de așteptare („knock”);
  - `endDate` la sfârșitul intervalului plus 30 de minute.
- **Fără înregistrare.**
- **În demo și în teste**, o implementare simulată a aceleiași interfețe ia locul apelului (vezi T4).
- **Demo** (Q-F1):
  - ecran împărțit Medic | Pacient, simulat;
  - „Deschide pe telefon” (QR) pentru partea de pacient;
  - are nevoie de #95 (persoana „Pacient” în demo) și de portalul pornit în demo.

## Pașii

### Faza A (comutatorul `TELEMEDICINE_ENABLED`, pornit pe demo)

**T1 — Fundația**
- **Migrația:**
  - `tier1.teleconsult_specialties`: cele 51 din HG 1133, verificate pe legislatie.just.ro (50 de rânduri: hematologia și oncologia pediatrică au un singur cod în catalog), legate de `tier1.specialty`, cu comutatoarele `enabled` și `in_person_first`;
  - `practices.telemedicine_enabled`, plus declarația (cine, când);
  - `members.teleconsult_enabled`;
  - `visit_types.modality` (`office` | `video`), cu prețul peste zero la `video`;
  - modul fiecărui interval de disponibilitate;
  - `appointments.modality`.
- **Modulul pur** `src/features/telemedicine/eligibility.ts`: cine poate oferi Teleconsultații.
- **Platformă › Teleconsultații**: capabilitatea `telemedicine`, cu taburile Cabinete și Specialități.
- **Fixul webhook-ului de abonamente:** filtrează `mode === "subscription"` (`src/features/billing/server/webhook.ts`).

**T2 — Organizație › Telemedicină**
- Lista de pași, pornirea cu declarația și medicii eligibili.
- Bifa „Video” în Prețuri.
- Intervalele La cabinet / Video / Ambele în Disponibilitate.
- Textele HG 1133 din șablon.
- Tabul pentru cabinetele fără telemedicină.

**T3 — Programarea video**
- **În portal:**
  - rândul de pe Acasă și comutatorul din Programare nouă;
  - orele Video / Ambele;
  - informațiile, consimțământul și acordul pentru scribe;
  - profilul complet.
- **În calendar:** programarea de către recepție, marcajul și filtrul „Video”.
- **Emailurile** de confirmare și mementoul T-10, pe email și push, prin skill-ul `email-template`, cu previzualizare aprobată.

**T4 — Apelul**
- **Interfața unică `CallConnection`**, cu implementările Whereby și simulator.
- **Camera Whereby:** se creează la programare și se șterge la anulare; linkurile sunt valabile doar în fereastra orei.
- **Tabelul `tier2.teleconsults`**, cu RLS.
- **Pacientul:** pagina `/portal/teleconsultatie/[id]`, cu verificarea camerei, sala de așteptare și apelul.
- **Medicul:**
  - rândul live din Azi, clopoțelul și sunetul;
  - „Intră în apel”;
  - layout-ul A, identitatea, mesajele rapide;
  - reconectarea.
- **Recepția:** starea, fără conținut.
- **Apelul de test** cu pacient simulat, în Profil › Apelul de test (`/profile/test-call`); îndemnul apare în Azi medicului ales care nu l-a făcut.
- **Cum s-a construit (5.4):** camera Whereby se creează la prima intrare în fereastră, nu la programare; sesiunea stă în `tier1.teleconsult_sessions` (0145), fără date clinice. Mesajele rapide trec prin serverul nostru (0146, o cheie dintr-o listă fixă), ca să ajungă la pacient și înainte ca medicul să intre în cameră.
- **Antetul `Permissions-Policy`** pentru cameră și microfon.
- **Demo-ul** blochează domeniile Whereby.

**T5 — Chat și fișiere**
- `tier2.teleconsult_messages` și bucket-ul `teleconsult-files`.
- **Încărcarea fișierelor** refolosește modelul de la Suport: URL semnat, verificarea tipului fișierului.
- **Interfața** folosește `MessageThread`.

**T6 — Scribe-ul în apel**
- Consimțământul pentru scribe, dat la distanță: acordul din portal pentru fiecare teleconsultație (`teleconsult_acceptances.scribe_consent`), schimbabil până la intrarea în apel; nu un tip nou în `tier2.consents`.
- `src/lib/capture/recorder.ts` primește un `MediaStream` care amestecă sunetul local cu cel de la distanță.
- Bucățile de sunet se șterg după transcriere.

**T7 — După apel**
- Jurnalul automat, cu `setting='telemedicine'`.
- Butoanele de închidere.
- Pacientul întârziat și medicul absent.
- Ecranul de după apel.
- „Nu s-a ținut” și rezolvarea lui în Platformă.
- Calitatea apelurilor în Platformă.

**T8 — Demo și documentație**
- Telemedicina pornită în cabinetul demo: Dr. Ana Pop, un tip video, ore video până la 19:00, o teleconsultație azi cu apelul deschis (Azi o mută la ora curentă), una înainte, una ținută ieri, cu jurnal.
- Documentația pentru Cabinet și pentru Pacient (secțiunea Telemedicina).
- Ecranul împărțit și QR-ul: #294, după #95 (persoana „Pacient” în demo).

### Faza B (după Stripe Connect și aviz)

**T9 — Cabinetul se conectează la Stripe**
- Contul conectat are „controller properties”: tabloul Express, MCC 8011, viramente manuale.
- Conectarea e pasul 8 din lista de pași.
- Webhook Connect separat.
- Se coordonează cu `feat/stripe-onboarding` (etapa 4).

**T10 — Plata în portal**
- Embedded Checkout, cu card, Apple Pay și Google Pay, fără card salvat.
- `application_fee` și Taxa de serviciu configurabilă în Platformă.
- Ora ținută 15 minute.
- Plata programărilor făcute de recepție, până la T-2 h, cu eliberarea automată a orei.
- Tabelul `tier1.teleconsult_payments`, fără date clinice.

**T11 — Anulări, rambursări, virament**
- Regulile Q35, aplicate automat.
- Rambursarea pe contul conectat, cu `refund_application_fee` când se întoarce și taxa.
- Viramentul manual la 24 h, printr-o funcție Inngest.

**T12 — Facturi și Profil › Plăți**
- Lista „De facturat”, apoi SmartBill sau Oblio, cu e-Factura.
- Factura NeuralMed pentru taxă.
- Lista Profil › Plăți în portal.

**T13 — Platformă › Teleconsultații, partea de bani**
- Plăți, câștigul platformei, rambursări și dispute, pe cabinet.
- Apoi, pornirea pentru cabinetele reale.

## Acțiunile tale (blochează producția, nu construcția)
- **Whereby Embedded** (pentru T4 în producție): contul, cheia API și DPA-ul, cu trei confirmări: subprocesatorii, apelul direct, limita de participanți. Până atunci lucrăm cu simulatorul și o cheie de test.
- **Avizul unui avocat român** pe cele 9 întrebări din `telemedicina-cercetare.md`, plus două noi:
  - ajunge declarația adminului că e unitate autorizată, fără verificare din partea platformei?
  - e valabil acordul pentru scribe dat la distanță, în portal?
- **Un contabil:** facturarea Taxei de serviciu.
- **Stripe:** activarea Connect pe contul platformei și verificarea de „activitate restricționată”.
- **DPIA pentru telemedicină** și actualizarea DPA-ului cu Cabinetele (Whereby ca subprocesator).
- **Asigurarea de malpraxis:** de verificat că acoperă actele la distanță.

## Riscuri
- **Normele de la art. 30¹²** pot restrânge pacienții noi sau unele specialități. Le acoperim cu comutatoarele pe specialități.
- **Pornirea fără aprobare** se bazează pe declarația adminului. Dacă avocatul cere verificare, adăugăm un pas de aprobare în Platformă, fără să schimbăm restul.
- **Încasarea Taxei de serviciu** pe contul Cabinetului poate fi problematică fiscal. Modelul e configurabil, deci trecem ușor la sumă fixă sau abonament.
- **Camera pe iPhone:** permisiunea se cere de fiecare dată, iar comportamentul în fundal e neverificat. Testăm pe telefoane reale.
- **Verificarea Stripe** a fiecărui Cabinet poate întârzia activarea plăților.

## Verificare
- **La fiecare tichet:**
  - tsc, lint, testele unitare;
  - testele de izolare, rulate local pe baza demo-ului (pentru RLS la `teleconsults` și la chat);
  - redeploy demo din `main`, verificat pe demo.neuralmed.io.
- **Apelul:** simulatorul în teste, apoi un apel real desktop ↔ iPhone ↔ Android, cu cheia Whereby de test; scribe-ul primește transcrierea ambelor voci.
- **Conformitate:** lista HG 1133 (informațiile dinainte, consimțământul, Fișa deschisă, jurnalul), bifată pe demo.
- **Plăți:** fluxurile complete în Stripe test mode (plată, anulare la timp și târzie, neprezentare, medic absent, „Nu s-a ținut”, dispută, programarea neplătită de la recepție), plus webhook-urile pe demo.
