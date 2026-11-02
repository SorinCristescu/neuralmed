# Plan unic NeuralMed (din 24 oct. 2026)

> **Stare (2 noiembrie 2026):** în lucru — deschise: #66 (etapa 2), #67 (etapa 3), #95, #148; etapa 5 (telemedicina) neîncepută.

Înlocuiește `docs/plans/plan-loturi-2026-10.md`. Preia tot ce a rămas din el, fără părțile cu WhatsApp, și adaugă comunicarea doar prin portal și email.

- **Decizia de fond:** `docs/adr/0002-fara-whatsapp-doar-portal-si-email.md`.
- **Termenii** sunt cei din `GLOSSARY.md`: Cont de pacient, Persoană în grijă, Portalul pacientului, Mesaj, Câmpuri minime, Legarea contului.
- **Deciziile Q1–Q30** vin din interviul din 24 oct. (`/grill-with-docs`).
- **Telemedicina** (Q31–Q51) are planul ei: `docs/plans/telemedicina.md`.
- **Următorul pas:** `/to-spec` pentru etapele 1 și 2, apoi `/to-tickets`.

## Reguli de lucru (din memorie)
- Fiecare livrare se face în worktree propriu (`../neuralmed-<task>`).
- Pentru funcțiile mari: plan scurt în `docs/plans/` și se așteaptă acordul.
- Migrațiile se numerotează după `git ls-files`.
- Migrațiile se aplică fără să mai întreb, după CI verde: întâi demo, apoi producție. Merge-urile cer acordul tău.
- O livrare e gata doar când migrația e aplicată pe producție și pe demo, demo-ul e redeployat din `main` și funcția e verificată pe demo.neuralmed.io.
- Șabloanele de email trec prin skill-ul `email-template` și se aprobă pe previzualizare.
- Partea vizuală trece prin skill-ul **impeccable**.

## Ce s-a livrat deja din planul vechi
- **Lotul 1.2, schema pacient ↔ programare:** #2–#16, #19, #36–#38, #40, #41, #46. Au mai rămas #49 și spec #1.
- **Lotul 1.1, comunicare:** formatul E.164 și STOP, #51 („da” la memento), #52 (mementourile după mutare), #53 („confirmată” doar la rezervări), #54 (fără 112 la follow-up, expeditorul din asistent).
- **Mărunte:** Pacient sosit, dialogul QR, eliminarea chestionarului de feedback din Azi.

## Ce iese din plan
| Element | De ce |
|---|---|
| #55: follow-up-urile vechi prind mesajele noi; coada WhatsApp | follow-up-ul și coada WhatsApp dispar |
| #59: linkul de formulare în șablonul WhatsApp | nu mai există șabloane |
| #39: șabloanele WhatsApp numesc minorul | la fel |
| 1.7 „WhatsApp real” și acțiunea ta „expeditor WhatsApp Business” | ADR 0002 |
| Riscul „șabloane Meta” din vechiul 1.3 | ADR 0002 |

## Decizii

### Păstrate din planul vechi (adaptate)
1. **Acces la pacienți:** toți Membrii văd lista și pot crea Pacienți; Recepția nu vede Date clinice.
2. **Rezumatul vizitei:** medicul alege la confirmarea notei (comutator oprit implicit). Rezumatul apare **în portal**, iar emailul doar îl anunță.
3. **Mutare sau anulare**, de oriunde ar veni: pacientul primește un email, iar mementoul se recalculează.
4. **La o Programare nouă:**
   - un singur email de confirmare, cu formularele dacă e cazul;
   - un singur memento cu 24 h înainte, cu formularele doar dacă mai lipsesc.

### Canale (Q1–Q4, Q7)
- WhatsApp dispare în ambele sensuri și se **șterge din cod**. Pentru o eventuală revenire, rămâne în istoricul git.
- **Recepția AI rămâne doar la telefon.** Nu există SMS.
- **Portalul e sursa** oricărei comunicări:
  - confirmarea, mutarea, anularea și mementoul pleacă **mereu** pe email;
  - push-ul vine în plus, dacă e activat.
