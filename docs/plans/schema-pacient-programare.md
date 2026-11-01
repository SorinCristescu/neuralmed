# Schema unificată pacient ↔ programare (lotul 1.2)

> **Stare (2 noiembrie 2026):** livrat — #1 (spec, închis) și tichetele lui, #2–#50.

Decizii luate în interviul din 23 oct. 2026 (`/grill-with-docs`). Termenii sunt cei din `GLOSSARY.md`; decizia de fond e în `docs/adr/0001-pacientul-apartine-cabinetului.md`. Următorul pas: `/to-spec`, apoi `/to-tickets`.

## Problema

Datele unui Pacient intră prin 9 locuri, fiecare cu reguli proprii de Potrivire a pacientului, iar unele locuri modifică Fișa fără acord. Rezultatul: duplicate, fișe amestecate (copilul pe fișa mamei), date suprascrise sau pierdute, telefoane care nu se găsesc, ore greșite.

### Intrările

| # | Intrarea | Cine | Creează Pacient | Potrivirea azi |
|---|---|---|---|---|
| 1 | Apel | Recepția AI | da | `phone_hash` + nume aproximativ (`schedule/patientMatch.ts:43-77`) |
| 2 | WhatsApp | Recepția AI | da | la fel |
| 3 | Programare din calendar | Membru | da | doar telefon, cel mai vechi rând; redenumește fișa goală (`appointments.ts:447-476`) |
| 4 | „Pacient nou” | Personal clinic | da | niciuna (`patients/server/actions.ts:304-371`) |
| 5 | Asistentul medicului | Medic | da, prin programare | ca la calendar (`assistant/server/confirmActions.ts:84-91`) |
| 6 | Formulare (link, QR, tabletă) | Pacient | nu, propune | după programare |
| 7 | Portal | Pacient | nu, se leagă | primul rând nelegat după telefon (un singur format) sau email (`portal/server/actions.ts:56-72`) |
| 8 | Venit direct | Medic | prin „Pacient nou” | niciuna; vizită fără programare |
| 9 | Import CSV (lotul 3) | Cabinet | da, în masă | nu există |

### Cazurile și soluțiile

| # | Caz | Tip | Azi | Decizia |
|---|---|---|---|---|
| 1 | Mama programează copilul din calendar | fișă amestecată | ia cel mai vechi pacient de pe telefon | D2, D4 |
| 2 | Fișă goală a lui Ion, programare pentru Maria pe același număr | fișă amestecată | fișa e redenumită în Maria | D4, D11 |
| 3 | „Popescu Maria” / „Maria Popescu”, „Ștefan” / „Stefan”, „Popesu” | duplicat | calendarul nu compară nume | D2 |
| 4 | `0722…` / `+40722…` / fix `021…` | duplicat, telefon | 4 normalizatoare diferite; căutarea `like 'q%'` ratează | D3 |
| 5 | „Pacient nou” pentru cineva programat deja de AI | duplicat | nicio verificare | D6 |
| 6 | Același CNP de două ori | duplicat | `cnp_valid` nu e setat în producție, indexul unic nu se aplică | D1, D6 |
| 7 | Pacient cunoscut sună de pe număr nou | suprascriere / duplicat | telefonul e suprascris (`appointments.ts:382-402`) | D11, D14 |
| 8 | Doi adulți pe un telefon | fișă amestecată | AI presupune cel mai vechi adult | D8 |
| 9 | Pacientul își corectează datele în formular | date pierdute | doar medicul acceptă; nume, CNP, data nașterii, telefon, email ignorate (`proposal-apply.ts:42-113`) | D12 |
| 10 | Medicul de familie acceptat | date pierdute | scris în `practice_patient`, care nu are rânduri în producție | bug |
| 11 | Familie cu un telefon își face cont în portal | fișă amestecată | se leagă de primul rând liber | D13 |
| 12 | Pacient venit direct | duplicat | „Pacient nou” fără căutare; nu apare în calendar, fără formulare | D7 |
| 13 | Asistentul programează după nume | duplicat | căutare fragilă | D2 (prin lotul 1.4) |
| 14 | Medic cu browserul în alt fus orar | oră greșită | ora din browser (`calendar/dialogs.tsx:80-84`, `dnd.tsx:69-77`) | bug |
| 15 | Import CSV | duplicate în masă | — | D2 + rulare de probă (lotul 3) |
| 16 | Date de test în producție | amestec | s-a întâmplat (2.869 de cabinete) | rezolvat: `production-guard.ts` |

Același om la două cabinete = două fișe: e voit (ADR 0001), nu e o inadvertență.

## Decizii

**Cine e Pacientul**
- **D1.** Pacientul aparține Cabinetului. CNP-ul e unic în Cabinet (indexul global `patients_cnp_unique_idx` devine per cabinet; comentariile „practice-independent” se corectează). ADR 0001.
- **D2.** O singură Potrivire a pacientului, pentru toate intrările:
  1. CNP-ul, dacă există, decide;
  2. altfel telefonul **și** numele (fără diacritice, în orice ordine, cu toleranță la greșeli mici);
  3. telefonul singur nu decide niciodată;
  4. mai mulți candidați sau potrivire nesigură: un om primește lista și alege sau creează; Recepția AI creează un Pacient nou cu semnul Posibil duplicat.
- **D3.** Un singur normalizator de telefon (E.164; numerele străine acceptate), folosit la salvare, la căutare și la trimitere. Căutarea acceptă orice format.

