# Plan general NeuralMed — loturile 1, 2, 3 (oct. 2026)

> **Stare (2 noiembrie 2026):** înlocuit de [plan-unic.md](plan-unic.md) — 24 oct. 2026, după ADR 0002 (fără WhatsApp). Păstrat ca istoric.

## Ruta de lucru (aleasă de utilizator: setup + wayfinder)
1. **Utilizatorul rulează `/setup-matt-pocock-skills`**, o singură dată. Fluxul propus: GitHub Issues în `SorinCristescu/neuralmed`, etichetele implicite de triaj, `GLOSSARY.md` și `docs/adr/` la rădăcină. Skill-ul se invocă doar manual, nu de către model.
2. **Utilizatorul rulează `/wayfinder` într-o sesiune nouă**, cu destinația „planul pe loturile 1–3, cu toate deciziile închise”.
   - Materialul de pornire e acest fișier.
   - Cele 4 decizii de mai jos intră în „Decisions so far”.
   - Zonele în ceață devin tickete de decizie: schema pacient↔programare, comunicarea cu pacienții, asistentul doctorului, onboarding-ul pacient/cabinet, importul CSV/Excel, eliminarea facturării, centrul de notificări, rapoartele și accesul, prețurile, membrii.
3. **Pentru fiecare zonă lămurită:** `/to-spec`, apoi `/to-tickets`, apoi `/implement` pe fiecare ticket sau `/implement-spec`, cu `/tdd` și `/code-review`. Pentru întrebările vizuale, `/prototype` înainte (onboarding, landing, notificări). Stilul vizual se face cu impeccable.
4. **În paralel, fără wayfinder:** bug-urile de comunicare din 1.1, pe care le repar eu cu `/tdd`, fiecare cu un test de izolare care întâi pică. Plus elementele mici din lotul 2.
5. **După livrările care merg prost:** `/retro`.

## Context
Utilizatorul a cerut un plan unic, pe priorități, care să cuprindă:
- ce a rămas neterminat din planurile și sesiunile anterioare;
- 17 cerințe noi: landing, onboarding, Azi, programări, comunicarea cu pacienții, schema pacient/programare, dialoguri, medicație în vizită, formulare, rapoarte, membri, documentație, facturi, prețuri, subtab-uri Recepție, notificări, profil, import, asistentul doctorului.

Auditurile urgente s-au făcut în planificare. Concluziile sunt mai jos, iar mai multe bug-uri reale de comunicare cu pacienții intră primele în lucru.

**Reguli de lucru (din memorie):**
- fiecare livrare se face în worktree propriu (`../neuralmed-<task>`);
- pentru funcțiile mari: plan scurt în `docs/plans/` și se așteaptă acordul;
- migrațiile se numerotează după `git ls-files` (0094 e rezervată pentru suport, 0096 pentru Stripe);
- migrațiile și deploy-urile se fac doar cu acord;
- șabloanele de email se aprobă pe previzualizare;
- partea vizuală trece prin skill-ul **impeccable**.

## Decizii luate (22–23 oct.)
1. **Acces pacienți:** toți membrii văd lista de pacienți și pot crea pacienți. **Recepția nu vede date clinice**: note, rețete, analize, diagnostice, istoric.
2. **Rezumatul vizitei pe WhatsApp:** medicul alege la confirmarea notei. Comutatorul e oprit implicit, iar medicul vede textul înainte de trimitere.
3. **Mutare sau anulare din calendar:** pacientul primește un mesaj de confirmare, iar mementourile se recalculează pentru noua dată.
4. **La o programare nouă:** un singur mesaj (confirmarea, cu linkul de formulare dacă e cazul) pe canalul pacientului, apoi un singur memento cu 24 h înainte (cu linkul doar dacă mai sunt formulare). Fără dubluri email/WhatsApp.

## Concluziile auditurilor (pe scurt)

### Comunicarea cu pacienții
Am găsit 12 fluxuri automate și 3 declanșate de personal: confirmare la programare, invitație la formulare, întrebarea despre formulare la telefon, mementouri T-24h și T-2h, memento pe email pentru formulare, email de rezervă, rezumatul vizitei, follow-up, alertă 112, rezultate de analize, mesaj din asistent, retrimiterea linkului, răspunsurile automate WhatsApp și emailurile de autentificare din portal.