- **Emailurile nu conțin niciodată Date clinice.** Conțin doar „Aveți un document nou” și un link spre portal. Ora, medicul și cabinetul pot apărea în email.
- **Pacientul fără email:**
  - primește prin emailul și contul **Aparținătorului**;
  - altfel e marcat „Fără email” și nu primește nimic automat.

### Contul de pacient (Q5, Q8–Q11, Q18–Q20, Q29)
- **Toți Pacienții au cont.** Sistemul îl creează la înregistrarea Pacientului, iar Pacientul intră cu cod pe email, fără parolă. Oricine își poate face cont și direct pe neuralmed.io.
- **Emailul intră în Câmpurile minime**, la toate intrările.
  - Excepție: bifa „Fără email”, vizibilă, fără cont.
  - Pacienții existenți fără email apar în lista „Lipsește emailul”, fără completare automată.
- **Un Cont de pacient aparține unui om**. Vede toți Pacienții care îl reprezintă, în orice Cabinet, plus **Persoanele în grijă**.
- **Legarea se face automat**, după emailul verificat:
  - mai multe nume pe același email → portalul întreabă „eu / în grija mea / nu-l cunosc”;
  - „nu-l cunosc” → legătura se rupe, iar Cabinetul primește sarcina „Email greșit la pacient”.
- **Contul făcut direct**, fără niciun Cabinet:
  - portalul arată „Încă nu sunteți pacientul unui cabinet NeuralMed”;
  - omul își completează profilul o singură dată;
  - la legare, profilul ajunge la Cabinet ca **Propunere de modificare**.
- **Contul vede doar Cabinetele unde omul e deja Pacient.** Excepție: marketplace-ul de Teleconsultații din etapa 5 (Q32).

### Portalul (Q13, Q15, Q21–Q24, Q26–Q27)
- **Programări:**
  - Confirm prezența, Mut, Anulez;
  - Programare nouă, cu un interval liber ales de pacient.
- **Setări per Cabinet:**
  - tipurile de vizită care se pot programa online;
  - termenul pentru mutare și anulare (implicit 24 h; după el, doar la telefon).
- **Formulare:**
  - se completează în portal, iar linkurile fără cont `/f/…` dispar;
  - tableta din Cabinet rămâne fără cont.
- **Mesaje:**
  - doar între Pacient și **Recepție**, pentru chestiuni administrative, fără nimic clinic;
  - bannerul permanent: „Doar pentru programări și întrebări administrative. Nu scrieți simptome sau întrebări medicale. Pentru urgențe sunați la 112.”;
  - Recepția are butonul „Răspuns standard: programați o consultație”;
  - fără AI în Mesaje în prima versiune.
- **Fișa:** vizite cu rezumat, rețete, rezultate de analize (valorile doar în portal), documente, consimțăminte.
- **Follow-up:** un chestionar scurt în portal, anunțat pe email și push. Clasificarea și sarcinile pentru medic rămân.
- **Rechemare:** emailul „E timpul pentru control”, doar cu consimțământ de contact.
- **Ce poate opri pacientul:**
  - poate opri push-ul și rechemarea;
  - nu poate opri emailurile despre Programări și despre documente noi.
- **PWA:** se numește „NeuralMed”, cu numele Cabinetului în interior. Aplicația Membrilor rămâne separată.

### Telefon, email, demo (Q12, Q25, Q28)
- **Programarea la telefon:**
  - Recepția AI cere emailul și îl repetă literă cu literă;
  - dacă nu reușește, Programarea se face oricum, iar Recepția primește sarcina „Lipsește emailul”.
- **Emailurile:**
  - expeditorul e „Cabinet X (prin NeuralMed)”, de la `programari@neuralmed.io`;
  - un răspuns dat direct la email nu ajunge la nimeni, iar emailul trimite spre portal;
  - `office@` rămâne pentru emailurile platformei.
- **Demo:**
  - persoana nouă **„Pacient”** în Configurator;
  - emailurile apar într-o **căsuță de email simulată** și nu pleacă.

