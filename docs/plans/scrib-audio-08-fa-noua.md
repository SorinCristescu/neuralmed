# A patra înregistrare pentru scribul AI din demo: fibrilație atrială nou descoperită

> **Stare (2 noiembrie 2026):** livrat — `6682345`.

Data: 31 oct. 2026. Worktree: `../neuralmed-scrib-08`, ramura `feat/demo-scribe-08`.
Metoda e cea din `docs/plans/scrib-audio-cardiologie.md` (consultațiile 05–07).

## Ce vrem

Pe pagina Configurator demo apare o a patra înregistrare, `08`, pentru Dr. Ana Pop. Sursa e `~/Desktop/consultatie_noua.txt`:

- **Pacienta:** doamna Stoica, 71 de ani, vine cu soțul (Mircea).
- **Cazul:** fibrilație atrială persistentă nou descoperită, cu debut incert.
- **Ce testează la scrib:**
  - anticoagulare nou începută (apixaban, cu verificarea criteriilor de doză);
  - aspirină luată din proprie inițiativă, oprită;
  - AINS aproape zilnic, oprite, cu paracetamol în loc;
  - doza de metformin corectată de soț;
  - alergie la penicilină;
  - suspiciune de apnee în somn, spusă de soț;
  - căderea pe scări;
  - o corectură dictată („bisoprolol 5… nu, 2,5”);
  - o întrerupere a asistentei despre alt pacient, care nu are loc în notă.
- **Lungimea:** ~14.300 de caractere rostite, deci ~14–15 minute de audio.

Documentul de pe Desktop rămâne neatins. Adaptările se fac în copia din `scripts/demo/consultations/`.

## Adaptări în text (aceleași reguli ca la 05–07)

1. **Medicul devine Dr. Ana Pop.**
   - „Sunt doctorul Ionescu” → „Sunt doctor Ana Pop”.
   - „domnule doctor” → „doamna doctor” (8 locuri).
   - Mai e un motiv: „Ionescu” e deja pacientul din consultația 05.
2. **Asistenta „Ioana” devine „Elena”** (9 locuri), ca Elena Dobre din demo.
3. **Pacienta devine Magdalena Stoica.** „Elena Stoica” s-ar confunda cu asistenta Elena.
   - Soțul îi spune „Lena”, care merge și pentru Magdalena.
   - Medicul o numește o singură dată cu prenumele.
4. **Datele fixe devin relative**, pentru că fișa din demo se mută în fiecare săptămână, iar audio nu.
   - „din 12 octombrie” (EKG-ul și analizele de la medicul de familie) → „de săptămâna trecută”.
   - „pe 26 noiembrie la ora 10” → „peste patru săptămâni, joi, la ora 10”.
   - „ne vedem pe 26” → „ne vedem peste patru săptămâni”.
   - Lunile din istoric devin și ele relative, ca să nu sune ciudat în altă lună a anului:
     - „în iulie” → „acum vreo trei luni”;
     - „în august” → „acum vreo două luni”;
     - „în septembrie” → „acum o lună și ceva”.
5. **Conținutul medical nu se schimbă.** Scorul rămâne „CHADS-VASc 4”, așa cum îl spune medicul în document. Consultația 06 folosește CHA2DS2-VA; nu le aliniez fără acordul tău.

## Vocile (ElevenLabs, `eleven_multilingual_v2`)

| Rol | Voce |
|-----|------|
| medic (Dr. Ana Pop) | Mirela, ca la 05–07 |
| asistenta (Elena) | Ioana, ca la 05–07 |
| pacienta, 71 de ani | **voce nouă**, diferită de Lara (doamna Popa din 06), ca cele două paciente cu FA să nu sune la fel |
| soțul, ~74 de ani | **voce nouă**, diferită de Cornel (05) și de Leon Ciobanu (07) |

Pentru cele două voci noi fac o probă de ~30 de secunde pe 2–3 candidate. O verific prin transcriere automată și ți-o trimit s-o asculți înainte de generarea completă.

**Cost estimat:** ~14.300 de caractere ElevenLabs pentru consultație, plus ~2.000 pentru probe.

## Pacienta în blueprint (`c27`, `src/lib/demo/blueprint/cardiology-4.ts`)

Magdalena Stoica, 71 de ani, contabilă pensionară, la medicul `owner`. E o primă consultație de cardiologie (`cardio_consult`), fără consultații anterioare de-ale noastre, ca Mihai Ionescu (`c24`).

