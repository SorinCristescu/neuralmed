# Înregistrări noi pentru scribul AI din demo: trei consultații de cardiologie

> **Stare (2 noiembrie 2026):** livrat — #159 (partea B, vocea Avei), #161 (partea A, consultațiile 05–07).

Data: 29 oct. 2026. Worktree: `../neuralmed-scrib-audio`, ramura `feat/demo-scribe-audio`.

Planul are două părți:
- **Partea A:** înregistrările pentru scribul AI din demo.
- **Partea B:** vocea Avei pentru textele noi de pe `/asistent-virtual`.

Partea B e independentă și propun s-o livrez prima.

## Ce vrem

Cele patru înregistrări de pe pagina Demo se înlocuiesc cu trei consultații de cardiologie mai lungi și mai grele. Ele vin din documentele de test din `~/Desktop/documente test neuralmed/`:

| # | Document | Pacient | Ce testează | Lungime text | Durată audio estimată |
|---|----------|---------|-------------|--------------|-----------------------|
| 05 | `consultatie_cardiologie_transcript.txt` | Mihai Ionescu, 58 de ani, cu soția | prima consultație de cardiologie: angină stabilă CCS II, suspiciune de apnee în somn, alergie la contrast iodat, ibuprofen oprit, multe investigații | ~22.000 caractere | ~22–25 min |
| 06 | `consultatie_B_fa_control_transcript.txt` | doamna Popa, 71 de ani | control FA: FA persistentă, EHRA 2b, doze de Eliquis omise, sunătoare oprită, ETE + cardioversie, Concor crescut | ~8.400 caractere | ~9 min |
| 07 | `consultatie_C_ic_decompensata_transcript.txt` | domnul Dumitru, cu fiica | IC decompensată NYHA IV: furosemid oprit, SpO2 89%, internare azi, fără rețetă | ~7.100 caractere | ~8 min |

În demo, fiecare înregistrare are în spate un pacient cu fișă: istoric, medicamente, analize și o programare azi la medic. Așa poate compara scribul ce aude cu ce știe deja. Prin urmare, cei trei pacienți se adaugă în blueprint cu fișe care se potrivesc conversațiilor.

## Decizii luate (29 oct.)

- **Varianta completă:** pacienți noi în blueprint, audio nou, înregistrările vechi scoase de pe pagina Demo.
- **Medicul este femeie.** Pacienții spun „doamna doctor” în toate trei conversațiile, deci medicul are voce feminină, iar conversațiile se atribuie unei doctorițe cardiolog.
- **Doctorița este Dr. Ana Pop.** Proprietarul cabinetului demo, „Dr. Andrei Pop”, se redenumește în „Dr. Ana Pop” (`ana.pop@example.com`). O a șasea persoană în demo ar fi cerut orar, calendar și comutator noi.
  - Se schimbă: `src/lib/demo/personas.ts`, scrisorile din `family.ts` adresate „Dr. Andrei Pop”, comentariile din `cardiology.ts`, `docs/demo-script.md`, `docs/documentatie-ghid-autor.md` și `docs/plans/cabinet-demo.md`, unde e cazul.
  - Capturile din Documentație vor arăta numele vechi până la următoarea refacere.
  - Cabinetele demo deja create păstrează numele vechi până la următoarea resetare.
- **Datele rostite devin relative.** Fișele din demo se mută cu o săptămână în fiecare săptămână (`dates.ts`), dar fișierul audio nu se mută. În copia pentru audio, datele fixe devin relative:
  - „analizele de pe 5 octombrie” → „analizele de săptămâna trecută”;
  - „internare pe 26 octombrie” → „internare de zi peste o săptămână”;
  - „control pe 11 ianuarie” → „control peste trei luni”;
  - „ne revedem pe 9 noiembrie” → „ne revedem în două săptămâni”.

  Documentele de pe Desktop rămân neatinse.
