# Etapa 7 — Îmbunătățiri de produs (plan)

> **Stare (2 noiembrie 2026):** livrat parțial — rămâne: 7.16 (#182). 7.1–7.15: #184, #185, #188–#192, #203, #207, #209, #211, #218, #232, #236–#242.

**Sursa:** `plan-unic.md` (etapa 7) și `plan-loturi-2026-10.md` (lotul 2).
**Inventarul:** făcut pe `main` la 7b968e7, plus date citite din producție.

## Ce am găsit

Din cele 14 puncte, aproape nimic nu e livrat. Pentru multe există însă deja baza.

| # | Punct | Stare azi |
|---|---|---|
| 1 | Pagina Azi | Listele sunt deja sus. Lipsesc rândul comun, insigna „Vezi schița” și sortarea. |
| 2 | Dialoguri | Neînceput. Doar un fișier (3 dialoguri din calendar) mai folosește `ui/dialog`, nu 29. X-ul și „Închide” ating ~30 de dialoguri. |
| 3 | Medicație în vizită | Există doar „+ Adaugă medicament” la revizuire. |
| 4 | Formulare | Arhivarea există, dar e vizibilă pe fiecare rând și nu are „Restaurează”. Tipurile de vizită se editează doar la onboarding. Nu există OCR. Bug-ul de activare, găsit: vezi 7.6. |
| 5 | Rapoarte | Neînceput. Graficele Recepției AI amestecă vocea cu WhatsApp-ul vechi și cu asistentul. |
| 6 | Facturarea către pacienți | Neînceput. **În producție: 8 facturi, toate ciorne, niciuna emisă.** |
| 7 | Prețuri | Prețurile stau în două locuri nesincronizate: `visit_types.price_cents` (3 tipuri au preț) și `settings.priceList` (gol la ambele cabinete). Recepția AI citește doar `priceList`. |
| 8 | Recepție pe subtab-uri | Totul e pe o singură pagină lungă, cu un singur „Salvează”. |
| 9 | Membri | Nu există stare, suspendare sau admin temporar. „Rol clinic” e un select editabil. |
| 10 | „Contul meu” | Regula nu e scrisă nicăieri. Exportul și ștergerea cabinetului sunt la orice admin, nu doar la titular. |
| 11 | Centrul de notificări | Inventarul și preferințele sunt gata (11 tipuri, inclusiv Mesajele noi). Lipsește redesign-ul: clopoțelul e doar un link, nu există „citit”. |
| 12 | Profil fără limbă | Neînceput (o componentă, o pagină de documentație). |
| 13 | Documentație automată | Workflow-ul `docs-drift.yml` există, dar e oprit (lipsesc secretele) și rulează încă `seed-demo.ts`. `docs:sync` nu există. |
| 14 | Restul | Vocea implicită pe demo: **gata**. Specialitatea apare în **trei forme** (`medicina_de_familie`, `medicina_familie`, „medicină de familie”). `seed-demo.ts` e încă folosit. 40 de worktree-uri, dintre care 29 deja intrate în `main`. |

## Tichetele, în ordine

Fiecare tichet are worktree și PR separat, apoi merge cu acordul tău și verificare pe demo. Partea vizuală trece prin **impeccable**.

### Grupa A — mici, fără risc (încep cu ele)

**7.1 Profil fără limbă** (S)
- Scot `LanguageToggle` din Profil.
- Comutatorul de limbă de pe landing rămâne.
- Actualizez `primii-pasi/profilul-meu.mdx` și captura de ecran.

**7.2 O singură denumire de specialitate** (S, cu migrare)
- Rămâne `medicina_familie`, forma folosită de șabloane, demo și seed-uri.
- Onboarding-ul, CNAS-ul și câmpurile text trec pe aceeași listă de slug-uri.
- Migrarea transformă „medicină de familie” din `members` și `visit_types` (2 rânduri în producție).
- Efect: un cabinet de medicină de familie primește șabloanele potrivite.

**7.3 Dialoguri** (M)
- Loc pentru X în `NMDialogHeader`.
- `NMDialogFooter` primește „Închide” implicit, care se poate dezactiva.
- Dialogurile care au deja un buton cu sens propriu nu primesc al doilea buton de închidere. Exemple: „Renunță la consultație”, „Anulează programarea”.
- Cele 3 dialoguri din calendar trec pe NM. Apoi `ui/dialog` rămâne doar pentru pagina dev.

**7.4 Pagina Azi** (S–M)
- Un singur rând pentru programări și schițe.
- Insigna „Vezi schița” apare la hover.
- Sortare după dată, cu un comutator în dreapta titlului; alegerea se păstrează în URL.
- Schițele rămân implicit „cele mai vechi întâi”.

**7.5 Regula „Contul meu”** (S)
- Exportul de date și ștergerea cabinetului: **doar titularul**.
- Ștergerea contului personal rămâne la toți, pentru dreptul de ștergere din GDPR.
- Scriu regula în documentație și în `capabilities.ts`.

### Grupa B — Formulare, Prețuri, Recepție

**7.6 Formulare: arhivare și bug-ul de activare** (S)
- „Arhivează” se mută în meniul rândului sau în pagina formularului, cu explicație.
- Apare „Restaurează” pe rândurile arhivate.
- **Bug-ul:** dacă un cabinet a arhivat copia unui formular de platformă, „Activ în toate cabinetele” îi creează una nouă la fiecare salvare. Rezolvarea: **arhivarea cabinetului câștigă**.
- Test de izolare pentru cazul acesta.

**7.7 Tipuri de vizită și tab-ul Prețuri în Organizație** (M)
- Editor pentru tipurile de vizită după onboarding: nume, durată, preț, online da/nu, activ/inactiv.
- Un tip de vizită folosit se dezactivează; nu se șterge, pentru că programările îl referă.
- O singură sursă de prețuri: `visit_types`. Recepția AI citește de acolo, iar `priceList` dispare. E gol în producție, deci nu e nimic de migrat.
- Comutatorul „Recepția AI poate comunica prețurile” se mută aici.
- Asistentul doctorului vede prețurile mereu: comutatorul privește doar ce aude pacientul.
- Deblochează 7.6: un formular legat de un tip de vizită se poate elibera.

**7.8 Recepție pe subtab-uri** (M)
- Subtab-urile:
  - Stare;
  - Număr;
  - Voce;
  - Cuvinte-cheie;
  - Trimitere formulare;
  - Mutări și anulări (fereastra de autoservire, întârzieri, programare online);
  - Tablete.
- Fiecare subtab are „Salvează” propriu.
- „Trimitere formulare”: emailul duce în portal. Portalul nu e un canal separat, ci textul o spune.
- „Mutări și anulări”: textul numește și portalul, pentru că regula e aceeași (Q13).
- Actualizez `ACCOUNT_TABS` (navigarea asistentului), ancorele `data-doc` și capturile.

**7.9 OCR pentru PDF-uri scanate** (S–M)
- Când un PDF nu are text, îl trimit la Claude ca document, cum facem deja la analize.
- Limită de pagini și mesaj despre durată.

### Grupa C — ștergeri și rapoarte

**7.10 Eliminarea facturării către pacienți** (M–L, migrare `DROP`, ușă cu sens unic)
- Întâi exportul de siguranță al `tier1.invoices`, cu scriptul de offboarding: 8 ciorne în producție, plus demo.
- Apoi șterg:
  - Organizație › Facturi și ruta PDF;
  - cron-ul `generate-invoices` și blocul financiar din raportul lunar;
  - tool-ul `getBillingStatus` al asistentului;
  - facturile din seed-ul demo;
  - testele și paginile de documentație care le privesc.
- Pe Platformă, dispare blocul „Facturi emise de cabinete”.
- Rămân neatinse: abonamentul Stripe, `billing_status` și `billing_events`.
- Migrarea `DROP TABLE tier1.invoices` vine într-un PR separat, după ce primul e pe producție.

**7.11 Rapoarte** (M)
- Tab-ul Financiar dispare (după 7.10).
- Matricea de acces:
  - medic și admin văd Rapoartele;
  - asistentul nu, iar ramura moartă din server dispare.
- Audit pe roluri: ce vede medicul (doar activitatea lui) și ce vede adminul (tot cabinetul).
- Recepția AI: doar apeluri vocale. Întrebările la asistent se numără separat de Recepție.
- Pass impeccable pe pagină.

### Grupa D — funcții noi, mai mari

**7.12 Membri** (M–L, migrare)
- Stare Activ/Suspendat:
  - un membru suspendat nu mai intră, iar sesiunile Clerk se revocă;
  - titularul și propriul cont nu se pot suspenda.
- „Rol clinic” apare ca text în listă și se schimbă dintr-un dialog „Modifică”.
- Admin temporar: bifă cu dată de expirare, plus o verificare zilnică.

**7.13 Medicație în vizită** (L, împărțit în două PR-uri)
- **a)** „Adaugă la pacient” în `/medications` (cu `?visit=`) și „adaugă și la medicația curentă” la revizuire. Scrierea trece prin audit.
- **b)** Panoul „Caută medicament” în timpul înregistrării.
  - Liniile se salvează pe vizită, deci rezistă la reîncărcarea paginii.
  - După extragere, se unesc cu ce a găsit AI-ul, fără dubluri.

