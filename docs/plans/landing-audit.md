# Auditul landing-ului (etapa 6, pasul 1)

> **Stare (2 noiembrie 2026):** livrat — remedierile în #157, #159, #216, #221.

**Data:** 28 oct. 2026
**Cod verificat:** `origin/main` 8a05c3c (worktree `../neuralmed-landing`)
**Pagini live verificate:** neuralmed.io

Auditul răspunde la două întrebări:
1. Ce spune site-ul și nu face codul?
2. Unde nu ține design-ul paginilor?

Nimic din cod nu s-a schimbat. Pasul următor (texte noi, capturi, polish) așteaptă acordul tău pe acest raport.

**Metoda:**
- **Conținut.** Trei agenți au citit fiecare secțiune, pe RO și EN: titluri, liste, FAQ, cifre, diagrame, legende, CTA-uri și metadata. Fiecare afirmație a fost căutată în `src/`, `services/` și `db/migrations/`.
- **Design.** `/impeccable audit` a cuprins:
  - detectorul static pe cod;
  - detectorul pe paginile randate de pe neuralmed.io;
  - capturi la 390 px și 1440 px, în tema luminoasă și în cea întunecată;
  - verificări de overflow și ținte de atingere.

**Legendă:** ✅ adevărat · 🟡 parțial · ❌ fals sau învechit · ⚠️ cifră sau promisiune fără sursă · ➕ funcție reală nespusă.

---

## 1. Pe scurt

**Pe toate cele 7 pagini sunt 91 de afirmații marcate ❌, 🟡, ⚠️ sau bug în tabelele din secțiunea 3.** Problema nu sunt câteva fraze. Trei premise mari ale site-ului nu mai corespund produsului:

1. **Raportare CNAS/SIUI „pregătită automat”.** Nu există cod pentru SIUI. CNAS face doar verificarea asiguratului și căutarea biletelor primite. Afirmația apare pe `/`, pe `/raportare` (toată pagina), pe `/asistent-virtual` și în metadata. Paradoxal, `/pricing` spune corect „În lucru”.
2. **Scrib AI „live”, „în timp real”, „160 ms”.** În cod, înregistrarea se transcrie după vizită, iar schița apare „în câteva minute”. Mai sunt false: separarea medic/pacient (`diarize=false`), modelul „antrenat pe limbaj medical românesc” (vocabular doar pentru cardiologie) și dictarea (nu există).
3. **Un singur „asistent AI” care face tot.** Pagina `/asistent-virtual` („Ava”) amestecă trei lucruri diferite:
   - asistentul medicului, care nu vorbește cu pacienții;
   - Recepția AI, doar la telefon și doar pe Premium;
   - joburile automate ale platformei.

   „Sun pacientul”, „pregătesc rețeta” și „completez declarația GDPR” sunt false.