**Bug-uri:**
- **Invitațiile pe WhatsApp de la programările din calendar nu pleacă:** telefonul nu e convertit la +40, Twilio refuză numărul (21211), iar job-ul reîncearcă la 15 minute, creând și anulând chei.
- O anulare făcută de AI primește mesajul „programarea… a fost confirmată” (`agent.ts:875`).
- Alerta 112 și mesajul din asistent pleacă de pe numărul de voce, deci Twilio le respinge (63007).
- Follow-up-urile vechi „capturează” orice mesaj nou al pacientului. Mesajele cu text liber trimise în afara ferestrei de 24 h rămân în coadă.
- La mutare nu se resetează `reminder_t*_sent_at`, deci programarea mutată nu primește memento.
- Cu șablon aprobat, linkul de formulare dispare din mementoul T-24h.
- Cabinetele care folosesc doar email nu primesc mementouri.
- Un „da” la memento nu confirmă programarea (`reconfirmNextAppointment` nu e apelată), iar `mark-no-shows` le marchează apoi neprezentate.
- STOP nu se potrivește pentru telefoanele nenormalizate.
- Consimțământul de contact nu e verificat la nicio trimitere.
- Emailurile se scriu doar în consolă, nu se jurnalizează nicăieri.

### Programare și pacient
- Programarea manuală:
  - ia ora din fusul orar al browserului;
  - nu are gardă de rol, deci și un admin fără rol clinic poate programa;
  - găsește pacientul doar după telefon și ia cel mai vechi rând, ignorând numele (copilul ajunge pe fișa mamei);
  - nu creează rândul `practice_patient`.
- „Pacient nou”:
  - creează duplicat dacă pe același telefon există deja un pacient fără date complete;
  - un CNP duplicat dă o eroare de server neprinsă;
  - e permis doar clinicienilor.
- Recepția AI:
  - recunoaște apelantul după telefon (hash);
  - mută și anulează doar programările telefonului care sună;
  - suprascrie telefonul pacientului care revine de pe alt număr.
- Câmpurile nu sunt sincronizate între cele 4 intrări (vezi tabelul din lotul 1.2). CNP-ul și data nașterii nu se colectează niciodată de la distanță.
- Nu există un flux pentru pacientul venit direct la cabinet: codul QR cere o programare.
- Formularele produc propuneri de actualizare a fișei pe care doar medicul le poate accepta.

### Asistentul doctorului
Folosește Haiku 4.5 și urcă la Sonnet doar după 3 apeluri de tool-uri. Are 23 de tool-uri. Probleme:
- **căutarea pacientului e fragilă:**
  - caută după nume fără să ignore diacriticele;
  - nu acceptă numele în altă ordine („Popescu Maria”);
  - întoarce mereu rezultate ambigue, fără id-uri;
  - vede doar pacienții care au avut deja o vizită;
- uită rezultatele tool-urilor între ture;
- nu înțelege „acest pacient” (id-ul din URL nu ajunge la tool-uri);
- e lent: fără streaming, fără prompt caching, tool-uri executate unul după altul;
- probabil are un bug de dată (miezul nopții în UTC) în `getSchedule` și `findAppointment`;
- nu citește medicația, alergiile, diagnosticele, documentele sau formularele;
- nu are limite de rată și nici teste de calitate a răspunsurilor.

### Formulare
- **„Arhivează”:**
  - schimbă doar statusul formularului;
  - se poate reveni doar publicând o versiune nouă;
  - e blocat dacă formularul e folosit de un tip de vizită, dar tipurile de vizită nu se pot edita după onboarding;
  - **bug:** activarea în toate cabinetele readuce copia arhivată.
- **„Din document”:** extrage textul din PDF sau DOCX, apoi Sonnet propune schema formularului. **Nu are OCR**: un PDF scanat eșuează.
- **„Din șablon”:** îmbină șabloanele din cod cu cele active ale platformei, deci e sincronizat prin construcție.