- **Asistenta devine „Elena”** în audio, în loc de „Raluca”, ca persoana din demo (Elena Dobre).
- **Toate cele 4 înregistrări vechi (01–04) se înlocuiesc.**
  - Scripturile `01`–`04` se șterg din `scripts/demo/consultations/`, iar MP3-urile lor din storage-ul demo.
  - Pacienții lor (Mariana Dumitrescu, Andreea Mocanu, Cosmin Tudose, Gheorghe Neagoe) rămân în demo ca pacienți obișnuiți: fișa rămâne, dar fără programarea de scrib de azi.
  - Pagina Demo are doar cele 3 înregistrări noi, toate pentru Dr. Ana Pop. Dr. Ioana Marin rămâne fără înregistrare de scrib. Ca Medic (Ioana Marin), pagina Demo arată în continuare lista goală, cum o arată deja persoanelor fără rol de medic. Verific că nu apare un gol ciudat.

## Ce s-a schimbat la implementare (29 oct.)

- **Cheile pacienților** sunt `c24`, `c25` și `c26` (`c11`–`c13` erau ocupate), în `src/lib/demo/blueprint/cardiology-4.ts`. Cabinetul are acum 53 de pacienți cu fișă: 26 de cardiologie și 27 de medicină de familie.
- **Fișa lui Mihai Ionescu e sumară**, cum e la o primă consultație: HTA, diabet, dislipidemie, tratamentul, analizele și biletul de trimitere. Nu are nicio consultație de-a noastră. Restul îl spune pacientul, iar scribul trebuie să-l găsească:
  - istoricul familial;
  - alergia la contrast și intoleranța la perindopril;
  - litiaza renală și gonartroza;
  - ibuprofenul și aspirina luate fără recomandare.

  Testele permit un pacient fără consultații doar dacă e caz de scrib cu „Consultație cardiologie”.
- **Fișa lui Constantin Dumitru** arată furosemidul și spironolactona ca active. Că pacientul a oprit furosemidul, iar medicul de familie spironolactona, se află doar din conversație.
- **Gheorghe Neagoe (`f01`) păstrează programarea de azi la Dr. Ioana Marin, fără înregistrare** (`SEEN_TODAY`). De el depind capturile din Documentație pentru „Începe consultația” și chestionar (`scripts/docs/ecrane/consultatia.ts`). Tot cu el poate încerca persoana „Medic” scribul live.
- **Pagina Demo arată fiecărei persoane doar înregistrările pacienților ei** (`recordingsFor`). Dr. Ioana Marin nu mai vede înregistrări pe care nu le poate folosi.
- **Pacienții de scrib** nu mai primesc alte programări în fereastra calendarului: povestea lor e consultația de azi.
- **Chestionarul de dinainte de vizită** al Marianei Dumitrescu (`c07`) trece la Mihai Ionescu (`c24`).
- **Vocile** (ElevenLabs, `eleven_multilingual_v2`):

  | Rol | Voce |
  |-----|------|
  | doctorița | Mirela |
  | Ionescu | Cornel |
  | soția lui | Ama |
  | Popa | Lara |
  | Dumitru | Leon Ciobanu |
  | fiica lui | Andreea |
  | asistenta | Ioana |

  Le-am ales după o probă transcrisă automat: toate au ieșit inteligibile.
- **La livrare se adaugă un pas:** `scripts/demo/upload-static-files.ts` pe storage-ul demo. Altfel, PDF-urile noilor pacienți (buletine, bilet de trimitere, scrisori) nu există și „Descarcă” nu merge. Fișierele existente nu se schimbă, deci `DEMO_SEED_VERSION` rămâne 3.

## Pașii

### 1. Generatorul audio acceptă oricâți vorbitori
`scripts/demo/generate-consultations.ts` citește acum doar `MEDIC:` și `PACIENT:`, cu două voci.
- Orice etichetă în majuscule devine vorbitor: `MEDIC`, `PACIENT`, `PACIENTĂ`, `ASISTENTĂ`, `SOȚIA`, `FIICA`. Vocea vine dintr-o linie `voce_<etichetă>: <voice id>` (de exemplu `voce_soția:`). O etichetă fără voce oprește generarea cu un mesaj clar.
- Se ignoră marcajele de timp (`[05:10]`) și liniile `[NOTĂ: …]`. Indicațiile din text, ca `[râde jenat]`, se scot din replică.
- `parseScript` primește teste unitare: vorbitori multipli, voci lipsă, note și marcaje ignorate. Scripturile 01–04 trebuie să se citească la fel ca înainte.