### Nota de la medic (Q30)
- Mesajul pe care medicul îl aprobă în asistent devine o **Notă de la medic** în Fișa din portal, anunțată pe email. Nu e un Mesaj.

## Ordinea (Q16)

| Etapa | Ce | Mărime |
|---|---|---|
| 1 | Comunicare pe email + ștergerea WhatsApp | mediu |
| 2 | Portalul pacientului | mare |
| 3 | Asistentul doctorului (vechiul 1.4) | mare |
| 4 | Stripe și GDPR (vechiul 1.8), onboarding cabinet și membru (vechiul 1.9) | mare |
| 5 | Telemedicina, v1 (`docs/plans/telemedicina.md`) | mare |
| 6 | Landing (vechiul 1.10), cu telemedicina | mare |
| 7 | Îmbunătățiri de produs (vechiul lot 2) | mic-mediu, independente |
| 8 | Mai târziu (vechiul lot 3 + noutăți) | mare |
| În paralel | Recepția vocală în producție (vechiul 1.6), starea formularelor pe card (vechiul 1.5), #49, spec #1 | mic |

## Etapa 1 — Comunicare pe email și ștergerea WhatsApp

### 1.1 Emailurile programării
Pe skill-ul `email-template`, cu previzualizare aprobată de tine, de la `programari@neuralmed.io`:
- **confirmarea Programării**, din orice Canal: calendar, telefon, portal, Venit direct (fără email pe loc);
- **mutare și anulare**, inclusiv cele făcute de Recepția AI sau de Recepție;
- **mementoul cu 24 h înainte**, cu butoanele Confirm prezența / Mut / Anulez și formularele doar dacă lipsesc. Mementoul T-2h dispare.
- **Absorbite:** #56 (mementoul pe email) și decizia 4.
- Până la etapa 2, butoanele duc la pagini publice cu token, care se înlocuiesc în etapa 2.
- Recepția AI spune „primiți confirmarea pe email”, nu „pe WhatsApp”.

### 1.2 Siguranța trimiterilor
- **#57 Jurnalul emailurilor trimise:** ce, cui, când, rezultatul Resend; vizibil în Platformă.
- **#58:** invitația care eșuează nu mai e reîncercată la nesfârșit.
- **Verificarea consimțământului de contact** înaintea oricărui email care nu ține de o Programare: rechemare, automatizări.

### 1.3 Emailul în Câmpurile minime
- Emailul e obligatoriu la toate intrările: calendar, „Pacient nou”, Pacient sosit, tabletă.
- Excepția „Fără email” e o bifă cu motiv, vizibilă pe Fișă.
- **Recepția AI** cere emailul și îl repetă literă cu literă; dacă nu reușește, Recepția primește sarcina „Lipsește emailul”.
- Lista **„Lipsește emailul”** apare în Pacienți (Q29).

### 1.4 Ștergerea WhatsApp
- **Cod:**
  - webhook-ul `twilio/whatsapp`;
  - agentul de chat (`runReceptionAgent` pe WhatsApp, `staging` pe canalul whatsapp);
  - triajul pe WhatsApp, STOP/START;
  - coada din afara ferestrei de 24 h (`queueOutboundMessage`, `flushQueuedOutbound`);
  - `sendTwilioWhatsApp`, `sendPracticeWhatsApp`, `outboundSenderFor`, variabilele de șablon;
  - trimiterile WhatsApp din `send-reminders`, `send-followups`, `generate-visit-summary`, `labs.ts`, `send-invitations`/`dispatch`, `formStep`, plus `confirmActions` (până la Nota de la medic din etapa 2, mesajul din asistent nu se mai poate trimite);
  - `reconfirm.ts` (înlocuit de butonul Confirm prezența).
- **Platformă:** coloana și comutatorul „WhatsApp” din Clienți (serviciul „voce” rămâne).
- **Demo:** firele WhatsApp din seed și blueprint, `blockedRoutes`, laboratorul de recepție.
- **Texte:**
  - fallback-ul vocal „scrieți-ne pe WhatsApp”;
  - prompturile Recepției AI;
  - consimțământul „telefon, SMS sau WhatsApp”;
  - eticheta din portal;
  - marketingul, inclusiv afirmațiile despre SMS;
  - `TaskList`, `SelfServiceWindowCard`, `ConsentDialog`, `PatientFormsCard`, `schedule/channels.ts`, rapoartele.