### Rapoarte, facturi, prețuri
- Rapoartele le văd medicul și adminul, în 4 tab-uri: Operațional, Clinic, Financiar, Export. „Încasat” e mereu 0.
- Facturarea cabinet → pacient: `tier1.invoices`, job-ul `generate-invoices`, tab-ul „Facturi”, PDF, tab-ul „Financiar”, raportul lunar, tool-ul asistentului, sursa din automatizări, documentația. **Separat de abonamentul Stripe**, care rămâne.
- Prețurile sunt în două surse nesincronizate:
  - `visit_types.price_cents`, editabil doar în onboarding;
  - `settings.priceList`, din cardul Recepție, cu comutatorul `voicePriceDisclosure`.

### Interfață
- `NMDialogContent` desenează X-ul pentru toate dialogurile NM (29 de fișiere), iar `ui/dialog` mai e folosit în calendar.
- Clopoțelul de notificări e doar un link spre `/notifications`. Lista conține sarcini, schițe și „următorul pacient”, filtrate după preferințele inApp.
- Membrii nu au status de suspendare. „Contul meu” e vizibil doar adminilor.
- **Sign-up nu tratează `__clerk_ticket`:** invitatul ajunge la „Creați cabinetul”.
- Nu există alegerea pacient/cabinet.
- Landing-ul folosește 23 de `ScreenshotPlaceholder`.

## LOTUL 1 — urgent și prioritar (cabinete reale, pacienți, siguranță)

### 1.1 Bug-urile de comunicare (primul lucru, mic-mediu)
- Normalizare E.164 la crearea invitației și la orice trimitere. Reparare pentru invitațiile existente.
- Confirmarea de după `commit_action` doar pentru rezervări.
- Expeditorul pentru alerta 112 și pentru asistent luat prin `outboundSenderFor`.
- Follow-up-ul „sent” expiră după 72 h. Mesajele cu text liber nu mai intră în coadă (sau expiră în coadă).
- Reprogramarea resetează `reminder_t*_sent_at`.
- Mementoul fără WhatsApp pleacă pe email.
- Un „da” la memento apelează `reconfirmNextAppointment`.
- Jurnal de trimiteri pentru email.

**Fișiere:** `send-invitations.ts`, `dispatch.ts`, `agent.ts`, `classify-followup-response.ts`, `confirmActions.ts`, `conversation.ts`, `appointments.ts`, `send-reminders.ts`, `whatsapp/route.ts`.

**Teste:** de izolare, câte unul pe fiecare bug.

### 1.2 Schema unificată pacient ↔ programare (URGENT, mare)
> **Decizii închise pe 23 oct.:** `docs/plans/schema-pacient-programare.md` (D1–D20), termenii în `GLOSSARY.md`, ADR 0001. Ele au prioritate față de textul de mai jos.

Livrabil: `docs/plans/schema-pacient-programare.md`, cu diagrama cazurilor de utilizare și matricea de acces.

**Cazuri acoperite:**
- (a) sună un pacient cunoscut;
- (b) sună un pacient nou;
- (c) vine direct la cabinet;
- (d) recepția creează pacientul fără programare;
- (e) recepția creează pacientul și apoi îl programează.

**Soluție:**
- **Un singur `resolvePatient`:**
  - găsește pacientul după telefon E.164 **și** nume, ignorând diacriticele;
  - dacă sunt mai mulți candidați, arată o alegere;
  - nu mai lipește programarea pe primul rând găsit;
  - creează `practice_patient`.
- **„Pacient nou”:**
  - verifică întâi dacă există deja pacientul (după telefon sau CNP) și oferă unirea fișelor;
  - CNP-ul duplicat dă un mesaj clar;
  - formularul e același ca la programarea unui pacient nou.
- **Câmpuri minime aliniate:**
  - la telefon și din calendar: prenume, nume, telefon, plus email opțional;
  - la fișă: CNP și data nașterii, opționale la programare;
  - formularele completează restul.
- **Dialogul de programare:**
  - caută pacientul existent;
  - pentru un pacient nou cere câmpurile minime;
  - opțiunea „Trimite formularele” e bifată implicit și poate fi debifată de recepție.
- **Venit direct la cabinet:** butonul „Pacient sosit acum” creează pacientul, o programare imediată (`channel='walk_in'`) și generează codul QR sau sesiunea pe tabletă.
- **Ora:** calculată pe server, în Europe/Bucharest, nu în browser.
- **Acces, conform deciziei 1:**
  - recepția vede lista și fișa de identitate, contact și asigurare, poate crea pacienți și trimite formulare;
  - tab-urile clinice sunt ascunse pe server pentru recepție, la tool-urile de citire;
  - programarea cere `canSchedule`;
  - **recepția poate accepta propunerile de identitate și asigurare**; cele clinice rămân la medic.