### 2. Scripturile noi
`scripts/demo/consultations/05-cardiologie-angina.md`, `06-cardiologie-fa.md`, `07-cardiologie-ic.md`, în formatul celor vechi:
- un antet cu pacientul, medicul, ce e în fișă și **ce trebuie să extragă scribul** (lista de verificare pentru test);
- liniile cu vocile;
- conversația, cu adaptările de la deciziile 2 și 3.

### 3. Vocile (ElevenLabs, `eleven_multilingual_v2`)
Aleg voci care sună natural în română:
- doctorița: o voce feminină, calmă și sigură;
- Ionescu: bărbat de ~58 de ani; soția lui: femeie de ~55 de ani;
- doamna Popa: femeie de ~71 de ani;
- domnul Dumitru: bărbat în vârstă, cu respirație grea dacă se poate; fiica lui: femeie de ~40 de ani;
- asistenta: femeie tânără.

**Înainte de generarea completă**, fac o probă de ~30 de secunde pentru fiecare voce și ți-o trimit s-o asculți. Cost total estimat: ~37.000 de caractere ElevenLabs, plus ~2.000 pentru probe.

### 4. Pacienții în blueprint (`src/lib/demo/blueprint/cardiology-*.ts`)
Trei profiluri noi, la medicul `owner`. Datele sunt scrise ca de obicei față de luni, 5 oct. 2026 (`AUTHORED_MONDAY`).

- **Mihai Ionescu**, 58 de ani, contabil, trimis de medicul de familie Dr. Popescu. Nu are consultații anterioare de cardiologie.
  - Istoric: HTA din 2014, DZ tip 2 din 2019 (îl tratează diabetologul), dislipidemie, gonartroză stângă (iulie), litiază renală (2019), apendicectomie (1990), fost fumător (33 de pachete-an, s-a lăsat în 2021).
  - În familie: tatăl a avut infarct la 52 de ani, fratele are stent de la 61 de ani, mama a avut HTA și AVC.
  - Medicamente: Candesartan 16, Amlodipină 5, Metformin 1000 ×2, Atorvastatină 20.
  - Alergie: urticarie la contrast iodat. Intoleranță: tuse la perindopril.
  - Analize din 28 sept.: CT 238, LDL 156, HDL 38, TG 220, glicemie 142, HbA1c 7,6, creatinină 1,1, eGFR 76, K 4,6, Na 139, TSH 2,1, ALT 32.
  - Bilet de trimitere la Documente.
  - Aspenterul și ibuprofenul **nu** sunt în fișă: le află scribul din conversație.
- **Viorica Popa** (prenumele nu apare în conversație), 71 de ani.
  - Istoric: FA paroxistică, HTA, gastrită.
  - Consultație anterioară în aprilie: ritm sinusal, FE 60%, 70 kg.
  - Medicamente: Eliquis 5 ×2, Concor 2,5, Prestance 5/5, Omeprazol 20.
  - Alergie: erupție la Biseptol (cotrimoxazol).
  - Analize din 5 oct.: creatinină 1,0, eGFR 58, K 4,2, Hb 12,8, TSH 0,9, NT-proBNP 1450.
- **domnul Dumitru** (prenume nou, de exemplu Constantin), vârstă potrivită cu povestea (~68 de ani).
  - Istoric: IC cu FE redusă, infarct cu stent în 2022, BRS complet, fumător activ.
  - Consultație anterioară în iunie: FE 30%, creatinină 1,2, 78 kg.
  - Medicamente: Entresto 49/51 ×2, Concor 5, Forxiga 10, Aspirină 75, Atorvastatină 80, Furosemid 40. Spironolactonă 25 oprită în august de medicul de familie (K 5,6).
  - Analize din 9 oct. de la medicul de familie: NT-proBNP 6800, creatinină 1,6, K 4,9, Na 132.

`SCRIBE_CASES` și `DEMO_RECORDINGS` primesc cele trei cazuri noi. Fiecare pacient are programare azi la doctoriță, ca până acum. Pentru c07 și f01, răspunsurile la formularul de dinainte de vizită (`INTAKE_ANSWERS`) rămân legate de următoarea lor programare. Le verific, ca să nu vorbească despre o vizită care nu mai e azi.