- **Documentație:**
  - `comunicare-cu-pacientii/whatsapp.mdx` se șterge;
  - celelalte ~25 de pagini care pomenesc WhatsApp se rescriu;
  - pagina nouă „Comunicarea cu pacienții”, cu cronologia emailurilor (livrabilul vechiului 1.3).
- **Baza de date:**
  - migrare care șterge `cabinet_telephony.whatsapp_sender_id`, `practices.whatsapp_enabled` și `platform_service_switch.whatsapp_enabled`;
  - valorile istorice `'whatsapp'` din `appointments.channel`, `consents.method` și `documents.delivered_via` rămân pentru rândurile vechi, dar nu se mai pot scrie;
  - `conversations` rămâne pentru apelurile vocale.
- **Între etapa 1 și etapa 2:**
  - follow-up-ul nu se mai poate programa; ecranul spune „vine în portal”;
  - rezultatele de analize nu se mai anunță pacientului, ci rămân doar la medic;
  - azi asta nu afectează pe nimeni, pentru că singurul cabinet real e încă în configurare.
- **Tichete:**
  - se închid ca „wontfix”: #55, #59, #39;
  - #50 (lotul 1.1) se închide cu trimitere la acest plan.

## Etapa 2 — Portalul pacientului
Partea vizuală se face întâi cu `/prototype` și impeccable, pe telefon (mobile-first), apoi codul.

### 2.1 Contul de pacient
- **Modelul:** un Cont de pacient ↔ mai mulți Pacienți. Azi `patients.clerk_user_id` e unic, deci e nevoie de o tabelă de legătură cu rolul „eu” / „în grija mea”.
- **Crearea automată** a contului (utilizator Clerk fără parolă, intrare cu cod pe email) la înregistrarea Pacientului și la completarea emailului.
- **Legarea automată** după emailul verificat, cu întrebarea „eu / în grija mea / nu-l cunosc” și sarcina „Email greșit la pacient”.
- **Contul făcut direct pe neuralmed.io:**
  - primul pas al sign-up-ului: „Sunt pacient” / „Sunt cabinet sau medic”, mutat aici din vechiul 1.9;
  - profilul se completează o singură dată și devine Propunere de modificare la legare.
- **Emailul de bun venit** (`email-template`).

### 2.2 PWA și push
- Un manifest pentru portal („NeuralMed”, pornește în `/portal`) și service worker.
- Abonamente push legate de Contul de pacient. Azi push-ul există doar pentru Membri.
- Invitația de instalare, cu pașii pentru iPhone (push doar după „Adaugă pe ecranul principal”).
- **Preferințe:** push oprit sau pornit, rechemare oprită sau pornită.

### 2.3 Programări în portal
- Lista Programărilor din toate Cabinetele, cu Confirm prezența / Mut / Anulez și termenul Cabinetului.
- **Programare nouă:** tipurile de vizită permise online și intervalele libere. Canalul e „portal”.
- **Setările în Organizație:** tipurile de vizită care se pot programa online și termenul pentru mutare și anulare.
- Butoanele din emailuri duc aici; paginile cu token din etapa 1 dispar.

### 2.4 Formulare în portal
- Formularele de completat, per Programare și per Persoană în grijă.
- Invitația pe email duce în portal; `/f/…` și `intake/…` dispar.
- Tableta din Cabinet rămâne.

### 2.5 Mesaje cu Recepția
- **În portal:** firul cu fiecare Cabinet, cu bannerul permanent.
- **În aplicația Cabinetului:** căsuța „Mesaje” pentru Recepție și Admini, cu necitite și notificare în clopoțel și pe push, plus butonul „Răspuns standard: programați o consultație”.
- Mesajele nu sunt Date clinice și nu le vede Personalul clinic.