**În fișă** e doar ce vine pe biletul de trimitere al medicului de familie:
- Istoric: HTA de ~15 ani, DZ tip 2 de 8 ani, dislipidemie, gonartroză, colecistectomie (2010).
- Medicamente: Amlodipină 10, Prestarium 5, Metformin 1000 ×2, Rosuvastatină 10.
- Analize de săptămâna trecută: Hb 12,8, trombocite 230.000, creatinină 1,1, eGFR 51, K 4,5, Na 139, TSH 1,9, HbA1c 7,4, LDL 96, transaminaze normale.
- Bilet de trimitere la Documente.

**Nu sunt în fișă**, ca să le găsească scribul din conversație:
- aspirina și AINS;
- alergia la penicilină;
- istoricul familial;
- sforăitul și apneele;
- căderea;
- episodul cu furculița.

**Programarea:**
- Pacienta are programare azi la Dr. Ana Pop și intră în `SCRIBE_CASES` și `DEMO_RECORDINGS`, cu titlul „Cardiologie: fibrilație atrială nou descoperită, începerea anticoagulării”.
- Cabinetul ajunge la 54 de pacienți.
- Cabinetele demo existente o primesc la următoarea resetare (automat, în fiecare noapte, sau „Resetează acum”).

## Pașii

1. **Scriptul** `scripts/demo/consultations/08-cardiologie-fa-noua.md`, în formatul celor existente:
   - antetul cu pacienta, medicul, ce e în fișă și **ce trebuie să extragă scribul** (lista pentru test);
   - liniile `voce_medic`, `voce_pacientă`, `voce_soț`, `voce_asistentă`;
   - conversația, cu adaptările de mai sus.
2. **Probele de voce.** Ți le trimit și aștept alegerea ta.
3. **Blueprint-ul și înregistrarea:**
   - `c27` în `cardiology-4.ts`;
   - `SCRIBE_CASES` în `blueprint/index.ts`;
   - `DEMO_RECORDINGS` în `recordings.ts`;
   - biletul de trimitere în fișierele statice demo, dacă e nevoie.
4. **Testele:**
   - `tests/unit/demo-blueprint.test.ts`, `tests/unit/demo-consultations.test.ts` și `tests/isolation/demo-seed.test.ts` se actualizează (număr de pacienți, cazuri de scrib);
   - rulez testele, typecheck-ul și lint-ul.
5. **Livrarea, după acordul tău pentru merge:**
   1. Codul ajunge în `main`.
   2. `generate-consultations.ts --only 08 --upload` pe storage-ul **demo** (scriptul refuză producția).
   3. `upload-static-files.ts`, dacă biletul de trimitere e PDF nou.
   4. Redeploy al demo-ului și o resetare de cabinet.
6. **Verificarea pe demo.neuralmed.io, ca Dr. Ana Pop:**
   - pagina Configurator demo arată 4 înregistrări;
   - codul QR al lui 08 pornește audio;
   - pacienta Magdalena Stoica are programare azi;
   - butoanele „Descarcă” funcționează.

Nu e nevoie de migrații. Fișierul MP3 nu intră în git.

## Riscuri

- **Pronunția:** „CHADS-VASc”, „HAS-BLED”, „QTc”, „EHRA 2b”. Dacă ies ciudat în probă, le scriu în textul pentru voce cum se citesc, fără să schimb fișa.
- **Zgomotul de fond nu se aude:** liniile `[NOTĂ: examen obiectiv]`, `[NOTĂ: ecografie ~3 minute]` nu se citesc, ca la 05–07. Pauzele lungi din cabinetul real nu apar în audio.

## Ce s-a schimbat la implementare (31 oct.)

- **Vocile noi:**

  | Rol | Voce |
  |-----|------|
  | pacienta | Corina Ioana |
  | soțul | Andrei – Narrator |

  Le-am ales după probe transcrise automat (toate au ieșit cuvânt cu cuvânt), cu acordul tău („alege tu”). Contul nu are voci românești feminine de vârsta a treia, iar singura voce masculină „old” (L. Ciobanu) e deja la 07.
- **Termenii medicali:** „CHADS-VASc”, „HAS-BLED”, „QTc” și „EHRA 2b” s-au transcris corect din vocea Mirelei. Nu a fost nevoie de rescriere fonetică.
- **Scriptul:** 138 de replici, 13.437 de caractere.
- **Datele:**
  - Analizele, EKG-ul și biletul de trimitere de la medicul de familie au data de 29 sept. 2026, adică „săptămâna trecută” față de `AUTHORED_MONDAY`.
  - Medicul de familie e Dr. Mihaela Georgescu („doamna doctor de familie” din conversație).
- **Testul pentru primii pacienți fără consultații** (`demo-record-builders`) acceptă acum `c24` și `c27`.