### 5. Teste și verificări
- `tests/unit/demo-blueprint.test.ts`, `tests/unit/demo-scenarios.test.ts` și `tests/isolation/demo-seed.test.ts` se actualizează: număr de pacienți, cazuri de scrib, nume.
- Un test nou: fiecare `DEMO_RECORDINGS` are script în `scripts/demo/consultations/`, iar fiecare vorbitor din script are voce.
- Rulez testele, typecheck-ul și lint-ul repo-ului.

### 6. Livrare (definiția „gata”)
1. PR și CI verde. Merge-ul se face doar cu acordul tău.
2. Generez MP3-urile și le încarc în storage-ul **demo**: `generate-consultations.ts --upload`, care refuză proiectul de producție.
3. Redeploy al demo-ului din `main` și o resetare a unui cabinet demo.
4. Pe demo.neuralmed.io, ca Dr. Ana Pop:
   - verific că pagina Demo arată cele trei înregistrări, iar codurile QR pornesc audio;
   - înregistrez cel puțin consultația 06 cu scribul, de pe telefon lângă laptop;
   - compar nota rezultată cu lista „ce trebuie să extragă scribul”.

Nu e nevoie de migrații. Fișierele MP3 nu intră în git, ca până acum.

## Partea B: vocea Avei pentru textele noi de pe `/asistent-virtual`

### Ce s-a întâmplat
PR-ul #157 (29 oct.) a rescris textele narate din `src/components/features/landing/voice-lines.ts` și a șters fișierele MP3 vechi din `public/assets/audio/`. Fișiere noi nu s-au generat. Au rămas doar `greeting.mp3` și `s-cta.mp3`, ale căror texte nu s-au schimbat.

Pentru cele 4 secțiuni rescrise (`s-not`, `s-ask`, `s-act`, `s-refs`), playerul (`landing/audio.ts`) nu găsește fișierul și tace. Pe producție, Ava vorbește acum doar la salut și la final.

### Pașii
1. **Repar `npm run gen:voice`.** Scriptul încarcă doar `.env.local`, dar cheile ElevenLabs (`ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL`) sunt în `.env`, așa că acum scriptul s-ar opri cu „Missing …”. Îl fac să încarce `.env`, iar `.env.local` doar dacă există și ca valori care le suprascriu pe cele din `.env` (`--env-file=.env --env-file-if-exists=.env.local`).
2. **Generez cele 4 clipuri lipsă** cu vocea Avei (`ELEVENLABS_VOICE_ID`), aceeași ca la `greeting` și `s-cta`, ca vocea să rămână una singură. Rulez `npm run gen:voice`, fără `--force`, deci se generează doar ce lipsește. Sunt ~950 de caractere ElevenLabs.
3. **Ascult clipurile** și ți le trimit înainte de commit. Atenție la „Confirmă” / „Renunță” (nume de butoane) și la „15:00”. Dacă ora sună ciudat, o scriu în textul pentru voce ca „ora trei”, iar textul de pe ecran rămâne „15:00”.
4. **Test nou** în `tests/unit/landing-voice.test.ts`: fiecare id din `CLIP_IDS` are fișier în `public/assets/audio/<id>.mp3`. Data viitoare când se schimbă un text fără clip nou, CI-ul pică în loc să tacă Ava.
5. **Commit** cu cele 4 MP3-uri (ele stau în git, spre deosebire de înregistrările demo).
6. **Verificare** pe localhost și apoi pe producție, după merge: `/asistent-virtual`, cu sunetul pornit, derulat prin toate secțiunile. Ava trebuie să vorbească la fiecare.

### Livrare separată
Partea B nu depinde de partea A și e mică. Propun s-o livrez **prima, într-un PR separat** (ramura `fix/ava-voice-clips`, worktree `../neuralmed-ava-voce`), ca Ava să vorbească din nou pe site fără să aștepte pacienții noi din demo.

## Riscuri

- **Consultația 05 durează ~25 de minute.** Scribul înregistrează în bucăți de 60 de secunde, deci nu există o limită de fișier. Merită totuși verificat că procesarea unei note atât de lungi se termină fără timeout. Asta e chiar o parte utilă a testului.
- **Pronunția.** Termenii medicali (CHA2DS2-VA, NT-proBNP, NYHA, TAPSE) pot ieși ciudat în ElevenLabs. Dacă proba sună rău, îi scriu în audio cum se citesc („N-T pro B-N-P”), fără să schimb fișa.