**Mai sunt:**
- **Recepția AI** e vândută ca funcție a întregii platforme („24/7” pe prima pagină, „recepție la telefon” în Starter).
  - În cod e **doar Premium**, răspunde **doar la apelurile nepreluate** și **nu rulează încă în producție** (#105: fără releu, apelanții aud „indisponibil”).
  - „Română și engleză” e fals: e doar română.
- **Recepția** are funcții inventate:
  - „inbox-ul recepției” cu aprobare dintr-un click;
  - confirmarea automată;
  - „preia conversația”;
  - lista de așteptare;
  - telefonul către cine nu confirmă;
  - urgențele „redirecționate” (în realitate apelul se închide după mesajul 112).
- **Pe `/raportare` se văd „TODO”-uri pe site-ul live:** 3 carduri și o legendă.
- **Metadata `/pricing`**, care apare în Google, are două greșeli:
  - planurile se numesc „Start, Cabinet și Clinică” (în realitate Starter, Professional, Premium);
  - promite „14 zile gratuit pe orice plan, fără card” (în realitate doar Professional, prin Checkout cu card).
- **Afirmații de încredere false:**
  - „audio-ul se procesează și se șterge” (se păstrează după procesare și nu există job de ștergere);
  - „niciun mesaj nu pleacă fără confirmarea ta” (confirmările, mementourile, follow-up-ul și rechemarea pleacă automat);
  - „înregistrare anunțată, consimțământ notat” la telefon (codul spune intenționat „procesat automat” și nu păstrează audio).
- **Portalul pacientului nu apare nicăieri:** programări, formulare, Mesaje, Fișa, Nota de la medic, aplicația instalabilă (PWA) cu push, Persoane în grijă. E cea mai mare funcție construită în ultimele săptămâni.
- **Design: 11/20 („Acceptabil”).**
  - Pe toate paginile: contrast sub AA, text de 9–11 px, majuscule pe text lung și cardurile-șablon „iconiță în pătrat deasupra titlului”.
  - 18 capturi sunt doar placeholdere goale.
  - Nu există overflow orizontal, iar tema întunecată funcționează.

---

## 2. Decizii pe care ți le cer înainte de texte

| # | Întrebarea | Recomandarea mea |
|---|---|---|
| D1 | Recepția AI nu rulează în producție (#105). O vindem pe landing? | Facem întâi #105 (releul pe Fly, apel de test). Până atunci, pe site scrie „Premium · disponibilă la activare”, fără „sună numărul demo”. |
| D2 | `/raportare` nu are aproape nimic real. Ce facem cu pagina? | O transformăm în „Rapoarte”: rapoartele reale (Operațional, Clinic, Recepția AI, Canale, exporturi xlsx/csv, jurnalul de acces GDPR) plus verificările CNAS reale. SIUI apare doar ca „În lucru”. Facturarea către pacienți iese (e planificată pentru ștergere în etapa 7). |
| D3 | `/asistent-virtual` („Ava”, povestea GSAP „angajează-mă”). Rescriem premisa sau refacem pagina? | Păstrăm forma (personajul, sunetul, scroll-ul), dar Ava devine **doar asistentul medicului**. Scot secțiunile 03 (parcursul pacientului), 04 (recepția 24/7) și 06 (birocrația), care trimit spre `/receptie` și `/pacienti`, și repar narațiunea. |
| D4 | Starter e gratuit în practică: nu există paywall, contul pornește pe Starter fără card. „Începe gratuit” rămâne? | Rămâne doar dacă vrei asta ca model de business. Altfel, CTA-ul devine „Creați contul” până la etapa 4 (Stripe). |
| D5 | Adresarea: `/` și `/contact` folosesc „tu”, `/pricing` folosește „dumneavoastră”. | „Tu” peste tot pe marketing (`PRODUCT.md` §2). |
| D6 | Varianta EN rămâne? | Rămâne și se rescrie odată cu RO. Altfel scoatem toggle-ul și jumătate din text. |
| D7 | Cifrele fără sursă: „<60 s”, „5–10 min”, „−40% neprezentări”, „160 ms”, „mai puțin decât o zi de recepție”, barele de cost. | Le scot. Rămân doar cifrele adevărate prin construcție: „0 note fără confirmarea ta”, intervalul de 10 s până la preluare, cele 3 planuri. „5–10 min” poate rămâne doar ca „cât durează azi documentația”, nu ca economie. |

**Citatele de la medici:** rămân, cum ai decis. Agentul a notat că repo-ul nu are clienți înregistrați; dacă sunt reale, merită acordul scris al celor trei.

### Probleme de produs găsite în treacăt (nu țin de landing)
- **Audio-ul consultațiilor nu se șterge niciodată după procesare.** Nu există job de retenție. E o problemă GDPR, iar documentația și site-ul spun contrariul.
- **Sumarul pentru pacient** (Haiku) ajunge în portal fără revizuirea medicului.
- **Sarcinile de urgență și de preluare** din Recepția AI merg la Asistentă și Admin, nu la rolul Recepție.
- **Jurnalul emailurilor** se vede doar în Platformă, nu și în cabinet.
- **`PRODUCT.md` e învechit:** încă descrie recepția pe WhatsApp, linkurile `/f/…`, „Patient notified … Missing” etc. Îl actualizez la pasul 4.

---

## 3. Conținut: pagină cu pagină

Doar afirmațiile ❌, ⚠️ și 🟡 importante. Dovezile `fișier:linie` sunt în rapoartele agenților, din care am păstrat esențialul.

### 3.1 `/` — `pages/home.tsx`
| Secțiune | Afirmația | Verdict | Ce e de fapt |
|---|---|---|---|
| Metadata, hero | „raportare CNAS pregătită automat” | ❌ | Nu există SIUI. CNAS face doar verificarea asiguratului și a biletelor primite. |
| Hero | „Recepție care răspunde 24/7” | 🟡 | Doar Premium și doar apeluri nepreluate. Nu rulează în producție (#105). |
| Hero | „documentație scrisă în timpul consultației” | 🟡 | Înregistrare în timpul vizitei; schița vine după (`process-visit-recording.ts`). |
| Hero | „un asistent care știe tot despre pacienții tăi” | 🟡 | Are multe date (analize, istoric, medicație, alergii, diagnostice, documente, formulare). „Tot” e exagerat. |
| Stats | „<60 s”, „5–10 min economisite” | ⚠️ | Nimic măsurat. „5–10 min” e timpul de scris de azi (PRD), nu o economie. |
| Patru module | Raportare: „CNAS/SIUI, facturare, bilete … trimise” | ❌/🟡 | SIUI ❌. Facturarea există, dar iese în etapa 7. Biletele sunt scrisori de trimitere private; nimic nu se „trimite” la CNAS. |
| Patru module | „Fiecare modul poate lucra singur” | 🟡 | Planurile se adună (Scrib pe Professional, telefon pe Premium). Portalul pacientului lipsește din cele 4 module. |
| O zi | 12:00 „Pregătește rețeta doamnei Popescu” | ❌ | Asistentul nu are tool de rețetă sau de documente. SIPE e blocat. |
| O zi | 17:00 „Serviciile raportate, facturile … un click” | ❌/🟡 | Fără SIUI. Facturile se emit una câte una. |
| O zi | 20:00 „Pacienții primesc sumarul … reminder pentru control” | 🟡 | Sumarul stă în portal, nu se trimite. Rechemarea e săptămânală, cu consimțământ și cu portalul pornit. |
| Ecranele | „Fără instalare” | 🟡 | Aplicația merge în browser. Agentul CNAS se instalează, iar Recepția AI cere număr și coduri de redirecționare. |
| Ecranele | „Inbox-ul recepției” | ❌ | Nu există. Cel mai aproape sunt Notificări și `/mesaje`. |
| Încredere | „niciun mesaj nu pleacă fără confirmarea ta explicită” | ❌ | Confirmările, mementourile, follow-up-ul și rechemarea pleacă automat. |
| Încredere | „Urgențele ajung imediat la un om” | 🟡 | Mesajul 112, închiderea apelului și o sarcină. Nu există transfer live. |
| Referințe | 3 citate | — | Rămân (decizia ta). |
| Prețuri | „Mai puțin decât o zi de recepție pe lună” | ❌/⚠️ | €149 e mai mult decât o zi de salariu la recepție. |
| FAQ | „Starter include … recepția la telefon” | ❌ | Telefonul e doar Premium (`plans.ts:33`, `requireTier`). |
| FAQ | „Clinicile … o săptămână, cu migrarea datelor” | ❌ | Nu există import de pacienți. „Clinică” e un termen de evitat (GLOSSARY). |
| Cod mort | `dgm` diagrams | — | Sunt transmise, dar nerandate (`home.tsx:145-169`). |

### 3.2 `/scrib-ai` — `pages/scrib.tsx`
| Secțiune | Afirmația | Verdict | Ce e de fapt |
|---|---|---|---|
| Hero | „Tu vorbești … NeuralMed scrie”, „Vezi o consultație scrisă live” | 🟡/❌ | Schița apare după vizită, „în câteva minute”. |
| Hero | „cu consimțământ afișat” | 🟡 | Consimțământ salvat per pacient. În sesiune pacientul nu vede nimic. |
| Stats | „160 ms latența vocii” | ❌ | Nu există STT în flux la scrib și nicio sursă pentru 160 ms. |
| Stats | „RO … abrevieri înțelese” | 🟡/⚠️ | `language_code=ro`. Vocabular medical doar pentru cardiologie; nimic pentru abrevieri. |
| 02 | „antrenată pe limbaj medical românesc” | ❌ | Model general ElevenLabs `scribe_v2` cu termeni-cheie (cardiologie). |
| 02 | „Distinge medicul de pacient” | ❌ | `diarize=false`. |
| 02 | „cu codurile ICD-10 propuse” | ❌ | AI-ul propune doar termeni; medicul alege codul. |
| 02 | placeholder „transcrierea în stânga, nota care se completează în dreapta” | ❌ | Ecranul nu există. În timpul sesiunii se vede doar indicatorul și cronometrul. |
| 03 | „Dictare după consultație — 30 s … la domiciliu” | ❌ | Nu există dictare, iar orice înregistrare cere consimțământul pacientului. |
| 03 | „Import … scrisori, bilete” | ❌ | Doar buletinele de analize se extrag. |
| 04 | „Bilet de trimitere”, „Rețetă” | 🟡 | Doar trimitere privată și rețetă PDF pe antet. Biletul CNAS e amânat; fără e-rețetă. |
| 05 | „Sumarul semnat, în fișa pacientului” | ❌ | Sumarul e generat de AI și publicat fără revizuire. |
| 06 | „Audio-ul se procesează și se șterge” | ❌ | Se păstrează (`processing.ts:4-7`). |
| 06 | „model antrenat … «HTA», «sdr. de colon iritabil»” | ❌ | Gastroenterologia nu are termeni. |
| FAQ | „Dictezi la final”, „pe telefon pentru dictare” | ❌ | Nu există dictare. |
| Peste tot | „semnezi / semnătura” | 🟡 | E un click pe „Confirmă nota”, după care nota nu se mai schimbă. Nu e semnătură electronică. |

### 3.3 `/asistent-virtual` — `landing/sections.tsx`, `voice-lines.ts`, `pages/assistant-extras.tsx`
| Secțiune | Afirmația | Verdict | Ce e de fapt |
|---|---|---|---|
| Premisa | Ava face recepție, telefon, CNAS, facturi, apeluri la pacienți | ❌ | Asistentul medicului „nu vorbește niciodată cu pacienții” (`agent.ts:419`) și doar propune acțiuni. |
| 02 | „apobarea ta explicita” | typo | Pe ecran și în narațiune. |
| 03 | „Mă ocup de fiecare interacțiune cu pacientul” | ❌ | Sunt joburi automate ale platformei, nu asistentul. |
| 04 | „Răspund mereu. La orice oră.” | 🟡 | E Recepția AI (Premium), alt agent. |
| 06 | „Raportare CNAS/SIUI … pregătite de mine” | ❌ | — |
| 08 | „Spune-mi să anulez: sun pacientul” | ❌ | Nu există apeluri spre pacienți. Narațiunea omite și „după confirmarea ta”. |
| 08 | diagrama „RESPINGE”, „DECIZI TU” | 🟡/typo | Butonul real e „Renunță”. |
| 09 | „Caută pacientul Popescu, născut în '71” | ❌ | Data nașterii nu ajunge la model. |
| 09 | „Pregătește rețeta”, „Completează declarația GDPR” | ❌ | Nu există aceste tool-uri. |
| 09 | placeholder `kiosk/assistant` | 🟡 | Id greșit: kiosk e pentru pacienți. |
| 09 | numerotare | bug | Două secțiuni „09”. |
| Cost | „la o fracțiune din cost”, barele | ⚠️ | Nicio sursă. Narațiunea spune „o asistents”. |
| Salariul meu | secțiunea | bug | Nerandată; clipul audio e orfan. |
| Angajează-mă | „Ai o clinică?” | 🟡 | Termenul corect e Cabinet. |

### 3.4 `/receptie` — `pages/reception.tsx`
| Secțiune | Afirmația | Verdict | Ce e de fapt |
|---|---|---|---|
| Peste tot | „24/7” | 🟡 | Nu rulează în producție (#105); doar Premium; doar apeluri nepreluate. |
| Hero, stats | „în română și engleză”, „RO · EN” | ❌ | Doar română. Un vorbitor de engleză aude o frază și primește transfer. |
| Hero | ChatMock (bule de chat) | 🟡/❌ | Arată ca un chat. Lipsesc emailul repetat literă cu literă și „Confirmați?”. |
| Stats | „<60 s”, „−40% neprezentări” | ⚠️ | Nemăsurate. |
| 02 Canale | TELEFON, EMAIL, PORTAL, TABLETĂ, LINK → agendă | ❌/🟡 | Canalele reale: Telefon (AI), Recepție, Portal, Venit direct. Emailul doar trimite. Tableta nu programează. Linkurile `/f` au dispărut. |
| 03 | „Slotul eliberat pleacă spre lista de așteptare” | ❌ | Nu există listă de așteptare. |
| 03 | „Cine nu răspunde primește un telefon” | ❌ | Nu există apeluri spre pacienți. |
| 03 | „confirmare dintr-un răspuns” | 🟡 | Butonul „Confirm prezența” din email și portal. |
| 03 | „rechemarea pacienților cronici” | 🟡 | Rechemarea e pentru pacienții fără vizită de N luni. |
| 04 | „Patru replici”, „±3 h” | ❌ | 8–12 replici. 3 sloturi înainte și 3 după, în aceeași zi. |
| 04, 05 | „Recepționera vede totul în inbox … aprobare dintr-un click” | ❌ | Nu există inbox de conversații AI și nici aprobare de către recepție. |
| 05 | placeholderele `reception/inbox`, `reception/staging` | ❌ | Ecranele nu există. |
| 05 | „Preia conversația oricând” | ❌ | Doar transferul inițiat de AI. |
| 05 | Urgențe „cu telefonul redirecționat” | ❌ | Apelul se închide după mesajul 112. |
| 05, 06 | Tableta: „se prezintă singur”, „confirmă sosirea” | ❌ | Tableta are doar formulare și consimțăminte; nu înregistrează sosirea. |
| 06 | `f/form` „formular trimis pe link” | ❌ | Formularele sunt în portal. |
| 07 | „Înregistrare anunțată, consimțământul se notează” | ❌ | Se spune „procesat automat”; audio nu se păstrează. |
| 07 | „Număr dedicat pe numele cabinetului” | 🟡 | Numărul e Twilio, pe contul NeuralMed. |
| FAQ | „portezi numărul” | 🟡 | Doar redirecționare; portare nu există. |
| FAQ | „Poate confirma singur? Da, dacă activezi confirmarea automată” | ❌ | Nu există comutatorul; programarea se face după „da”-ul pacientului. |
| CTA | „Sună numărul demo” | 🟡 | Nu e afișat niciun număr; merge doar pentru telefoane legate de un cabinet demo. |

### 3.5 `/raportare` — `pages/reporting.tsx`
| Secțiune | Afirmația | Verdict | Ce e de fapt |
|---|---|---|---|
| Metadata, hero, diagramă | „Birocrația CNAS, pregătită automat”, „raportare SIUI”, „CNAS · SIUI EXPORT” | ❌ | Nu există. |
| Hero | „facturi … bilete de trimitere … trimise” | 🟡 | Facturile pleacă din produs; scrisoarea de trimitere e privată; nimic nu se trimite. |
| 02 | 3 carduri cu „TODO — descriere scurtă…” | ❌ | **Vizibile pe site.** |
| 03 | placeholder `billing/report`, legenda „TODO” | ❌ | Ecranul nu există. |
| — | Ce există și nu apare | ➕ | `/reports`: Operațional, Clinic, Recepția AI, Canale de programare, pe medic și pe specialitate, trend pe 6 luni, raportul lunar pe email, exporturi xlsx/csv, jurnalul de acces GDPR, consimțăminte. |

### 3.6 `/pricing` — `pages/pricing.tsx`, `plans.ts`
| Secțiune | Afirmația | Verdict | Ce e de fapt |
|---|---|---|---|
| Metadata | „Start, Cabinet și Clinică” | ❌ | Starter, Professional, Premium. |
| Metadata | „14 zile gratuit pe orice plan, fără card” | ❌ | Doar Professional, prin Checkout cu card. Codul spune să nu promovăm perioade de probă (`plans.ts:23-25`). |
| Hero | „Mai puțin decât o zi de recepție” | ❌/⚠️ | — |
| Starter | „Recepție la telefon, cu remindere pe email” (și rândul din tabel) | 🟡 | Mementourile ✅. Pe Starter nu există telefonie, deci formularea induce în eroare lângă „Recepția AI la telefon” (Premium). |
| Starter | „formulare pe link” | ❌ | Formularele sunt în portal. |
| Premium | „Urgențele, direcționate către un om și 112” | 🟡 | Nu există transfer live. |
| CTA | „Creați contul” | 🟡 | Planul ales nu se transmite; toate conturile pornesc pe Starter. |
| Tabel | „Mesaje de follow-up” | 🟡 | E chestionarul din portal. „Mesaj” are alt sens în GLOSSARY. |
| Tabel | „Facturi pentru pacienți” | 🟡 | Iese în etapa 7. |
| Tabel | „Raportare SIUI: În lucru” | ✅ | Singurul loc corect. |
| FAQ | „schimbați planul din … Facturare” | 🟡 | Planul se schimbă din Profil › Contul meu. |
| FAQ | „La anulare: cont în regim de citire” | 🟡 | Se oprește doar AI-ul; restul rămâne editabil. |
| Ton | „dumneavoastră” | 🟡 | Restul site-ului folosește „tu” (D5). |

### 3.7 `/contact` — `pages/contact.tsx`, `DemoRequestForm`
| Secțiune | Afirmația | Verdict | Ce e de fapt |
|---|---|---|---|
| Carduri | „Vânzări și suport … Email sau telefon” | 🟡 | Nu e afișat niciun număr. |
| Demo | „Primești pe email linkul de acces” | 🟡 | Nu pleacă automat: e nevoie de un click în Platformă sau de o Automatizare. |
| Demo | „Telefon: sună la numărul cabinetului demo” | ❌ | Niciun număr; apelantul necunoscut e refuzat. |
| Demo | „numele cabinetului / clinicii” | 🟡 | Termenul „clinică” e de evitat. |
| FAQ | „Nu e nevoie de instalare” | 🟡 | Agentul CNAS și tableta se instalează. |
| FAQ | „DPA se discută înainte de abonare” | 🟡 | DPIA e încă ciornă. |
| Peste tot | „răspundem în aceeași zi”, „un email pe lună” | ⚠️ | Promisiuni de serviciu, nu de cod. |

### 3.8 Funcții reale pe care site-ul nu le spune (➕)

**Pacientul (pagina nouă `/pacienti`):**
- un Cont de pacient pentru toate cabinetele;
- Persoane în grijă;
- programări cu Confirm / Mut / Anulez, din email sau din portal;
- programare nouă online, pentru tipurile de vizită permise de cabinet, cu termenul de mutare;
- formulare și declarații în portal;
- Mesaje cu Recepția;
- Fișa: analize confirmate, documente, sumarul vizitei, Nota de la medic;
- chestionarul de follow-up;
- rechemarea pe email, cu consimțământ;
- aplicația instalabilă cu push;
- emailurile nu conțin niciodată Date clinice.

**Asistentul medicului:**
- „acest pacient” luat din ecran;
- căutare fără diacritice și în orice ordine; omonimii sunt arătați, nu ghiciți;
- memoria turelor;
- răspuns în flux (streaming);
- date clinice: medicație, alergii, diagnostice, documente, răspunsuri la formulare;
- propune Nota de la medic;
- deschide ecranele și ghidurile;
- cuvânt de activare pe dispozitiv;
- datele de identitate nu ajung la model;
- setul de evaluare în CI.

**Scrib AI:**
- transcrierea anonimizată înainte de LLM;
- fiecare câmp cu citatul din transcriere și scorul de încredere;
- medicația confirmată linie cu linie;
- nota confirmată nu se mai schimbă (doar completări);
- consultație fără înregistrare, cu notă manuală pe același formular și ciorne offline;
- reluare după un tab închis;
- extragerea buletinelor de analize;
- scrisoarea de trimitere schițată de AI;
- zero retenție la furnizorul de transcriere.

**Recepția AI:**
- transfer live la un om, cu rezumat șoptit;
- mesaj preluat (întârziere, reclamație, rezultate, rețetă, documente);
- programare pentru altcineva sau pentru un copil (Aparținător);
- pacient cunoscut, de pe alt număr;
- emailul cerut și repetat literă cu literă, plus lista „Lipsește emailul”;
- coduri de redirecționare pe operator (Orange, Vodafone, Digi, Telekom);
- alegerea vocii;
- comutatorul de prețuri;
- termenul de autoservire.

**Rapoarte și CNAS:**
- 4 tab-uri și exporturi;
- jurnalul de acces GDPR;
- verificarea asiguratului și a biletelor primite;
- 11 tipuri de documente, dintre care scrisoarea medicală și cea de trimitere ca PDF semnat și arhivat.

---

## 4. Design: `/impeccable audit`

### Scorul
| # | Dimensiunea | Scor | Constatarea principală |
|---|---|---|---|
| 1 | Accesibilitate | 2/4 | Contrast sub AA pe toate paginile: `--lp-faint` #9e9e9e pe alb (2,7:1) și pe #f2f0ee (2,4:1), #616060 pe #202020 (2,6:1), #c9d2fc pe indigo (3,0:1). Text de 9–11 px. 16–28 de ținte sub 44 px pe pagină. Un singur stil `:focus` în CSS-ul de marketing. |
| 2 | Performanță | 3/4 | GSAP și ScrollTrigger pe toate paginile, fără layout thrash. Paginile sunt foarte lungi pe telefon: `/asistent-virtual` 12 756 px, `/receptie` 11 610, `/` 10 813 (~13 ecrane). |
| 3 | Theming | 3/4 | Paleta `--lp-*` are variantă întunecată completă și verificată în capturi. Merită tokeni: mărimile de font scrise direct (9, 13, 22, 38 px), off-ramp în 17 locuri. |
| 4 | Responsive | 3/4 | Niciun overflow orizontal la 390 px, pe nicio pagină și în nicio temă. Pe telefon nu există CTA „Programează demo” în bara de sus (doar Autentificare și meniul). H1 de 76 px pe propoziții lungi ocupă 39% din ecran. |
| 5 | Integritatea implementării | 0/4 | 18 placeholdere goale în locul ecranelor, „TODO” vizibil, cifre și funcții fără acoperire în cod (secțiunea 3), 11 carduri-șablon „iconiță în pătrat deasupra titlului”. |
| **Total** | | **11/20** | **Acceptabil: e nevoie de muncă serioasă** |

**Verdictul de integritate: nu trece.** Sistemul vizual e coerent: alb-negru plat, indigo, Inter cu Geist Mono, umbră decalată. Conținutul pe care îl îmbracă nu e. Capturile goale și afirmațiile neacoperite fac site-ul interschimbabil cu orice „AI pentru clinici”.

### Probleme, pe severitate
**P0**
- **Conținut neacoperit de cod și „TODO” pe pagini live** (secțiunea 3). → texte noi (pasul 2), apoi `/impeccable clarify`.
- **18 placeholdere goale.** → capturi reale (pasul 3).

**P1**
- **Contrast sub AA** pe `--lp-faint`, pe legende și pe textul secundar din benzile închise. Legendele de sub capturi, etichetele cu majuscule și subsolul se citesc greu. → `/impeccable colorize`: `--lp-faint` ≥ 4,5:1 pe ambele fundaluri.
- **Text de 9–11 px pe textul care se citește:** legendele, etichetele din `StatRow` și din `ChatMock`. Un singur `text-[11px]` cu `tracking-[0.06em]` cu majuscule acoperă tot. → `/impeccable typeset`.
- **Majuscule pe text lung** (80–103 caractere): legendele capturilor și ale diagramelor. → `/impeccable typeset`.
- **Ținte de atingere sub 44 px** în bara de sus, în subsol și pe toggle-urile de temă și limbă. → `/impeccable adapt`.
- **Fără stiluri de focus vizibile** în marketing. → `/impeccable harden`.

**P2**
- **11 carduri „iconiță în pătrat deasupra titlului”** (Încredere, Scrib „Trei moduri”, Asistent „Ce poți cere”). → `/impeccable layout`.
- **H1 de 76 px pe propoziții de 42–45 de caractere** (`/scrib-ai`, `/receptie`). → `/impeccable typeset`.
- **`/asistent-virtual`:**
  - gol alb mare după secțiunea 03 (pin GSAP);
  - „Derulează — mă prezint” acoperit de alt text;
  - ritmul titlurilor H2 (30 px deasupra, 80 px dedesubt).

  → `/impeccable layout`.
- **Lungime pe telefon:** paginile cer 10–13 ecrane de scroll. → `/impeccable distill` pe secțiunile care se repetă între pagini (StatRow, aceleași placeholdere de 2–3 ori).
- **CTA principal lipsă în bara de sus pe telefon.** → `/impeccable adapt`.

**P3**
- 17 mărimi de font în afara scării din `DESIGN.md`.
- Geist Mono pe 82–93% din text (detectorul o marchează ca „font suprafolosit”). E o alegere asumată în `DESIGN.md`; o păstrez, dar o scot de pe paragrafele lungi.

### Ce funcționează
- Identitatea vizuală e clară și consecventă pe 6 din 7 pagini.
- Tema întunecată e completă, iar indigo rămâne invariabil.
- Niciun overflow pe telefon.
- `prefers-reduced-motion` e respectat în ambele sisteme de animație.
- RO/EN merge fără reîncărcare.
- Componentele comune (`PageHero`, `Section`, `FeatureGrid`, `StepFlow`, `FAQ`) fac rescrierea ieftină.

### Comenzile recomandate, în ordine
1. **[P0]** Texte noi (pasul 2), apoi `/impeccable clarify` pe fiecare pagină.
2. **[P1]** `/impeccable typeset`: scara de mărimi, majusculele, H1.
3. **[P1]** `/impeccable colorize`: contrastul `--lp-faint` și al textului din benzile închise.
4. **[P1]** `/impeccable adapt`: ținte de 44 px, CTA pe telefon, lungimea paginilor.
5. **[P1]** `/impeccable harden`: focus vizibil, ARIA pe toggle-uri și FAQ.
6. **[P2]** `/impeccable layout`: cardurile-șablon, ritmul de pe `/asistent-virtual`.
7. **[P2]** `/impeccable distill`: secțiunile repetate.
8. `/impeccable polish` la final.

---

## 5. Ce urmează după acordul tău
1. **Răspunsurile la D1–D7.**
2. **Pasul 2:** `docs/marketing/texte-landing.md`, pagină cu pagină, RO/EN, cu dovada din cod pentru fiecare afirmație. Îl aprobi pe previzualizare.
3. **Pasul 3, după #95:** capturile reale, inclusiv portalul pe telefon.
4. **Pasul 4:** textele în pagini, plus comenzile impeccable de mai sus, SEO, `PRODUCT.md`.
5. **Verificarea finală:** auditul de conținut rulat din nou, cu țintă 0 ❌ și 0 ⚠️. Detectorul impeccable trebuie să nu mai găsească contrast sau text sub 12 px.
