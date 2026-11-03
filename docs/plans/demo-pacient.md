# Demo: persoana „Pacient” și căsuța de email simulată (#95)

> **Stare (3 noiembrie 2026):** în PR; plan aprobat pe 3 noiembrie: păstrăm trimiterea reală din #115 și adăugăm căsuța. Tichet #95 (cheia 2.14 / 2.8 în [plan-unic.md](plan-unic.md)). Deblochează #294 (ecranul împărțit Medic | Pacient la teleconsultație).

## Ce construim

- În **Configurator demo** apare a șasea persoană, **„Pacient”**: vizitatorul vede portalul ca **Vlad Munteanu**, pacientul de cardiologie al Dr. Ana Pop. Vlad are deja azi o teleconsultație cu apelul deschis, Mesaje cu recepția și o fișă completă.
- **Căsuța de email simulată**: fiecare email pe care demo-ul îl trimite unui pacient apare într-o listă din Configurator, cu emailul randat, inclusiv emailurile către adresele fictive din seed, care azi nu ajung nicăieri.

## Cum funcționează

### Persoana „Pacient”

- **Cookie-ul:** `nm_demo_persona = patient`, ca la celelalte persoane. Comutarea o face aceeași acțiune (`switchDemoPersona`) și duce la `/portal`.
- **Contextul de pacient:** pe demo, `portalContextFromClerk()` (`src/features/portal/server/actions.ts`, punctul prin care trec aproape toate căile portalului) întoarce contul seed-ului, `demoPatientClerkId(cabinet, "c01")`, nu utilizatorul Clerk real.
  - Cabinetul vine din același `ensureDemoCabinet` ca restul demo-ului: fiecare vizitator își vede propriul Vlad.
  - Fără email și fără telefon în context: nu se leagă nicio fișă după contact, se citesc doar legăturile existente.
- **Fișa lui Vlad are deja contul** (seed-ul de la 5.8 îl leagă pentru teleconsultație). Seed-ul îl va lega explicit, ca persoană a demo-ului.
- **`/portal` iese din lista blocată pe demo** (`src/lib/demo/blockedRoutes.ts`).
  - Pe demo, un vizitator care nu e în persoana „Pacient” și deschide `/portal` e trimis la Configurator, cu alegerea „Pacient”.
- **Ce nu merge cu un cont fictiv**, și cum îl tratăm pe demo:

  | Locul | Azi | Pe demo |
  |---|---|---|
  | Numele și emailul din antetul portalului | `currentUser()` | din fișa lui Vlad |
  | Profil (citire și salvare în metadatele Clerk) | Clerk | doar citire, cu nota „În demo, profilul nu se modifică.” |
  | Ieșire din cont | `useClerk().signOut` | „Înapoi la cabinet”: revine la persoana de dinainte |
  | Notificări push | abonare reală | ascunse |

- **Jurnalul de audit:** acțiunile din portal se scriu pe contul fictiv al lui Vlad, pentru că regulile bazei de date pentru portal se bazează pe el. Utilizatorul real se pierde din aceste rânduri. E doar baza demo; o notez în cod.

### Căsuța de email simulată

- **Migrația 0150** (0129 e luat): `tier1.demo_mailbox`.
  - Coloane: `practice_id`, `kind`, `recipient`, `subject`, `html`, `text`, `created_at`.
  - Se golește la resetul de noapte, ca orice tabel al unui cabinet.
  - Se aplică și pe producție, cum cere procesul, dar acolo nu se scrie niciodată.
- **Expeditorul unic** `sendPatientEmail` scrie în ea pe demo **fiecare** email către un pacient:
  - și pe cele trimise la o adresă reală;
  - și pe cele oprite pentru că adresa e fictivă sau s-a atins plafonul.
  - Garda: `isDemo()`. În afara demo-ului nu se scrie nimic, iar un test verifică asta.
- **Pagina:** Configurator demo › **Emailuri către pacienți**.
  - Lista: data, destinatarul, subiectul.
  - La click, emailul randat într-un `iframe` izolat (`sandbox`), plus varianta text.

## Decizia (3 noiembrie 2026)

**Emailurile reale din demo rămân** (#115: adrese reale, „[Demo]” în subiect, cel mult 20 pe zi), iar căsuța le arată pe toate, și pe cele către adresele fictive.

## Găsite pe drum

- Portalul ascundea o teleconsultație după ora ei de sfârșit, deși intrarea mai stă deschisă 30 de minute: pagina principală și blocul de pe pagina programării urmează acum fereastra apelului.
- Un test de izolare al pașilor din Organizație rămăsese de dinainte de apelul de test (#275).

## Teste

- **Unit:**
  - `/portal` nu mai e blocat pe demo;
  - persoana `patient` e acceptată de comutator;
  - căsuța se scrie doar pe demo;
  - randarea listei.
- **Izolare (baza demo):**
  - ca „Pacient”, portalul vede doar datele lui Vlad din cabinetul vizitatorului, niciodată ale altui cabinet demo;
  - un email trimis pe demo apare în căsuța cabinetului lui.
- **Browser, pe demo.neuralmed.io:**
  - comut pe „Pacient”: portalul lui Vlad, cu teleconsultația de azi, Mesajele și fișa;
  - mut o programare din cabinet: emailul apare în căsuță.

## Documentație

- Configurator demo: persoana „Pacient” și căsuța de email.
- Ce este simulat: emailurile și portalul.
- `InDemo` pe paginile despre portal, inclusiv „Ce vede pacientul” de la telemedicină.

## Nu intră aici

- Ecranul împărțit Medic | Pacient și QR-ul: #294, imediat după.
- Alți pacienți ca persoane (familia, aparținătorul).