**Ecrane:** Programări (dialoguri), Pacienți (listă, Pacient nou, fișă), pagina Azi.

**Riscuri:**
- unirea pacienților duplicați e ireversibilă, deci cere confirmare și jurnal;
- RLS pe tier2 pentru recepție (rol nou în `capabilities.ts`).

### 1.3 Comunicarea cu pacienții, consolidată (mare, după 1.1)
Se aplică deciziile 2–4:
- un singur mesaj la programare;
- un singur memento cu 24 h înainte;
- mesaj la mutare și la anulare (șablon nou, cu previzualizare pentru aprobare);
- rezumatul vizitei doar cu comutator la confirmarea notei;
- verificarea consimțământului de contact înaintea oricărui mesaj neclinic.

**Livrabil:** pagina „Comunicarea cu pacienții” în documentație, cu cronologia mesajelor.

**Riscuri:**
- dependența de șabloanele WhatsApp aprobate (lotul 1.7);
- pentru WhatsApp e nevoie de șabloane noi: confirmare+link, mutare, anulare.

### 1.4 Asistentul doctorului (URGENT, mare)
- **Pacientul:**
  - căutare fără diacritice, în orice ordine a numelor, pe pacienții cabinetului (inclusiv cei doar programați; integrează branch-ul `fix/assistant-booked-patients`);
  - candidații vin cu id, iar tool-urile acceptă `patientId`;
  - „acest pacient” se ia din contextul ecranului (id-ul din URL ajunge la tool-uri).
- **Memorie:** istoricul turelor păstrează rezultatele tool-urilor (serializate).
- **Viteză:**
  - răspuns în flux (ruta SSE);
  - prompt caching pe system și pe tool-uri;
  - tool-uri rulate în paralel;
  - alegerea modelului după tipul întrebării; ID-urile modelelor se verifică cu skill-ul claude-api.
- **Corecții:** ora în Europe/Bucharest în `getSchedule` și `findAppointment`.
- **Date noi:** medicație, alergii, diagnostice, documente, răspunsuri la formulare.
- **Protecții:**
  - limită de rată și `requireTier`;
  - setul de evaluare: 30–50 de întrebări reale, cu scor, rulat în CI cu model simulat plus manual pe model real.

**Fișiere:** `src/features/assistant/**`, `src/lib/ai/client.ts`.

### 1.5 Programări: starea formularelor pe card și dialogul QR (mic-mediu)
- `CalendarAppointment` primește starea formularelor din `readinessForAppointments` (`assign.ts:451`). Cardul arată un semn vizual: formulare complete, în așteptare sau „la cabinet”.
- În dialogul programării, rubrica „Formulare”:
  - dacă totul e completat: lista formularelor completate, cu data, **fără** „Arată codul QR”;
  - altfel: butonul QR plus formularele lipsă.
- Mesajul de avertizare greșit pentru „nimic de completat” se înlocuiește cu o stare de succes.

### 1.6 Recepția vocală în producție
- Releul pe Fly (`services/voice-relay`) și `VOICE_STREAM_URL` în Vercel, apoi apel de test pe „Cabinetul meu”.
- **De la utilizator:** acord pentru deploy, opțional domeniul `relay.neuralmed.io`.

### 1.7 WhatsApp real
- **Utilizatorul:** expeditor WhatsApp Business și șabloane Meta (de pornit acum).
- **Eu:** variabilele pentru șabloanele noi și confirmarea rapidă urmată de răspunsul asincron (limita de 15 s).

### 1.8 Integrarea plății la înscriere (Stripe) și GDPR
- **Stripe:** mut munca necomisă din `neuralmed-stripe-onboarding` pe codul actual, fixez versiunea de API, testez în sandbox, migrarea 0096.
- **GDPR:** mut branch-ul `feat/gdpr-legal` pe codul actual, marcat ciornă.
- **De la utilizator:** datele firmei, contul Stripe live, decizia pentru cabinetele neactive.

