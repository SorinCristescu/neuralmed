# Platformă → Clienți → cabinet: „Șterge cabinetul”

> **Stare (2 noiembrie 2026):** livrat — `bc7547b`, `96aadfa`.

## Ce cere utilizatorul
Un buton „Șterge cabinetul” pe pagina cabinetului din Platformă, cu un dialog care previne o ștergere din greșeală. La confirmare, **toate datele cabinetului dispar din baza de date**.

## Ce am găsit în baza de producție
- Un cabinet are rânduri în aproximativ 70 de tabele:
  - **tier1:** 27 de tabele. Ștergerea cabinetului le șterge și pe ele, în cascadă, cu două excepții: `practice_formulary` nu are legătură de cheie și trebuie ștearsă separat, iar jurnalul de audit e tratat mai jos.
  - **tier2:** 40 de tabele, majoritatea **fără nicio legătură de cheie** cu cabinetul (tier-urile sunt separate intenționat). Ștergerea cabinetului nu ajunge la ele. Rămân orfane și invizibile, adică exact ce făcea `scripts/prune-test-practices.ts`.
- **Dosarul medical e protejat intenționat împotriva ștergerii** (Legea 95/2006): `notes`, `note_amendments`, `prescriptions`, `prescription_line`, `document_signature` și `signing_attempt` au triggere care refuză orice DELETE.
- **Pacienții sunt partajați:** un pacient poate fi legat de mai multe cabinete (`practice_patient`). Se șterge doar dacă nu mai e legat de alt cabinet.
- **Fișierele stau în Storage**, în afara tabelelor: `visit-recordings` (audio) și `lab-documents`.
- **În afara bazei:**
  - organizația din Clerk;
  - abonamentul Stripe;
  - numărul Twilio, care costă lunar.

## Cum se va comporta

### Pagina cabinetului
- O secțiune „Zonă periculoasă”, la final, cu butonul **Șterge cabinetul**. Butonul apare doar pentru superAdmin.
- **Dialogul de prevenție:**
  - spune că ștergerea e definitivă și nu poate fi anulată;
  - arată exact ce se șterge, numărat din bază: membri, pacienți care aparțin doar acestui cabinet, programări, vizite, note clinice semnate, rețete, înregistrări audio, documente, conversații;
  - arată separat ce se întâmplă în afara bazei: organizația Clerk, abonamentul Stripe, numărul Twilio;
  - cere **tastarea exactă a numelui cabinetului**; butonul „Șterge definitiv” rămâne inactiv până atunci;
  - când cabinetul are dosar medical semnat, are un avertisment în plus (vezi întrebarea de mai jos).
- **După ștergere:**
  - mesaj cu rezultatul fiecărui pas;
  - întoarcere la lista de clienți.

### Pe server
1. **Verificare:** superAdmin, cabinetul există, numele tastat se potrivește. Recalculez numărătorile; ce afișează clientul nu e luat de bun.
2. **Referințele externe** se citesc înainte de ștergere:
   - id-ul organizației Clerk;
   - clientul și abonamentul Stripe;
   - SID-ul numărului Twilio;
   - căile fișierelor din Storage.
3. **Baza de date, într-o singură tranzacție:** funcția SQL `tier1.delete_practice(id)` (migrarea 0104):
   - șterge din fiecare tabel tier2 cu `practice_id`, copiii înaintea părinților;
   - pacienții doar ai acestui cabinet;
   - `practice_formulary`;
   - la final cabinetul, iar cascada tier1 face restul.

   Ori se șterge tot, ori nimic.
4. **Pașii externi**, după ce baza e curată, fiecare raportat separat. Un eșec nu oprește ceilalți pași, iar mesajul spune ce rămâne de făcut manual:
   - fișierele din Storage;
   - anularea abonamentului Stripe;
   - eliberarea numărului Twilio;
   - ștergerea organizației Clerk.
5. **Audit:** un rând „practice.delete” în jurnalul Platformei, cu cine a șters, când și ce cabinet.
   - **Jurnalul de acces (`audit.access_log`) rămâne.** E append-only prin design, nu conține conținut medical, doar cine a accesat ce și când, și e dovada cerută de GDPR și de lege.

### Gardă pentru tabele noi
Un test citește din `information_schema` **toate** tabelele cu `practice_id` și pică dacă vreunul nu e acoperit de ștergere. Un tabel adăugat mâine nu poate rămâne cu date orfane fără să știm.

## Teste
- **Izolare, pe o bază reală de test:**
  - creez un cabinet complet: pacienți proprii și unul partajat, programări, vizită, notă semnată, rețetă, semnătură, conversații, invitații, chei, kiosk;
  - îl șterg;
  - verific că **zero rânduri** cu acel `practice_id` rămân, în orice tabel găsit în catalog;
  - pacientul partajat și al doilea cabinet rămân neatinse;
  - un nume greșit sau un utilizator fără drepturi nu șterge nimic.
- **Unitare:**
  - dialogul: butonul e activ doar la numele exact și numărătorile se afișează;
  - acțiunea: refuză fără superAdmin, iar pașii externi raportează separat succesul și eșecul.
- `tsc`, `lint` și toate testele trebuie să fie verzi.

## Livrare (cu acordul tău la fiecare pas)
1. Migrarea 0104 în producție și în demo.
2. Push în main, deploy demo.
3. Verificare: creez un cabinet de test în producție și îl șterg din Platformă.

## Decizie: dosarul medical semnat (22 oct. 2026)
Utilizatorul a ales **varianta A** și a aprobat-o explicit: se șterge tot, inclusiv dosarul medical. Variantele cântărite:
Protecția la ștergere a notelor, rețetelor și semnăturilor există pentru că legea cere păstrarea documentelor medicale. Variante:
- **A. Se șterge tot, inclusiv dosarul medical.** Protecția e ridicată doar în interiorul funcției de ștergere, doar pentru acel cabinet. Dialogul arată un avertisment în plus cu numărul de note și rețete. Corespunde cererii („toate datele”), dar pentru un cabinet real responsabilitatea păstrării dosarelor rămâne la cabinet: trebuie să-și fi exportat datele înainte.
- **B. Ștergerea e refuzată cât timp cabinetul are dosar medical semnat.** Cabinetele de test se șterg complet; un cabinet real cu note semnate nu se poate șterge din buton.
- **C. Se șterge tot, mai puțin dosarul medical**, care rămâne în bază, fără cabinet. Așa face azi scriptul de curățare.
