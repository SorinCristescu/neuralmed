# Textele landing-ului, adaptate la ce face aplicația

**Ciornă, 29 oct. 2026.** Etapa 6, pasul 2.
**Sursa adevărului:** codul de pe `origin/main` 8a05c3c și auditul din `docs/plans/landing-audit.md`.

## Reguli
- **Fiecare afirmație are o dovadă în cod**, notată sub secțiune („Dovezi”). Dovezile rămân în acest document și nu apar pe site.
- **Fără cifre nemăsurate.** Rămân doar cifrele adevărate prin construcție: prețurile, termenul implicit de 24 h, „0 note fără confirmarea ta”.
- **Funcțiile legate de plan își spun planul:** Scrib AI e pe Professional, Recepția AI pe Premium.
- **Adresarea e „tu”** peste tot (D5).
- **Termenii vin din `GLOSSARY.md`:**
  - Cabinet (nu „clinică”), Pacient, Recepția AI, Portalul pacientului, Cont de pacient, Persoană în grijă, Mesaj, Notă de la medic, Venit direct;
  - „confirmi nota”, nu „semnezi”, pentru Scrib AI (D7 și audit §3.2).
- **Textele sunt doar în română.** Varianta EN se traduce după aprobare, odată cu aplicarea în pagini (D6).

## Deciziile folosite (din raport, până le schimbi tu)
| | Decizia |
|---|---|
| D1 | Recepția AI apare ca funcție Premium, fără „sună acum numărul demo”. Textul devine pe deplin adevărat după #105 (releul în producție). |
| D2 | `/raportare` devine **Rapoarte**, adică ce există în `/reports`. SIUI apare doar ca „în lucru”. Facturarea către pacienți nu se mai promovează. |
| D3 | Ava rămâne personajul paginii, dar e **doar asistentul medicului**. |
| D4 | Al doilea CTA devine „Creează cont”, nu „Începe gratuit”. |
| D5 | „Tu” pe toate paginile. |
| D6 | EN după aprobarea RO. |
| D7 | Fără cifre nemăsurate. |

**Navigația nouă:** Scrib AI · Asistent · Recepție · Pacienți · Rapoarte · Prețuri · Contact

---

## 1. `/` Acasă

**Metadata**
- **Titlu:** NeuralMed — mai puțin timp pe documentație, mai mult timp cu pacientul
- **Descriere:** Scrib AI schițează nota consultației pe formularul cabinetului tău. Asistentul îți răspunde despre pacienți și agendă. Pacienții au aplicația lor pentru programări, formulare și fișă. Tu confirmi, tu decizi.

### Hero
- **Etichetă:** Platforma NeuralMed
- **H1:** Mai puțin timp pe documentație. Mai mult timp cu pacientul.
- **Lead:** Consultația devine o schiță de notă pe formularul tău. Asistentul îți răspunde despre pacienți și agendă. Pacienții își confirmă, mută și fac programările din aplicația lor. Tu confirmi fiecare câmp și fiecare acțiune.
- **CTA:** Programează demo · Creează cont
- **Card flotant 1:** Scrib · schița notei e gata de confirmat
- **Card flotant 2:** Pacient · a confirmat prezența din email
- **Captură:** `dashboard/overview`. Legendă: „Azi: programările zilei, schițele de confirmat și ce mai lipsește înaintea vizitelor.”

> Dovezi:
> - `ReviewQueue`, `TodayAppointments`, `ReadinessPanel` (`src/app/(practice)/dashboard/page.tsx`);
> - Confirm prezența din email (`src/features/schedule/server/action-link.ts`);
> - portalul (`src/app/(patient)/portal/programari`).

### Banda de cifre (înlocuiește StatRow)
Patru afirmații fără cifre inventate:

| Mare | Mic |
|---|---|
| 0 | note care intră în fișă fără confirmarea ta |
| 24 h | înainte, pacientul primește mementoul cu Confirm / Mut / Anulez |
| 1 cont | pentru pacient, în toate cabinetele unde e programat |
| RO | transcriere, asistent și recepție în română |