### 2.6 Fișa în portal
- Există deja: vizitele cu rezumat, rețetele (PDF), consimțămintele, declarațiile.
- **Nou:**
  - rezultatele de analize, după ce medicul le confirmă;
  - documentele;
  - pentru fiecare document nou, un anunț pe email și push.
- **Follow-up:** chestionar în portal, anunțat pe email și push; clasificarea și sarcinile pentru medic rămân.
- **Nota de la medic** (Q30): mesajul aprobat de medic în asistent apare în Fișa din portal, anunțat pe email și push.

### 2.7 Rechemare pe email
Emailul „E timpul pentru control”, doar cu consimțământ de contact și cu dezabonare. Înlocuiește sarcina internă de azi.

### 2.8 Demo și documentație
- Persoana „Pacient” în Configurator și căsuța de email simulată.
- Paginile din documentație despre portal, cont, Mesaje și programarea online.

## Etapa 3 — Asistentul doctorului (vechiul 1.4, neschimbat)
- **Pacientul:**
  - căutare fără diacritice, în orice ordine a numelor, pe toți Pacienții Cabinetului;
  - candidații vin cu id;
  - „acest pacient” se ia din ecran.
- **Memorie:** istoricul turelor păstrează rezultatele tool-urilor.
- **Viteză:** streaming (SSE), prompt caching, tool-uri în paralel, modelul ales după tipul întrebării (ID-urile se verifică cu skill-ul claude-api).
- **Corecții:** ora în Europe/Bucharest în `getSchedule` și `findAppointment`.
- **Date noi:** medicație, alergii, diagnostice, documente, răspunsuri la formulare.
- **Protecții:** limită de rată, `requireTier`, set de evaluare de 30–50 de întrebări rulat în CI.
- Tool-ul „mesaj către pacient” propune o Notă de la medic (Q30).

## Etapa 4 — Stripe, GDPR, onboarding (vechile 1.8 și 1.9)

> Planul detaliat, cu deciziile din 2 noiembrie 2026: `docs/plans/etapa-4.md`. Textul de mai jos e versiunea inițială.
- **Stripe:** mut munca din `neuralmed-stripe-onboarding` pe codul actual, fixez versiunea de API, testez în sandbox, migrarea Stripe.
- **GDPR:**
  - mut `feat/gdpr-legal` pe codul actual;
  - **actualizez DPIA și registrul de operatori**: Twilio rămâne doar pentru voce, WhatsApp/Meta iese, apar push-ul (Apple, Google) și Contul de pacient.
- **Onboarding cabinet:** wizard-ul redesenat cu impeccable, inclusiv pasul de plată.
- **Membru invitat:**
  - `__clerk_ticket` sare peste alegere (bug: azi ajunge la „Creați cabinetul”);
  - audit al emailului de invitație;
  - onboarding scurt (profil, parafă pentru medic).

## Etapa 5 — Telemedicina, v1
Planul separat: `docs/plans/telemedicina.md`. Depinde de etapele 2 (Contul de pacient, portalul) și 4 (Stripe).

## Etapa 6 — Landing (vechiul 1.10)
- Audit impeccable, direcție vizuală aprobată, texte noi de la tine.
- Capturi reale în locul celor 23 de `ScreenshotPlaceholder`, prin pipeline-ul de documentație.
- Mesajul central: pacientul are aplicația lui, fără WhatsApp, și poate face Teleconsultații.

## Etapa 7 — Îmbunătățiri de produs (vechiul lot 2)
1. **Pagina Azi:**
   - „Programările de azi” și „Schițe de revizuit” sus;
   - aceeași componentă de rând;
   - insigna „Vezi schița” la hover;
   - sortare după dată.
2. **Dialoguri:**
   - spațiu pentru X;
   - „Închide” în `NMDialogFooter`;
   - dialogurile din calendar mutate pe NM (29 de fișiere).
3. **Medicație în vizită:**
   - panoul „Caută medicament”;
   - linii păstrate în înregistrare;
   - „adaugă și la medicația curentă”;
   - „Adaugă la pacient” în `/medications`.