### 1.9 Onboarding: pacient vs cabinet, plus UI/UX (mare, după 1.8)
- **Sign-up:**
  - primul pas întreabă „Sunt pacient” sau „Sunt cabinet / medic”;
  - un invitat cu `__clerk_ticket` sare peste alegere și intră direct în organizație;
  - **bug de reparat:** azi invitatul ajunge la „Creați cabinetul”.
- **Pacient:** onboarding scurt (telefon/CNP pentru legarea de fișă, consimțăminte), apoi `/portal`.
- **Cabinet:** wizard-ul existent, redesenat cu impeccable (audit, apoi direcție vizuală aprobată, apoi cod), inclusiv pasul de plată.
- **Membru invitat:** audit al emailului de invitație și al datelor colectate, plus onboarding scurt (profil, parafă pentru medic).

### 1.10 Landing page (mare, după 1.8)
- Audit impeccable, direcție vizuală aprobată, texte noi (conținutul îl dă utilizatorul).
- Capturi reale în locul celor 23 de `ScreenshotPlaceholder`, prin pipeline-ul de documentație (`scripts/docs/ecrane` cu persona „marketing”, tema luminoasă și întunecată).
- Aceeași direcție vizuală ca la onboarding.

## LOTUL 2 — îmbunătățiri de produs (mic sau mediu, independente)

1. **Pagina Azi:**
   - „Programările de azi” și „Schițe de revizuit” sus; cardul de 90 de zile dedesubt;
   - aceeași componentă de rând și același hover pentru ambele;
   - hover pe schiță: insigna „Vezi schița”;
   - sortare crescător/descrescător după dată, în dreapta antetului.

   Fișiere: `dashboard/page.tsx`, `TodayAppointments.tsx`, `ReviewQueue.tsx`, `queue.ts:38`.
2. **Dialoguri:**
   - `NMDialogContent` primește spațiu suplimentar pentru X;
   - `NMDialogFooter` primește un buton „Închide” în stânga, opțional (activat implicit), care înlocuiește „Anulează”/„Renunță” acolo unde fac același lucru;
   - mut dialogurile `ui/dialog` din calendar pe NM;
   - inventar: 29 de fișiere, verificare vizuală.
3. **Medicație în timpul vizitei:**
   - butonul „Caută medicament” deschide un panou lateral, refolosind `MedicineCombobox` și `LineEditor`;
   - în înregistrare: linii păstrate în așteptare, îmbinate în schiță după extragere;
   - în revizie: „+ Adaugă medicament” (există), plus opțiunea „adaugă și la medicația curentă” (`patient_medication`, sursa medic);
   - pagina `/medications` primește „Adaugă la pacient” când e deschisă din vizită.
4. **Formulare:**
   - „Arhivează” devine o acțiune discretă, cu text explicativ și „Restaurează”;
   - repar activarea în toate cabinetele, care readucea copia arhivată;
   - tipurile de vizită devin editabile după onboarding (vezi punctul 7);
   - „din document”: OCR pentru PDF-uri scanate (PDF trimis direct lui Claude ca document), mai multe tokenuri, cu avertisment;
   - **cercetare:** inventarul documentelor folosite în cabinetele private din România (consimțăminte pe proceduri, fișa de consultație, scrisoarea medicală, biletul de trimitere, adeverința medicală, refuzul tratamentului, GDPR etc.) și crearea lor ca șabloane de platformă, cu revizia unui clinician.
5. **Rapoarte:**
   - audit de metrici pe roluri (admin: activitate, ocupare, recepție AI; medic: ale lui);
   - audit impeccable;
   - matrice de acces (asistenta e azi blocată la pagină);
   - eliminarea tab-ului Financiar (punctul 6).
6. **Eliminarea facturării către pacienți:**
   - tab-ul Facturi, `tier1.invoices`, `generate-invoices`, PDF-ul, tab-ul Financiar, partea financiară din raportul lunar, `getBillingStatus`, sursa din automatizări, documentația și testele;
   - migrare `DROP` după un export de siguranță;
   - **abonamentul Stripe rămâne.**