**7.14 Centrul de notificări** (M, migrare pentru „citit”)
- Clopoțelul deschide un panou.
- Notificările sunt grupate și se pot marca drept citite.
- Tipuri noi: programare nouă, mutare sau anulare din portal; formular completat de pacient.
- Redesign impeccable.

### Grupa E — documentație și curățenie

**7.15 Documentație automată și ștergerea `seed-demo.ts`** (S–M)
- `docs-drift.yml` capturează din cabinetul demo, nu din `seed-demo.ts`, care scrie în baza de producție.
- Adaug `docs:sync`: recapturează și raportează textele afectate.
- Apoi șterg `seed-demo.ts` și mențiunile lui.
- Tu adaugi secretele GitHub. CI-ul e blocat oricum până la plata GitHub.

**7.16 Curățenie** (S)
- Linie de stare pe planurile vechi din `docs/plans/`.
- Ștergerea celor 29 de worktree-uri deja intrate în `main`.
- Cele 2 worktree-uri cu fișiere nesalvate le arăt întâi.

### Separat: cercetare (punctul 4e)
- Inventarul documentelor cabinetelor private din România: consimțăminte pe proceduri, fișa de consultație, bilet de trimitere, adeverință, refuz de tratament.
- Raport cu surse, apoi șabloane de platformă după ce le revede un medic.
- Fac cercetarea în fundal, în paralel cu grupa A.