4. **Formulare:**
   - „Arhivează” discret, cu „Restaurează”;
   - repar activarea în toate cabinetele;
   - tipurile de vizită editabile;
   - OCR pentru PDF-uri scanate;
   - cercetare: documentele cabinetelor private din România ca șabloane de platformă.
5. **Rapoarte:**
   - audit de metrici pe roluri;
   - impeccable;
   - matrice de acces;
   - fără tab-ul Financiar;
   - metricile Recepției AI doar pentru voce.
6. **Eliminarea facturării către pacienți**, cu migrare `DROP` după un export de siguranță. Abonamentul Stripe rămâne.
7. **Tab-ul Prețuri în Organizație:**
   - o singură sursă, `visit_types`;
   - comutatorul „Recepția AI poate comunica prețurile”.
8. **Recepție, subtab-uri:**
   - Stare, Număr, Voce, Cuvinte-cheie;
   - Trimitere formulare (doar email și portal);
   - Mutări și anulări (aceleași setări ca la portal, Q13);
   - Tablete.
9. **Membri:**
   - Activ/Suspendat;
   - „Rol clinic” informativ;
   - Admin temporar.
10. **„Contul meu”:** regula documentată.
11. **Centrul de notificări:**
    - inventar;
    - tot ce e activ în preferințe, inclusiv Mesajele noi;
    - redesign impeccable.
12. **Profil:** fără opțiunea de limbă.
13. **Documentație actualizată automat:** `docs:sync`, workflow-ul `docs-drift.yml`.
14. **Restul:**
    - vocea implicită pe demo;
    - nepotrivirea de specialitate;
    - ștergerea `seed-demo.ts`;
    - antetele planurilor vechi;
    - curățenia worktree-urilor.

## Etapa 8 — Mai târziu
1. **Recepția AI v2**, doar voce (spec pe `docs/receptie-ai-v2`). Depinde de recepția vocală în producție.
2. **Import CSV/Excel** (cu `migrare-date.md`). Emailul devine coloană obligatorie, cu excepția „Fără email”.
3. **Lista publică pentru consultațiile la cabinet.** Pentru Teleconsultații, lista vine în etapa 5 (Q32 o aduce înainte față de Q17).
4. **AI în Mesaje** (Q14).
5. **Restul:** suport cabinete, recepție autoservire, automatizări C–E, e-rețeta CNAS, documentație contextuală, piața SUA.

## În paralel, oricând
- **Recepția vocală în producție:**
  - releul pe Fly și `VOICE_STREAM_URL`;
  - apel de test;
  - cere acordul tău pentru deploy.
- **Starea formularelor pe cardul din calendar:** formulare complete / în așteptare / la cabinet, plus rubrica „Formulare” din dialog.
- **#49:** declarația Aparținătorului pentru o fată.
- **Spec #1:** se închide când etapa 1.3 aliniază ultimele intrări.

## Acțiunile tale
- Adresa `programari@neuralmed.io` în Resend (domeniul e deja verificat; de confirmat la livrare).
- Dezactivarea expeditorilor WhatsApp din consola Twilio, dacă există.
- Aprobarea șabloanelor de email pe previzualizare.
- Din planul vechi:
  - activarea chestionarului de pre-consultație;
  - ștergerea organizațiilor Clerk vechi;
  - verificările Stripe și rambursarea Twilio;
  - contul Stripe live;
  - datele firmei;
  - secretele GitHub pentru documentație;
  - decizia pentru Supabase Pro.

## Verificare (pentru fiecare livrare)
- `npx tsc --noEmit`, `npm run lint`, `npm test`.
- `npm run test:isolation` în CI.
- `docs:lint`.
- Verificare în Chrome pe demo.
- **Pentru emailuri:** rulare pe demo cu adresa ta, plus jurnalul de trimiteri.
- **Pentru portal:** PWA instalat pe un iPhone și un Android reale, cu push primit.
- **Pentru asistent:** setul de evaluare, înainte și după.
- Migrațiile se probează pe demo într-o tranzacție anulată.