> Dovezi:
> - `review-gate.ts` și `confirm.ts`;
> - `send-reminders.ts`;
> - legătura cont–Pacienți (#82);
> - `language_code=ro` (`scribe-batch.ts`) și promptul Recepției AI.

### 02 Ce face: „Patru părți. O singură fișă a pacientului.”
- **Lead:** Fiecare parte scrie în aceeași fișă, iar ce vine din afara cabinetului ajunge la tine ca propunere, nu direct în fișă.
- **Scrib AI** · *Professional*: Înregistrezi consultația cu acordul pacientului. După vizită, primești schița notei pe formularul cabinetului, cu citatul din transcriere lângă fiecare câmp. O confirmi câmp cu câmp.
- **Asistentul medicului:** Îl întrebi, scris sau cu voce, despre programul zilei și despre pacienții tăi: istoric, medicație, alergii, analize. Programează, mută sau anulează doar după ce confirmi.
- **Pacienții:** Primesc confirmarea și mementoul pe email și au aplicația lor. Acolo își confirmă, mută și fac programări, completează formularele, îți scriu la recepție și își văd fișa.
- **Recepția AI** · *Premium*: Preia apelurile la care nu răspunde nimeni. Programează, mută sau anulează la telefon, în română, și îți lasă o sarcină când e nevoie de un om.
- **Diagrama:** SCRIB AI · ASISTENT · PACIENȚI · RECEPȚIA AI → FIȘA PACIENTULUI. Scot nodul RAPORTARE.

> Dovezi:
> - Propuneri de modificare (`record-projection.ts`);
> - Scrib (`process-visit-recording.ts`, `FieldReview.tsx`, `extraction.ts` regula 2);
> - asistentul (`tools.read.ts`, `tools.clinical.ts`, `tools.write.ts`, `confirmActions.ts`);
> - portalul (#86–#93);
> - Recepția AI (`carriers.ts`, `agent.ts`, `requireTier("premium")`).

### 03 O zi: „O zi cu NeuralMed.”
1. **07:40 — Pacientul își confirmă prezența.** Mementoul de ieri are butoanele Confirm prezența / Mut / Anulez. Un click, iar agenda se actualizează.
2. **09:15 — Consultația, înregistrată.** Pacientul și-a dat acordul o singură dată, la cabinet sau pe tabletă. Pornești înregistrarea și vorbești cu pacientul, nu cu ecranul.
3. **09:40 — Schița, între pacienți.** Câteva minute după vizită, schița notei e în coada ta: anamneză, examen, diagnostic și plan, pe formularul tău, fiecare câmp cu sursa lui din transcriere. Confirmi, corectezi sau respingi.
4. **12:00 — „Ce arată analizele doamnei Popescu?”** Asistentul îți arată valorile noi lângă cele anterioare. Dacă îi ceri un control peste trei luni, îți propune ora și o programează după ce confirmi.
5. **18:30 — Recepția e închisă, telefonul nu.** *Premium.* Un pacient sună. Recepția AI îi găsește un loc, îi cere emailul și i-l repetă literă cu literă, apoi îi citește programarea și așteaptă „da”.
6. **A doua zi — Pacientul și-a deschis aplicația.** Sumarul vizitei pe înțelesul lui, Nota ta de la medic și chestionarul de follow-up. Emailul doar îl anunță: în email nu ajung niciodată date clinice.

- **Capturi:**
  - `reception/email-confirmation` (telefon): „Mementoul, așa cum îl primește pacientul.”
  - `scribe/review`: „Revizuirea: câmpurile propuse și citatele din transcriere.”

> Dovezi:
> - `AppointmentButtons.tsx`;
> - consimțământul `audio_recording` (`capture.ts:204-215`, tableta `kiosk/server/session.ts`);
> - „în câteva minute” (`CaptureView.tsx:366`);
> - `getPatientLabs`, `proposeBooking`;
> - `bookingEmail.ts` și promptul P9–P10;
> - `generate-visit-summary.ts`, Nota de la medic (#92), follow-up (#93), ADR-0002.

### 04 Ecranele: „Construit pentru cabinet, nu pentru IT.”
- **Lead:** Rulează în browser, pe calculator, tabletă sau telefon. Inviți medicii și echipa, iar fiecare vede doar ce îi permite rolul.
- **Capturi:**
  - `patients/record`: „Fișa pacientului: istoric, analize, documente, consimțăminte.”
  - `schedule/agenda`: „Agenda pe medic, cu sursa fiecărei programări: telefon, recepție, portal, venit direct.”
  - `portal/home` (telefon, nou): „Aplicația pacientului: programările și ce are de completat.”

> Dovezi:
> - roluri și RLS (`capabilities.ts`);
> - tab-urile Fișei (`tabs.ts`);
> - `channels.ts`;
> - portalul.

### 05 Încredere: „Decizia clinică rămâne a medicului. Întotdeauna.”
- **GDPR din arhitectură:** Consimțământ înregistrat per pacient. Date găzduite în UE. Datele clinice ale unui medic nu le vede nici administratorul cabinetului.
- **Nimic în fișă fără tine:** Schițele Scrib AI, răspunsurile la formulare și modificările propuse de pacient ajung la tine ca propuneri. Nota confirmată nu se mai modifică, doar se completează.
- **Jurnal de acces:** Cine a deschis fișa, cine a schimbat ce și când. Îl exporți din Rapoarte.
- **Se prezintă ca asistent:** La telefon, Recepția AI spune de la prima frază că e un asistent automat. Asistentul nu dă diagnostice și nu recomandă tratamente.

> Dovezi:
> - `consent.ts`, `fra1` și Supabase UE;
> - RLS pe medic (`PRODUCT.md` §4);
> - `record-projection.ts`;
> - `confirm.ts` (completări);
> - `compliance.ts` (jurnalul de acces CSV);
> - `reception-voice.ts:93-98`;
> - setul de evaluare al asistentului.

### 06 Referințe
- **Titlu:** „Ce spun medicii care pleacă acasă la timp.”
- Rămân cele 3 citate, după decizia ta.
- **Corectură:** Dr. E. Popa întreabă „cine n-a mai venit la control de 6 luni?”, nu „cine a depășit monitorizarea”. Asistentul face asta cu `getRecallList`. Cer acordul autorului pentru noua formulare sau las citatul exact cum l-a spus.

### 07 Prețuri: „Un abonament lunar pe cabinet.”
- Starter €149 · Professional €349 (cu Scrib AI) · Premium €599 (cu Recepția AI la telefon).
- **Mic:** fără TVA, fără contract, locul medicului titular inclus.
- **CTA:** Vezi planurile

### 08 Întrebări frecvente
- **Pune asistentul diagnostice sau recomandă tratamente?**
  Nu. Răspunde din datele din fișă și propune acțiuni administrative (programări, Nota de la medic). Decizia clinică e a ta.
- **Cât durează până pornim?**
  Contul, cabinetul și echipa se fac în aceeași zi, din browser. Recepția AI (Premium) are nevoie de un număr de telefon alocat de noi. Pentru numerele din România, alocarea durează câteva zile lucrătoare. Apoi activezi redirecționarea de pe telefonul cabinetului.
- **Unde sunt stocate datele pacienților?**
  În UE, criptate, separate pe cabinet. Transcrierea se face fără păstrare la furnizor, iar textul ajunge anonimizat la modelul care scrie schița.
- **Funcționează cu formularele pe care le folosim deja?**
  Da. Încarci formularul (PDF sau document), iar NeuralMed îl transformă într-un formular editabil. Scrib AI scrie apoi schița pe el.
- **Pot începe fără Scrib AI?**
  Da. Starter are agenda, fișa, formularele, documentele, asistentul și aplicația pacientului. Scrib AI vine în Professional.

> Dovezi:
> - non-goals (`PRODUCT.md` §8);
> - `provisioning.ts:39-41`, `forwarding.ts`;
> - redactarea, ZRM;
> - `draft-form-from-upload.ts`;
> - `plans.ts`, `requireTier`.

### CTA final
- **Titlu:** „Vezi NeuralMed pe formularele cabinetului tău.”
- **Text:** O oră online sau, în București, la cabinet. Trimite-ne dinainte un formular și îl vezi completat de Scrib AI.
- **Butoane:** Programează demo · Creează cont

---

## 2. `/scrib-ai` Scrib AI · *Professional*

**Metadata**
- **Titlu:** Scrib AI — nota consultației, schițată pe formularul tău
- **Descriere:** Înregistrezi consultația cu acordul pacientului. După vizită, primești schița notei pe formularul cabinetului, cu sursa fiecărui câmp din transcriere. O confirmi câmp cu câmp.

### Hero
- **H1:** Tu vorbești cu pacientul. Scrib AI scrie schița.
- **Lead:** Pornești înregistrarea cu acordul pacientului. Câteva minute după vizită, schița notei e pe formularul tău (anamneză, examen, diagnostic, plan), cu citatul din transcriere lângă fiecare câmp. Confirmi, corectezi sau respingi fiecare câmp.
- **CTA:** Vezi Scrib AI într-un demo · Prețuri
- **Diagramă:** CONSULTAȚIE · AUDIO → NOTĂ DE CONSULTAȚIE → **CONFIRMI**, în loc de „SEMNEZI”.

### Banda
| Mare | Mic |
|---|---|
| 0 | note în fișă fără confirmarea ta |
| 1 câmp | pe rând: fiecare are sursa lui din transcriere |
| RO | transcriere în română |
| Anonim | textul ajunge la AI fără datele de identitate |

### 02 Cum funcționează: „Pornești înregistrarea. Restul vine între pacienți.”
1. **Acordul, o singură dată.** Pacientul își dă acordul pentru înregistrare la cabinet, pe hârtie sau pe tableta din recepție. Fără acord, înregistrarea nu pornește.
2. **Înregistrezi consultația.** Din browser, pe laptop sau tabletă. Dacă tab-ul se închide, înregistrarea se reia.
3. **Transcriere și schiță.** După vizită, audio-ul se transcrie în română, datele de identitate se scot, iar AI-ul completează formularul cabinetului. Fiecare câmp vine cu citatul din care a fost scris și un nivel de încredere.
4. **Confirmi câmp cu câmp.** Medicația se confirmă linie cu linie. Pentru diagnostic, AI-ul propune termeni, iar tu alegi codul ICD-10 din nomenclator. După confirmare, nota nu se mai modifică, doar se completează.

- **Captură:** `scribe/review`. Legendă: „Revizuirea: câmpurile propuse, citatul din transcriere, Confirmă / Editează / Respinge.”

> Dovezi:
> - consimțământul `audio_recording` și tableta;
> - `recorder.ts`, reluarea (`processing.ts`);
> - redactarea și `extraction.ts` regulile 2–3;
> - `prescription-lines.ts`;
> - `extraction.ts` regula 4 și `review-gate.ts:103`;
> - `confirm.ts`.

### 03 Trei moduri: „Cu înregistrare, fără înregistrare sau din document.”
- **Consultație înregistrată:** Schița notei vine după vizită, pe formularul tău.
- **Consultație fără înregistrare:** Pacientul nu vrea să fie înregistrat? Scrii nota pe același formular, chiar și fără internet. Ciorna se sincronizează când revii online.
- **Buletine de analize:** Încarci buletinul PDF. NeuralMed extrage valorile ca ciornă, iar tu le confirmi una câte una înainte să intre în fișă.

> Dovezi:
> - `manual.ts`, `offlineDrafts.ts`, `OfflineManualNoteSync.tsx`;
> - `extract-lab-document.ts`.

### 04 Ce produce: „Nota confirmată, plus documentele care pleacă din ea.”
- Anamneză, examen obiectiv, diagnostic (cod ICD-10 ales de tine), plan: câmpurile formularului tău.
- **Rețeta:** liniile de medicație confirmate, pe PDF cu antetul cabinetului.
- **Scrisoarea medicală și scrisoarea de trimitere:** schițate de AI din notă, confirmate de tine, arhivate pe pacient.
- **Sumarul pentru pacient:** pe înțelesul lui, făcut din nota confirmată și pus în aplicația pacientului.
- **Mic:** Rețeta electronică CNAS și biletele de trimitere CNAS sunt în lucru.

> Dovezi:
> - `pdf/prescription.tsx`;
> - `referral.ts`, catalogul D3/D4;
> - `generate-visit-summary.ts`;
> - SIPE și D1/D2 amânate (`catalogue.ts`).

### 05 Siguranță: „Pacientul își dă acordul. Tu ești autorul.”
- **Nimic fără acord:** Fără consimțământul de înregistrare, butonul nu pornește.
- **Anonimizat:** Transcrierea ajunge la modelul care scrie schița fără datele de identitate ale pacientului. Furnizorul de transcriere nu păstrează nimic.
- **Tu ești autorul:** Scrib AI nu decide nimic medical. Propune, cu sursa. Tu confirmi.

> **De decis:** nu mai scriu „audio-ul se șterge”, pentru că astăzi se păstrează. Dacă vrei afirmația înapoi, e nevoie întâi de un job de retenție (tichet de produs).

### 06 Întrebări frecvente
- **Pacientul nu vrea să fie înregistrat?**
  Alegi „Consultație fără înregistrare” și scrii nota pe același formular.
- **Pe ce specialități merge?**
  Pe orice formular de notă. Transcrierea e în română. Vocabularul medical de specialitate e activ acum pentru cardiologie, iar celelalte specialități vin pe rând.
- **Cât durează schița?**
  Câteva minute după ce oprești înregistrarea. O găsești în coada de revizuit, de unde o confirmi între pacienți.
- **Merge pe telefon?**
  Revizuirea și nota manuală merg pe telefon. Pentru înregistrare recomandăm laptopul sau tableta din cabinet.

> Dovezi:
> - `StartVisitButton.tsx`;
> - `keyterms-ro.ts:319-357`;
> - `CaptureView.tsx:366`, `queue.ts`;
> - TASK-030 (testul pe iPhone) e deschis, de aceea textul nu promite telefonul pentru înregistrare.

### CTA
- **Titlu:** „Adu un formular. Îl vezi completat într-un demo.”
- **Butoane:** Programează demo · Creează cont

---

## 3. `/asistent-virtual` Asistentul medicului (Ava)

**Metadata**
- **Titlu:** Asistentul medicului — întreabă despre pacienți și agendă
- **Descriere:** Întrebi scris sau cu voce despre programul tău și despre pacienții tăi. Asistentul răspunde din fișă și programează, mută sau anulează doar după ce confirmi.

**Structura:** se păstrează personajul, sunetul și scroll-ul. Secțiunile noi sunt:
1. Hero
2. Ce nu sunt
3. Întreabă-mă
4. Acționez, cu confirmare
5. Ce poți cere
6. Siguranță
7. Angajează-mă

**Scot:** Parcursul pacientului, Recepție 24/7, Birocrația, Costul, „Referințe” cu cifre, Salariul (nerandat). Recepția și pacientul au paginile lor.

### 01 Hero
- **H1:** Bună — eu sunt Ava.
- **Lead:** Sau cum alegi tu să-mi spui. Sunt asistentul tău în NeuralMed: mă întrebi despre agendă și pacienți, scris sau cu voce, și îți răspund pe loc. Derulează — mă prezint.
- **Mic:** Asistent automat, nu o persoană. Lucrez doar pentru medic; nu vorbesc cu pacienții.

### 02 Ce nu sunt: „Înainte să-ți spun ce fac — ce nu fac.”
Nu pun diagnostice. Nu recomand tratamente. Nu iau nicio decizie clinică. Nu sun și nu scriu pacienților singură. Orice schimbare pe care ți-o propun se face doar după ce apeși „Confirmă”.

### 03 Întreabă-mă: „Întreabă-mă orice despre pacienții și agenda ta.”
- **Lead:** Scris sau cu voce, inclusiv cu cuvântul de activare. Pe fișa unui pacient, „acest pacient” înseamnă pacientul de pe ecran. Răspunsul apare pe măsură ce îl scriu.
- **Exemple:**
  - „Cine e pacientul de la 15:00?”
  - „A confirmat doamna Popescu?”
  - „Ce alergii are acest pacient?”
  - „Arată-mi analizele lui de ieri lângă cele de anul trecut.”
  - „Cine n-a mai venit la control de șase luni?”
- **Mic:** Găsesc pacientul și fără diacritice sau cu numele în altă ordine. Dacă sunt doi cu același nume, ți-i arăt pe amândoi și alegi tu.

> Dovezi:
> - Porcupine (`wake/porcupine.ts`);
> - `screenPatient.ts`;
> - `chatStream.ts`;
> - `getSchedule`, starea programării, `tools.clinical.ts`, `getPatientLabs`, `getRecallList`;
> - căutarea (`tools.read.ts:226-237`).

### 04 Acționez: „Îți propun. Tu confirmi.”
- **Text:** Spune-mi să muți o programare: îți găsesc prima oră liberă și îți arăt propunerea. Apeși „Confirmă” și calendarul se actualizează, iar pacientul primește emailul de mutare. Apeși „Renunță” și nu se schimbă nimic.
- **Diagrama:** „M. Ionescu → Joi 11:00” · CONFIRMĂ / RENUNȚĂ · „PROPUNERE — DECIZIA E A TA”
- **Narațiunea:** include fraza despre confirmare.

> Dovezi:
> - `proposeReschedule`, `ConfirmCard.tsx:67-76`;
> - emailul de mutare (`appointments.ts`).

### 05 Ce poți cere: „Ce poți să-mi ceri.”
6 carduri, fără pătratul cu iconiță deasupra titlului:
1. **„Rezumă-mi istoricul lui”**: diagnostice, medicație, alergii, ultimele analize și vizite.
2. **„Ce a completat la chestionar?”**: răspunsurile pacientului la formularele dinaintea vizitei.
3. **„Programează-i control peste 3 luni”**: îți propun ora; după confirmare, pacientul primește emailul.
4. **„Scrie-i că rezultatele sunt bune”**: îți propun o Notă de la medic; după confirmare apare în aplicația pacientului, iar el primește un email că are o notă nouă.
5. **„Ce am de revizuit?”**: schițele Scrib AI care așteaptă confirmarea ta.
6. **„Unde setez programul?”**: deschid ecranul potrivit sau pornesc ghidul.

- **Capturi:**
  - `assistant/panel`: „Lângă fișa pacientului: întrebi, primești, confirmi.”
  - `assistant/mobile` (fost `kiosk/assistant`): „Pe telefon, între consultații.”

> Dovezi:
> - `getPatientHistory` și cele clinice;
> - `getPatientFormAnswers`;
> - `proposeBooking`;
> - `proposeFollowupMessage` și Nota de la medic (#92);
> - `getPendingReviews`;
> - `tools.navigate.ts`, `tools.help.ts`.

### 06 Siguranță: „Știu doar ce trebuie.”
- Datele de contact și de identitate ale pacientului nu ajung la modelul AI.
- Văd doar pacienții tăi.
- Răspunsurile clinice apar pe ecran. Citirea cu voce tare o pornești tu, din profil.
- Sunt testată pe un set de întrebări la fiecare actualizare.

> Dovezi:
> - `tools.read.ts:36-44`, `:30-35`;
> - `AssistantPanel.tsx:73-79,161`;
> - setul de evaluare în CI.

### 07 Angajează-mă
- **Text:** Mulțumesc că m-ai ascultat. Cum îmi vei spune?
- **Câmpul de nume rămâne.** CTA: Creează cont · Programează demo
- **Mic:** Fiecare medic din cabinet are propriul asistent, cu numele ales de el.

**De reparat în narațiune:** „apobarea … explicita”, „o asistents”, ghilimelele « », clipul s-act fără confirmare, clipul orfan s-pricing.

---

## 4. `/receptie` Recepția și Recepția AI

**Metadata**
- **Titlu:** Recepția — programări pe telefon, email și în aplicația pacientului
- **Descriere:** Confirmări și mementouri pe email, cu Confirm / Mut / Anulez. Programări din aplicația pacientului. Pe Premium, Recepția AI preia apelurile la care nu răspunde nimeni, în română.

### Hero
- **H1:** Niciun apel pierdut. Nicio programare uitată.
- **Lead:** Pacientul primește confirmarea pe email și mementoul cu o zi înainte, din care confirmă, mută sau anulează. Pe Premium, Recepția AI preia apelurile la care nu răspunde nimeni la cabinet, programează în română și lasă recepției o sarcină când e nevoie de un om.
- **CTA:** Programează demo · Prețuri
- **Mock-ul (telefon, transcriere de apel, nu chat), în 6 replici:**
  1. „Bună seara, aș vrea o programare la dr. Ionescu…”
  2. „Bună seara, sunt asistentul vocal al cabinetului…” + propunere de oră
  3. „La ce adresă de email vă trimit confirmarea?” → „i, o, n, …”
  4. „Programare la dr. Ionescu, joi la 18:00. Confirmați?”
  5. „Da.”
  6. „Mulțumim pentru programare, la revedere!”

> Dovezi: `reception-voice.ts:93-98`, `bookingEmail.ts`, promptul P9–P10.

### Banda
| Mare | Mic |
|---|---|
| 24 h | mementoul pe email, cu Confirm / Mut / Anulez |
| 4 canale | telefon, recepție, aplicația pacientului, venit direct, într-o singură agendă |
| ~10 s | după care apelul nepreluat trece la Recepția AI (Premium; reglabil) |
| 112 | la cuvintele de urgență, programarea se oprește |

> Dovezi:
> - `send-reminders.ts`;
> - `channels.ts`;
> - `DEFAULT_NO_ANSWER_SECONDS` (`carriers.ts`);
> - `triage.ts`.

### 02 Canale: „Patru intrări. O singură agendă.”
- **Lead:** Fiecare programare își păstrează sursa, ca să știi de unde vin pacienții. Emailurile pleacă de la „Cabinetul tău (prin NeuralMed)”.
- **Diagrama:**
  - TELEFON (Recepția AI), RECEPȚIE, APLICAȚIA PACIENTULUI, VENIT DIRECT → AGENDA CABINETULUI;
  - separat, EMAIL ca ieșire spre pacient.

> Dovezi: `channels.ts`, `patient-email.ts:42-45`, `DirectArrivalDialog.tsx`.

### 03 Pentru pacient: „Pacientul își gestionează singur programările.”
- **Confirmare pe email:** la orice programare nouă, din orice canal, plus formularele de completat, dacă e cazul.
- **Mementoul cu 24 h înainte:** cu Confirm prezența / Mut / Anulez și formularele care încă lipsesc.
- **Mută sau anulează singur:** până la termenul ales de tine (implicit 24 h; 0–72 h). După termen, doar la telefon.
- **Programare online:** din aplicația pacientului, doar pentru tipurile de vizită pe care le permiți tu.
- **Mesaje cu recepția:** pentru întrebări administrative. Bannerul îi amintește că nu scrie simptome și că, la urgență, sună la 112.

> Dovezi:
> - `confirmation.ts`;
> - `send-reminders.ts`;
> - `selfService.ts` (24, opțiuni 0–72);
> - `OnlineBookingCard` (#87);
> - Mesaje (#90).

### 04 Recepția AI (Premium): „Cine sună când nu răspunde nimeni.”
- **Ce face:**
  - Programează, mută și anulează.
  - Identifică pacientul după număr sau îl înregistrează pe unul nou.
  - Programează și pentru un copil sau pentru altcineva.
  - Cere emailul și îl repetă literă cu literă.
  - Citește programarea și așteaptă „da”.
- **Ce nu face:** Nu răspunde la întrebări medicale. La cuvintele de urgență spune „sunați la 112” și creează o sarcină urgentă pentru echipă.
- **Când e nevoie de un om:**
  - Transferă apelul la cabinet cu un rezumat de o frază.
  - Dacă nu răspunde nimeni, preia un mesaj: întârziere, rezultate, rețetă, documente, reclamație.
- **Setările tale:**
  - vocea;
  - cuvintele de urgență;
  - dacă poate spune prețurile;
  - termenul de autoservire;
  - după câte secunde preia apelul.
- **Mic:**
  - Răspunde în română.
  - Numărul îl alocăm noi, iar tu activezi redirecționarea de pe telefonul cabinetului (Orange, Vodafone, Digi, Telekom).
- **Pas:** Pacientul, la telefon (StepFlow corectat):
  1. îl identifică;
  2. specialitatea, medicul, tipul vizitei;
  3. ora dorită (până la 3 variante înainte și 3 după, în aceeași zi);
  4. emailul;
  5. citește programarea, „Confirmați?”;
  6. confirmarea pe email.

> Dovezi:
> - `agent.ts` (stage/commit, `forOther`);
> - I1–I3;
> - `bookingEmail.ts`;
> - P6–P10;
> - `triage.ts`, `voiceAgent.ts:173-208`;
> - `transfer.ts`;
> - `take_message`;
> - `TriageKeywordsCard`, `priceSettings.ts`, `SelfServiceWindowCard`;
> - alegerea vocii;
> - `forwarding.ts`, `carriers.ts`.

### 05 Pentru recepție: „Recepția vede doar ce are nevoie de un om.”
- **Agenda:** pe medic, cu sursa fiecărei programări. Programările neconfirmate a căror oră a trecut devin automat „Neprezentat”.
- **Pacient sosit și Venit direct:** din calendar, într-un dialog.
- **„Lipsește emailul”:** pacienții fără email într-o listă, ca recepția să-i sune.
- **Mesaje:** firul cu fiecare pacient, cu „Răspuns standard: programați o consultație”.
- **Tableta din recepție:** pacientul completează formularele și semnează consimțămintele în sala de așteptare.

- **Capturi:**
  - `schedule/agenda`;
  - `reception/messages` (nou, înlocuiește `reception/inbox`);
  - `kiosk/forms` (tabletă, înlocuiește `kiosk/checkin`);
  - `portal/forms` (telefon, înlocuiește `f/form`).

> Dovezi:
> - `mark-no-shows.ts`;
> - `DirectArrivalDialog`;
> - lista „Lipsește emailul” (`patients/page.tsx`) și sarcina `missing_email`;
> - `/mesaje`;
> - `KioskSurface.tsx`.

### 06 Conformitate: „Transparent cu pacientul.”
- **Spune de la început că e asistent automat** și că apelul e procesat automat. Nu păstrăm înregistrarea apelului.
- **Emailuri în numele cabinetului, fără date clinice.** Emailul spune doar „aveți un document nou”; documentul se deschide în aplicația pacientului.
- **Mementourile despre programări pleacă mereu.** Rechemarea „E timpul pentru control” pleacă doar cu acordul de contact al pacientului, cu dezabonare.

> Dovezi:
> - `reception-voice.ts:87-98`, `route.ts:128-144`;
> - ADR-0002;
> - `recall-inactive-patients.ts`.

### 07 Întrebări frecvente
- **Îmi păstrez numărul cabinetului?**
  Da. Activezi redirecționarea apelurilor nepreluate către numărul Recepției AI. Îți dăm codul pentru operatorul tău.
- **Confirmă singură programarea?**
  Da: după ce citește programarea și pacientul spune „da”, programarea intră în agendă, iar pacientul primește emailul.
- **Ce se întâmplă la o urgență?**
  Se oprește programarea, îi spune pacientului să sune la 112 și creează o sarcină urgentă pentru echipa ta.
- **Și pacientul fără email?**
  Se programează normal la telefon. Fișa lui apare în „Lipsește emailul”, ca recepția să i-l ceară.

### CTA
- **Titlu:** „Vezi recepția pe agenda ta.”
- **Butoane:** Programează demo · Prețuri

---

## 5. `/pacienti` Aplicația pacientului (pagină nouă)

**Metadata**
- **Titlu:** Aplicația pacientului — programări, formulare și fișă, într-un singur cont
- **Descriere:** Pacienții tăi primesc un cont NeuralMed. Își confirmă, mută și fac programări, completează formularele, scriu recepției și își văd fișa, de pe telefon, cu notificări.

### Hero
- **Etichetă:** Pacienți
- **H1:** Pacientul tău are aplicația lui.
- **Lead:** Fiecare pacient primește automat un cont NeuralMed, cu intrare pe cod trimis pe email, fără parolă. Din telefon își vede programările la toate cabinetele, completează formularele înaintea vizitei și găsește în fișă rezultatele confirmate de tine.
- **CTA:** Programează demo · Vezi recepția
- **Captură:** `portal/home` (telefon)

> Dovezi:
> - crearea automată a contului (#83);
> - intrarea cu cod (Clerk);
> - un cont pentru toate cabinetele (#82).

### 02 Programări: „Confirm. Mut. Anulez. Programare nouă.”
- Lista programărilor din toate cabinetele unde e pacient.
- Confirm prezența / Mut / Anulez, până la termenul cabinetului.
- Programare nouă pentru tipurile de vizită permise online, cu orele libere reale.
- **Captură:** `portal/appointments` (telefon)

> Dovezi: `portal/programari`, `[id]/mut`, `noua` (#86, #87).

### 03 Înaintea vizitei: „Formularele, completate de acasă.”
- Chestionarul, consimțămintele și declarațiile de completat apar la programare.
- Ce completează ajunge la cabinet ca propunere, pe care medicul sau recepția o acceptă în fișă.
- **Captură:** `portal/forms` (telefon)

> Dovezi: #88, `declaratii`, `record-projection.ts`.

### 04 Fișa: „Fișa lui, fără date clinice în email.”
- Sumarul vizitei pe înțelesul lui, rețetele (PDF), documentele, rezultatele analizelor confirmate de medic, consimțămintele.
- Nota de la medic: mesajul pe care i-l trimiți după vizită.
- Chestionarul de follow-up, când îl ceri.
- **Mic:** Emailul spune doar „Aveți un document nou”. Conținutul se vede numai în aplicație.
- **Captură:** `portal/record` (telefon)

> Dovezi: #91, #92, #93, `prescriptions`, `documente`, ADR-0002.

### 05 Mesaje: „Întrebările administrative, la recepție.”
- Un fir cu fiecare cabinet, pentru programări și întrebări administrative.
- **Banner permanent:** „Doar pentru programări și întrebări administrative. Nu scrieți simptome sau întrebări medicale. Pentru urgențe sunați la 112.”
- Mesajele le vede recepția, nu personalul clinic.

> Dovezi: #90.

### 06 Familia: „Și pentru cei din grija lui.”
- Un singur cont pentru el și pentru Persoanele în grijă: copii, părinți.
- Formularele unui minor se completează în numele copilului, de Aparținător.

> Dovezi: #84, `persoana/[id]`, #40, #46.

### 07 Pe telefon: „Se instalează ca o aplicație.”
- Se adaugă pe ecranul principal din browser, fără magazin de aplicații.
- Notificări pentru programări, documente noi și mesaje.
- Notificările și rechemarea se pot opri. Emailurile despre programări și documente noi pleacă mereu.

> Dovezi: #89, `portal.webmanifest`, `portal-sw.js`, preferințele.

### Întrebări frecvente
- **Trebuie să-și facă pacientul cont?**
  Nu. Contul se creează automat când îl înregistrezi cu email. Intră cu un cod primit pe email.
- **Ce vede pacientul din fișa lui?**
  Doar ce i-ai pus la dispoziție: sumarul vizitei, rețetele, documentele, analizele confirmate, Nota de la medic. Notele tale clinice rămân la tine.
- **Și pacientul fără email?**
  Poate primi totul prin contul Aparținătorului. Altfel e marcat „Fără email” și programările lui se fac la telefon.

> **Notă:** totul de pe această pagină funcționează doar cu `PATIENT_ACCOUNTS_ENABLED=1`. Pagina se publică după ce pornești comutatorul în producție.

---

## 6. `/raportare` → Rapoarte

Textul de mai jos e pentru ruta `/raportare` existentă. Mutarea pe `/rapoarte`, cu redirect, e decizia ta.

**Metadata**
- **Titlu:** Rapoarte — cum merge cabinetul, pe medic și pe lună
- **Descriere:** Vizite, anulări, neprezentări, canale de programare, Recepția AI, activitatea clinică și exporturi, plus jurnalul de acces pentru GDPR.

### Hero
- **H1:** Cum merge cabinetul, dintr-o privire.
- **Lead:** Rapoartele se fac din ce se întâmplă deja în NeuralMed, fără nimic de completat în plus. Filtrezi pe perioadă, medic și specialitate și exporți în Excel.
- **CTA:** Programează demo

### 02 Ce vezi: „Patru rapoarte.”
- **Operațional:** vizite, anulări, neprezentări; programările pe canale (Recepția AI, aplicația pacientului, venit direct, recepție); pe medic și pe specialitate; tendința pe 6 luni.
- **Recepția AI** (Premium): apeluri, programări, mutări, anulări și ce a ajuns la un om.
- **Clinic:** consultații, note Scrib AI, documente extrase, întrebări puse asistentului.
- **Conformitate:** jurnalul de acces (cine a deschis ce fișă și când) și consimțămintele, de exportat oricând.
- **Mic:** Fiecare medic își vede activitatea lui. Administratorul vede cabinetul.

> Dovezi:
> - `ReportsDashboard.tsx`, `tabs.ts:36-41`;
> - `actions.ts:203`;
> - export (`reports/export`), `compliance.ts`;
> - `capabilities.ts:66-67`.

### 03 Raportul lunar
Pe 1 ale lunii, administratorul primește pe email rezumatul lunii trecute.

> Dovezi: `monthly-report.ts`.

### 04 CNAS
- **Verificarea asiguratului și a biletelor de trimitere primite**, direct din fișă, prin agentul NeuralMed instalat pe calculatorul cabinetului.
- **Mic:** Raportarea SIUI și rețeta electronică sunt în lucru.

> Dovezi: `cnas/server/calls.ts`, `services/cnas-agent`.

- **Captură:** `reports/operational` (înlocuiește `billing/report`). Legendă: „Raportul operațional, filtrat pe medic.”

### CTA
- **Titlu:** „Vezi rapoartele pe un cabinet demo.”

---

## 7. `/pricing` Prețuri

**Metadata**
- **Titlu:** Prețuri — Starter, Professional, Premium
- **Descriere:** Un abonament lunar pe cabinet, fără contract, cu locul medicului titular inclus. Starter €149, Professional €349 cu Scrib AI, Premium €599 cu Recepția AI la telefon. Prețuri fără TVA.

### Hero
- **H1:** Un abonament pe cabinet. Fără contract.
- **Lead:** Plătești lunar, pe cabinet, iar locul medicului titular e inclus. Asistentele, recepția și administratorii nu se plătesc.

### Planuri
- **Starter €149** · „Cabinetul, fără Scrib AI”
  - Locul medicului titular inclus
  - Agenda și programările
  - Confirmări și mementouri pe email, cu Confirm / Mut / Anulez
  - Aplicația pacientului: programări, formulare, Mesaje, fișă
  - Fișa pacientului, formulare, documente
  - Tableta din recepție
  - Asistentul medicului
- **Professional €349** · „Notele gata înainte de plecare”
  - Tot din Starter
  - Scrib AI: consultația devine schiță de notă pe formularul tău
  - Confirmi fiecare câmp
- **Premium €599** · „Pentru cabinetele cu multe apeluri”
  - Tot din Professional
  - Recepția AI la telefon, în română
  - Preia apelurile la care nu răspunde nimeni
  - Urgențele: mesajul 112 și sarcină pentru echipă

- **CTA pe card:** Creează cont (Starter) · Vorbește cu noi (Professional, Premium)
- **Medici în plus:** Fiecare medic în plus are propriul loc în abonament. Asistentele, recepția și administratorii nu se plătesc separat. → Cere o ofertă
- **Mic:** Prețurile sunt fără TVA.

### Tabel (rânduri schimbate)
| Rândul | Schimbarea |
|---|---|
| „Recepție la telefon, cu remindere pe email” | Devine „Confirmări și mementouri pe email” |
| „Tabletă la recepție, formulare pe link” | Devine „Tableta din recepție” |
| — | Nou: „Aplicația pacientului (programări, formulare, Mesaje, fișă)” |
| „Mesaje de follow-up după vizită” | Devine „Chestionar de follow-up în aplicația pacientului” |
| „Facturi pentru pacienți” | Iese (D2, etapa 7) |
| „Raportare SIUI către CNAS: În lucru” | Rămâne |
| — | Nou: „Verificarea asiguratului CNAS”, pe toate |

### Toate planurile includ
- Asistente, recepție și administratori fără cost
- Date în UE, criptate
- Consimțământ per pacient
- Interfață în română
- Documentație în aplicație
- Actualizări incluse
- Fără costuri de instalare

### Întrebări frecvente
- **Prețurile includ TVA?**
  Nu. Factura se emite pe cabinet.
- **Cum schimb planul?**
  Din Profil › Contul meu › Alege planul.
- **Ce se întâmplă dacă anulez?**
  Funcțiile AI se opresc. Fișele, documentele și exporturile rămân ale cabinetului și nu se șterg.
- **Cum plătesc?**
  Cu cardul, lunar. Factura se emite automat.

> Dovezi:
> - `stripe.ts:19-53, 86-117, 167`;
> - `plans.ts`;
> - `requireTier`;
> - `profile/page.tsx:168`;
> - `webhook.ts:95-102`.

---

## 8. `/contact`
- **Hero:** „Hai să vorbim.” · Un cabinet demo, o demonstrație cu echipa, o întrebare despre prețuri sau noutățile lunare.
- **Card Vânzări și suport:** Întrebări despre planuri, prețuri sau pornire. Scrie-ne la office@neuralmed.io.
  - Scot „sau telefon” până avem un număr de afișat.
- **Formularul demo:** „Numele cabinetului”, fără „/ clinicii”.
- **Lateral, „Ce se întâmplă după”:**
  1. Îți trimitem pe email linkul de acces la cabinetul demo.
  2. Pentru online sau la cabinet, confirmăm pe email ziua și ora.
  3. Îți arătăm Scrib AI, asistentul, aplicația pacientului și recepția. Dacă ne trimiți un formular, îl vezi completat.
- **Lateral, Direct:** office@neuralmed.io. Scot rândul „Telefon: sună la numărul cabinetului demo”.
- **FAQ instalare:** NeuralMed rulează în browser. Pentru verificările CNAS instalezi agentul NeuralMed pe un calculator din cabinet, iar tableta din recepție o asociezi cu un cod.

> Dovezi:
> - `demoActions.ts`;
> - `demo-access.ts` (emailul de acces pleacă la click sau din Automatizare);
> - `services/cnas-agent`;
> - asocierea tabletei (`KioskDevicesCard`).

---

## 9. Peste tot
- **Navigația:** Scrib AI · Asistent · Recepție · Pacienți · Rapoarte · Prețuri · Contact.
  - Pe telefon: „Programează demo” vizibil în bara de sus.
- **Subsolul:**
  - „NeuralMed este un asistent automat. Decizia clinică aparține, întotdeauna, medicului.” (rămâne);
  - adaug linkul „Pacienți”.
- **`PRODUCT.md`:** scot WhatsApp, `/f/…` și „Patient notified … Missing”; adaug portalul. La pasul 4.
- **Capturi noi necesare:**
  - `portal/home`, `portal/appointments`, `portal/forms`, `portal/record`;
  - `reception/messages`, `kiosk/forms`, `reports/operational`, `assistant/mobile`.

  `portal/*` așteaptă #95.