7. **Tab-ul Prețuri în Organizație:**
   - o singură sursă: `visit_types`, cu preț și durată, editabile după onboarding;
   - comutatorul „Recepția AI poate comunica prețurile”, pe `voicePriceDisclosure`;
   - `priceList` se mută în tipurile de vizită;
   - când comutatorul e oprit, recepția AI răspunde politicos.
8. **Recepție, subtab-uri:**
   - Stare: StatusCard;
   - Număr: CabinetLineFields și ForwardingCard;
   - Voce: ReceptionVoiceFields și numele de prezentare;
   - Cuvinte-cheie;
   - Trimitere formulare;
   - Mutări și anulări: SelfService și LateArrival;
   - Tablete.

   Salvarea comună liniei și vocii se desparte. Capturile din documentație se actualizează.
9. **Membri:**
   - comutator Activ/Suspendat (coloana `tier1.members.status`; un membru suspendat e blocat în proxy și în layout, iar sesiunile Clerk se revocă);
   - „Rol clinic” devine text informativ, needitabil;
   - Admin temporar: comutator cu expirare opțională;
   - lângă ștergere.
10. **„Contul meu”:** pentru non-admin rămâne ascuns (verificat). Exportul și ștergerea contului doar pentru proprietar; un membru e adăugat sau scos de admin. Documentăm regula.
11. **Centrul de notificări:**
    - inventarul celor 8 tipuri;
    - centrul arată tot ce e activ în preferințe (sarcini, schițe, programări, urgențe, follow-up-uri, rezultate…);
    - redesign impeccable: panou din clopoțel, grupare, marcare citit, navigare.
12. **Profil, Preferințe:** ascund opțiunea de limbă (va veni o soluție cu Sanity).
13. **Documentație actualizată automat:**
    - `npm run docs:sync` = `docs:check` → `docs:update` → `docs:walkthroughs` → `docs:lint`, plus un raport al textelor afectate;
    - workflow-ul `docs-drift.yml` activat (secretele de la utilizator);
    - sincronizarea textelor rămâne revizuită de om.
14. **Restul din lotul 2 anterior:**
    - fix-ul asistentului (intră în 1.4);
    - vocea implicită pe demo;
    - nepotrivirea de specialitate;
    - ștergerea `seed-demo.ts`;
    - antetele planurilor vechi;
    - curățenia celor 10 worktree-uri.

## LOTUL 3 — mari, după loturile 1–2
1. **Recepția AI v2** (spec pe `docs/receptie-ai-v2`): identitatea apelantului, apelantul nou, `check_availability` refăcut, „Da, dar…”, gărzi, simulator și metrici, frazele de așteptare per tool. Cere cele 6 decizii deschise. Depinde de 1.6.
2. **Import CSV/Excel din „Contul meu”** (se unește cu `migrare-date.md`): analiză aprofundată în plan separat.
   - **Cabinetul:** încarcă fișierul pe un format-șablon oferit de noi.
   - **Platforma (superadmin):** AI propune maparea doar din antete, fără date personale; urmează validarea, potrivirea după CNP sau telefon, o rulare de probă, aprobarea cabinetului, importul, raportul de reconciliere și o fereastră în care importul se poate anula.
   - Pacienții cu date incomplete intră ca fișe incomplete, cu o listă de completat.
   - Necesită anexă la DPA.
3. **Mai târziu:** suport cabinete, recepție autoservire, automatizări C–E, e-rețeta CNAS, documentație contextuală, piața SUA.

## Acțiuni ale utilizatorului (în paralel)
- activarea chestionarului de pre-consultație;
- ștergerea organizațiilor Clerk vechi;
- verificările Stripe și rambursarea Twilio;
- testul pe demo;
- expeditorul WhatsApp Business;
- contul Stripe live;
- datele firmei;
- secretele GitHub pentru documentație;
- decizia pentru Supabase Pro.

## Verificare (pentru fiecare livrare)
- `npx tsc --noEmit`, `npm run lint`, `npm test`;
- `npm run test:isolation` în CI, pentru căile cu baza de date;
- `docs:lint`;
- capturi și verificare în Chrome pe demo înainte de producție;
- pentru comunicare: rulare pe demo cu adresa și telefonul utilizatorului, plus jurnalul de trimiteri;
- pentru asistent: setul de evaluare, înainte și după;
- migrațiile se probează pe demo într-o tranzacție anulată, apoi se aplică cu acord.