**Intrările**
- **D4.** Dialogul de programare începe cu căutarea (nume, telefon, CNP). „Pacient nou” în dialog, cu Câmpurile minime. Dacă telefonul aparține altui Pacient: „Pe acest număr există deja X. E aceeași persoană?” → „Da, ea” / „Nu, pacient nou pe același număr”. „Trimite formularele” bifat implicit, debifabil.
- **D5.** Câmpurile minime, identice peste tot: prenume, nume, telefon. Opționale: email, CNP, data nașterii; din CNP se completează data nașterii și sexul. Restul vine din formulare sau din Fișă.
- **D6.** „Pacient nou” caută întâi (telefon + nume, CNP) și oferă Fișa existentă. CNP duplicat: mesaj clar cu legătura spre Pacientul existent.
- **D7.** Butonul „Pacient sosit” (Venit direct): caută sau creează Pacientul, creează o Programare la ora curentă cu Canalul nou „direct” și arată codul QR sau pornește sesiunea pe tabletă.
- **D8.** Recepția AI, la un număr cu mai mulți Pacienți, întreabă pentru cine e programarea înainte de orice. Mută și anulează doar Programările Pacienților de pe numărul care sună.
- **D9.** Pacient fără telefon: se trece telefonul Aparținătorului; fără niciun telefon doar la intrările făcute de oameni, cu bifa „Fără telefon” (nu primește mesaje, Fișa arată o atenționare).
- **D10.** Pacient minor (după CNP sau data nașterii): Fișa cere Aparținătorul (nume, telefon, relație). Telefonul copilului e implicit al Aparținătorului; mesajele i se adresează lui („Programarea lui Andrei…”); el completează formularele.

**Fișa se modifică doar cu acord**
- **D11.** Nimic nu se suprascrie în tăcere: nicio redenumire automată, niciun telefon schimbat de AI. Ce vine din afara Cabinetului (formulare, portal, numărul nou spus Recepției AI) devine Propunere de modificare. Programarea făcută în acel moment merge pe Fișa recunoscută.
- **D12.** Propunerea acceptată se aplică întreagă (inclusiv nume, CNP, data nașterii, telefon, email), cu diferențele vechi → nou arătate înainte. Datele de identitate le acceptă și Recepția; cele clinice doar Medicul.
- **D13.** Legarea contului din portal: dacă pe telefon sau email sunt mai mulți Pacienți, portalul cere numele și data nașterii și leagă doar Pacientul care se potrivește; altfel nu leagă nimic, pacientul vede „Cabinetul vă va contacta”, iar Recepția primește o sarcină.

**Duplicatele**
- **D14.** Semnul Posibil duplicat: pus automat (același telefon cu nume asemănător; nume identic cu aceeași dată a nașterii) sau de un Membru. Fișa arată legătura spre celălalt Pacient; lista Pacienți are filtrul „Posibile duplicate”.
- **D15.** Semnul se poate respinge („Nu sunt aceeași persoană”); perechea nu mai e semnalată.
- **D16.** Unirea fișelor: doar Personalul clinic; omul alege Fișa principală; identitatea vine de pe ea, câmpurile goale se completează din cealaltă, valorile diferite le alege omul; două CNP-uri diferite blochează unirea; Programările, vizitele, formularele și Datele clinice trec pe Fișa principală. Ireversibilă: confirmare cu numele tastat și rând în jurnal.
- **D17.** O singură dată, la lansare: telefoanele existente trec în E.164; detectarea rulează pe Pacienții existenți și pune semnul Posibil duplicat. Nicio unire automată.

**Acces** (completează decizia 1 din `plan-loturi-2026-10.md`)
- **D18.** Toți Membrii văd lista de Pacienți și pot crea Pacienți.
- **D19.** Recepția și Adminul fără rol clinic: văd Datele de identitate, Programările și **starea** formularelor (complet / lipsă), fără răspunsuri și fără Date clinice; programează. Ascunderea Datelor clinice se aplică pe server (acțiuni și tool-uri de citire), nu doar în interfață.
- **D20.** Medicul și Asistenta văd tot, ca azi.

## Bug-uri reparate pe drum (fără decizie)
- Ora programării calculată pe server, în Europe/Bucharest (calendar, mutare, drag-and-drop).
- Acțiunile din calendar (`schedule/server/actions.ts`) verifică `canSchedule`.
- Rândul `practice_patient` se creează la orice Pacient nou; medicul de familie se salvează.
- Invitațiile primesc telefonul normalizat (`appointments.ts:602` → `assign.ts:410`); se suprapune cu lotul 1.1.
- `createPatient` scrie și `tier1.user_accounts`, ca rezervarea.
- Evenimentele de analytics pentru apelurile vocale au canalul corect (`agent.ts:879, 1430`).

## Ce schimbă în model (de detaliat în spec)
- Canal nou `direct` pe `tier1.appointments.channel`.
- Indexul unic pe CNP: per cabinet (`created_by_practice_id, cnp`), aplicat pe orice CNP valid.
- Semnul Posibil duplicat și perechile respinse; jurnalul unirilor.
- Aparținătorul (există deja `patients.legal_guardian`) completat din calendar și „Pacient nou”.
- Rol de citire pentru Recepție pe tier2 (fără Date clinice).
- Migrațiile se numerotează după `git ls-files` (0094 rezervată suportului, 0096 Stripe) și se aplică doar cu acord.

## Riscuri
- Unirea fișelor e ireversibilă: confirmare, jurnal, test de izolare pentru mutarea fiecărui tabel cu `patient_id`.
- Ascunderea Datelor clinice: orice tool sau acțiune de citire uitată scurge date; testul trebuie să parcurgă toate acțiunile de citire cu rolul Recepție.
- Indexul per cabinet pe CNP poate eșua la creare dacă există deja dubluri în producție (76 de pacienți): se verifică înainte.