## Deciziile pe care le-am luat implicit (spune-mi dacă vrei altfel)

1. **Specialitatea:** `medicina_familie` e forma unică.
2. **Arhivarea:** arhivarea făcută de cabinet bate „Activ în toate cabinetele”.
3. **Prețurile:** asistentul doctorului vede prețurile mereu; comutatorul e doar pentru Recepția AI.
4. **Facturile pacienților:** export, apoi `DROP`, fără o perioadă de „ascuns” înainte. Sunt 8 ciorne.
5. **„Contul meu”:** exportul și ștergerea cabinetului doar pentru titular; ștergerea contului personal pentru toți.
6. **Notificările noi:** cele din portal (programare, mutare, anulare) și formularul completat. Rezultatele de analize, mai târziu.
7. **Medicația din timpul înregistrării:** se salvează pe server.

## Ce nu intră
- Recepția AI v2, importul CSV, AI în Mesaje: sunt în etapa 8.
- Persona „Pacient” pe demo (#95): tichet separat, din etapa 2.

## Verificare (fiecare tichet)
- `npx tsc --noEmit`, `npm run lint`, `npm test`. Pentru schimbări de bază de date, și `test:isolation` pe baza demo.
- Migrarea: întâi pe demo, apoi pe producție. Redeploy demo din `main`. Verificare pe demo.neuralmed.io.
