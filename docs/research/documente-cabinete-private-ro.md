# Documentele unui cabinet medical privat din România: inventar pentru șabloane

Tichet: #183 („7.R · Cercetare: documentele cabinetelor private din România ca șabloane”).
Data cercetării: 2026-10-30. Textele legale sunt citite în forma consolidată de pe legislatie.just.ro, la data accesării.

> **Nu e consultanță juridică.** Raportul inventariază ce cer actele normative și ce există deja în NeuralMed.
> **Niciun șablon nu se livrează înainte să-l revadă un medic** (și, pentru textele GDPR, un specialist în protecția datelor).
> Vezi secțiunea 6.

## Cum se citește raportul

- **[Fapt]**: ce spune un act normativ, cu sursa alături. Formulările între ghilimele sunt citate exact.
- **[Recomandare]**: propunerea mea pentru NeuralMed. Nu o cere nicio lege.
- **[Neverificat]**: nu am confirmat-o într-o sursă primară. Trebuie verificată înainte să ne bazăm pe ea.

Cabinetul privat la care se referă raportul este cabinetul fără contract CNAS. Formularele CNAS (bilet de trimitere decontat, rețetă compensată, concediu medical) rămân în afara inventarului. Așa a decis deja `src/features/documents/catalogue.ts`: D1, D2, D6, D7 și D9 sunt amânate.

## 1. Rezumat

1. **[Fapt]** Singurul model legal de **consimțământ informat** este formularul din **Anexa 1** la Normele aprobate prin **Ordinul MS 482/2007**. Anexa a fost introdusă prin **Ordinul MS 1411/2016**. Același formular conține și **refuzul** actului medical (declarația II). Completarea lui este obligatorie: art. 8 alin. (7) din Norme.
2. **[Fapt]** **Ordinul MS 1410/2016** (normele Legii 46/2003) aprobă alte cinci modele în vigoare:
   - acordul pentru filmare sau fotografiere;
   - acordul pentru învățământul medical;
   - cererea de copii după documentele medicale;
   - declarația de primire a copiilor;
   - acordul privind comunicarea datelor medicale către persoanele desemnate de pacient.

   Modelele se aplică și furnizorilor privați (art. 1 din Norme).
3. **[Fapt]** **Teleconsultația** cere consimțământul expres al pacientului, care trebuie să poată fi dovedit. Înainte de sesiune, pacientul primește o listă fixă de informații (HG 1133/2022, Anexa 2, art. 3–5). NeuralMed are Teleconsultații, dar nu are un starter de consimțământ pentru ele.
4. **[Fapt]** Pentru un minor consimte reprezentantul legal. Codul de deontologie CMR (în vigoare din 2026) îi cere acestuia să **declare în scris, pe propria răspundere,** că are această calitate (art. 26 alin. (1)).
5. **[Recomandare]** Starterul `consent_gdpr_health_data` tratează prelucrarea datelor de sănătate ca bazată pe consimțământ. Pentru îngrijirea propriu-zisă, GDPR oferă un temei separat: art. 9 alin. (2) lit. h) și alin. (3). Propun ca documentul de bază să fie o **notă de informare** (art. 13), nu un consimțământ. Consimțământul rămâne pentru scopurile opționale.
6. Partea de documente emise de medic e deja acoperită:
   - scrisoarea medicală;
   - trimiterea privată;
   - recomandarea de investigații;
   - adeverința;
   - rezumatul vizitei;
   - dosarul pentru a doua opinie;
   - notele de consultație pe specialități.

   **Golul e la documentele pe care pacientul le semnează**: consimțământ informat, refuz, reprezentant legal, teleconsultație, persoane desemnate, cerere de copii.

## 2. Ce există deja în NeuralMed

| Unde | Cheie / cod | Nume |
|---|---|---|
| Starter formular (`src/features/forms/starters/index.ts`) | `intake_generic` | Chestionar de pre-consultație |
| Starter formular | `consent_gdpr_contact` | Consimțământ contact (programări și comunicări) |
| Starter formular | `consent_gdpr_health_data` | Consimțământ prelucrare date de sănătate (GDPR) |
| Starter formular | `consent_audio_recording` | Consimțământ înregistrare audio a consultației |
| Starter formular | `doc_medical_letter` | Scrisoare medicală (Anexa 43) |
| Starter formular | `*_clinical_note`, `cardiology_*` | Note de consultație: generică, 10 specialități, cardiologie (pilot) |
| Catalog documente (`src/features/documents/catalogue.ts`) | D3 `medical_letter` | Scrisoare medicală către medicul de familie |
| Catalog documente | D4 `private_referral` | Scrisoare de trimitere (privat) |
| Catalog documente | D5 `investigation_recommendation` | Recomandare investigații (privat) |
| Catalog documente | D8 `medical_attestation` | Adeverință medicală |
| Catalog documente | D10 `visit_summary` | Rezumat post-consultație pentru pacient |
| Catalog documente | D11 `second_opinion` | Dosar pentru a doua opinie |
| Catalog documente (amânate, CNAS) | D1, D2, D6, D7, D9 | Bilete de trimitere CNAS, bilet de internare, concediu medical, recomandare dispozitiv |
| Tipuri de consimțământ (`src/features/patients/consent.ts`) | `CONSENT_KINDS` | `gdpr_contact`, `gdpr_health_data`, `audio_recording` (doar atât) |

## 3. Tabelul documentelor

Prioritate propusă: **P1** = înainte de lansarea către cabinete; **P2** = curând după; **P3** = la cerere. Prioritatea este o **[Recomandare]**. Coloana „obligatoriu/recomandat” este **[Fapt]**, cu temeiul alături.

| # | Document | Obligatoriu / recomandat | Temeiul legal | Cine completează | Există în NeuralMed? | Prioritate |
|---|---|---|---|---|---|---|
| 1 | **Acordul pacientului informat** (general și pe procedură; include consimțământul pentru recoltarea produselor biologice) | Obligatoriu în scris pentru „metode de prevenție, diagnostic și tratament, cu potențial de risc”, pe formularul din Anexa 1 | Legea 95/2006 art. 660–662 [L95]; Norme Ord. 482/2007 art. 8 (modif. Ord. 1411/2016) și Anexa 1 [N482], [O1411]; Legea 46/2003 art. 6, 18 [L46]; Cod CMR art. 25, 28 [CMR] | Medicul: actul medical și informațiile date. Pacientul sau reprezentantul: bifează și semnează (dată și oră) | **Nu** | **P1** |
| 2 | **Refuzul sau oprirea actului medical** | Obligatoriu în scris când pacientul refuză. Consecințele trebuie explicate | Legea 46/2003 art. 13 [L46]; Norme Ord. 1410/2016 art. 4 [N1410]; Ord. 1411/2016, Anexa 1, declarația II [O1411]; Cod CMR art. 25 alin. (2) [CMR] | Medicul explică. Pacientul sau reprezentantul semnează | **Nu** | **P1** |
| 3 | **Consimțământul pentru minor sau pentru majorul fără discernământ** și **declarația privind calitatea de reprezentant legal** | Obligatoriu | Legea 95/2006 art. 661 [L95]; Norme Ord. 482/2007 art. 8 alin. (3)–(6) [N482]; Legea 46/2003 art. 1 lit. f), art. 15–17 [L46]; Cod CMR art. 26–27 [CMR] | Reprezentantul legal (în NeuralMed: Aparținătorul) | **Nu** ca document. Conceptul de Aparținător există | **P1** |
| 4 | **Consimțământul pentru teleconsultație** și **informarea dinaintea sesiunii** | Obligatoriu: consimțământ expres, dovedibil; informarea are conținut fix | HG 1133/2022, Anexa 2, art. 2 lit. d), art. 3, 4, 5 alin. (2) [HG1133]; Legea 95/2006 art. 30^9 [L95]; Cod CMR art. 35 alin. (3) [CMR] | Cabinetul publică informarea; pacientul consimte | **Nu** (nici starter, nici `CONSENT_KINDS`) | **P1** |
| 5 | **Nota de informare GDPR** (art. 13) | Obligatoriu ca informare, la colectarea datelor. Nu e un consimțământ | Reg. (UE) 2016/679 art. 13, art. 9 alin. (2) lit. h) și alin. (3) [GDPR] | Cabinetul (operatorul) o redactează; pacientul ia la cunoștință | **Parțial**: `consent_gdpr_health_data` acoperă drepturile și stocarea, dar e formulat ca consimțământ și îi lipsesc elementele art. 13 (vezi 4.5) | **P1** |
| 6 | Consimțământ GDPR pentru prelucrarea datelor de sănătate | Recomandat **doar** pentru scopuri care nu țin de îngrijire (de ex. cercetare, testimoniale). Vezi 5.1 | Reg. (UE) 2016/679 art. 7 alin. (3), art. 9 alin. (2) lit. a) vs. lit. h) [GDPR] | Pacientul | Da: `consent_gdpr_health_data`. **De revizuit** | P1 (revizuire) |
| 7 | **Acordul privind comunicarea datelor medicale** către persoanele desemnate de pacient, cu **retragerea** lui | Obligatoriu în scris când pacientul desemnează persoane. Model fix (Anexa 5) | Legea 46/2003 art. 9, 10, 22 [L46]; Norme Ord. 1410/2016 art. 11 alin. (1)–(2) și Anexa 5 [N1410] | Pacientul sau reprezentantul | **Nu** | **P1** |
| 8 | **Cererea de copii după documentele medicale** | Model fix (Anexa 3); eliberare în **maximum 48 de ore** | Legea 46/2003 art. 24 alin. (1) [L46]; Norme Ord. 1410/2016 art. 9 alin. (2)–(3) și Anexa 3 [N1410] | Pacientul, reprezentantul sau împuternicitul | **Nu** | P2 |
| 9 | **Declarația de primire a copiilor** după documentele medicale | Model fix (Anexa 4), completat la eliberare | Norme Ord. 1410/2016 art. 9 alin. (4) și Anexa 4 [N1410] | Pacientul | **Nu** | P2 |
| 10 | **Acordul pentru filmare sau fotografiere** în scopuri nemedicale (de ex. fotografii înainte/după pentru prezentare) | Obligatoriu în scris, model fix (Anexa 1). Imaginile necesare diagnosticului sau tratamentului nu cer acord | Legea 46/2003 art. 20 [L46]; Norme Ord. 1410/2016 art. 7 și Anexa 1 [N1410]; Cod CMR art. 42 alin. (2) lit. h), alin. (6) lit. g)–h) [CMR] | Pacientul și medicul (ambii semnează) | **Nu** | P2 |
| 11 | Consimțământ pentru înregistrarea audio a consultației | Recomandat; nu există model legal (vezi 5.2) | Reg. (UE) 2016/679 art. 6, 9, 13 [GDPR]; Legea 46/2003 art. 21–22 (confidențialitate) [L46] | Pacientul | Da: `consent_audio_recording` | P2 (revizuire) |
| 12 | Consimțământ pentru contact și comunicări | Recomandat, după scop | Reg. (UE) 2016/679 art. 6, 7 [GDPR] | Pacientul | Da: `consent_gdpr_contact` | P3 |
| 13 | **Solicitarea de acordare a asistenței medicale** (acceptarea ca pacient) | Obligatoriu în scris, fără model, „păstrată în fișa medicală sau, după caz, într-un registru special”. Excepții: urgențe, lipsă de discernământ | Norme Ord. 482/2007 art. 10 alin. (2) lit. b) [N482] | Pacientul | **Nu**. [Neverificat] dacă programarea online sau înregistrarea în portal ține loc de solicitare scrisă | P2 |
| 14 | Fișa de consultație / nota de consultație | Consemnarea e obligatorie. Pentru cabinetul fără contract CNAS nu am găsit un model impus | Cod CMR art. 37 alin. (1) [CMR]; Norme Ord. 482/2007 art. 8 alin. (2) („documentația de evidență primară”) [N482]; HG 1133/2022, Anexa 2, art. 10 [HG1133] | Medicul | Da: „Notă consultație (generic)”, 10 note pe specialități, `cardiology_clinical_note` | — |
| 15 | Registrul de consultații | Menționat de HG 1133/2022 („registrul de consultații și/sau fișa pacientului”) pentru telemedicină. [Neverificat] dacă există un model obligatoriu pentru cabinetul privat | HG 1133/2022, Anexa 2, art. 10 [HG1133] | Medicul sau Recepția | Parțial: Programările și vizitele. [Neverificat] dacă exportul lor ține loc de registru | P3 |
| 16 | Chestionarul de pre-consultație / anamneza | Recomandat. Pacientul declară că a dat doar informații adevărate (Ord. 1411/2016, Anexa 1, declarația I) | [O1411] | Pacientul | Da: `intake_generic` | — |
| 17 | Scrisoarea medicală | Model obligatoriu doar pentru furnizorii cu contract CNAS (Anexa 43). Pentru cabinetul privat: obligația generală de a finaliza cu un înscris și de a transmite datele medicului următor | Cod CMR art. 19 alin. (2), art. 37 [CMR]; HG 1133/2022, Anexa 2, art. 8 [HG1133] | Medicul | Da: `doc_medical_letter`, D3 | — |
| 18 | Biletul de trimitere sau scrisoarea de trimitere (privat) | Fără model pentru privat (cel CNAS are regim special) | Cod CMR art. 19 alin. (2) [CMR]; Legea 46/2003 art. 4 alin. (2), introdus prin Legea 27/2026 [L46] | Medicul | Da: D4. Variantele CNAS (D1, D2) sunt amânate | — |
| 19 | Recomandarea de investigații sau tratament | Fără model pentru privat | Cod CMR art. 37 [CMR] | Medicul | Da: D5 | — |
| 20 | Adeverința medicală (generică) | Fără model general. Unele adeverințe au modele sau regimuri proprii (vezi 5.5) | Cod CMR art. 37 alin. (2) [CMR]; HG 1133/2022, Anexa 2, art. 8 [HG1133] | Medicul | Da: D8 (generică) | P3 (variante speciale) |
| 21 | Rezumatul post-consultație | Legea îl cere la externarea din spital, nu în ambulatoriu | Legea 46/2003 art. 12 [L46] | Medicul | Da: D10 | — |
| 22 | Documentele pentru a doua opinie | Drept al pacientului | Legea 46/2003 art. 11 [L46]; Cod CMR art. 21 [CMR]; Ord. 1411/2016, Anexa 1, pct. 6 [O1411] | Medicul | Da: D11 | — |
| 23 | Notificarea de încetare a relației medic-pacient | Obligatoriu când medicul încheie relația pentru atitudine ostilă: în scris, motivată, cu cel puțin 5 zile înainte, în dublu exemplar | Legea 95/2006 art. 664 [L95]; Norme Ord. 482/2007 art. 11 [N482] | Medicul | **Nu** | P3 |
| 24 | Raportul privind asistența acordată în urgență fără consimțământ | Model fix (Anexa 2) | Norme Ord. 482/2007 art. 9 și Anexa 2 [N482], [O1411] | Medicul și echipa | **Nu** | P3 |
| 25 | Acordul pentru participarea la învățământul medical | Model fix (Anexa 2) | Legea 46/2003 art. 19 [L46]; Norme Ord. 1410/2016 art. 8 alin. (2) și Anexa 2 [N1410] | Pacientul sau reprezentantul | **Nu** | P3 |
| 26 | Consimțământul pentru medicina personalizată | Obligatoriu pentru fiecare intervenție specifică | Legea 46/2003 art. 36^2 alin. (3) [L46] | Pacientul | Nu. Se acoperă cu #1 | P3 |
| 27 | Informațiile afișate la cabinet: servicii, program, tarife, standarde proprii | Obligatoriu. Nu e un formular, ci o pagină sau un afiș | OG 124/1998 art. 4 alin. (2) [OG124]; Cod CMR art. 24 alin. (1) [CMR]; Legea 46/2003 art. 38 alin. (2) [L46] | Cabinetul | [Neverificat] dacă portalul le arată pe toate | P3 |
| 28 | Rețeta simplă (necompensată) | HG 1133 o enumeră printre documentele care se pot emite. Nu am cercetat modelul | HG 1133/2022, Anexa 2, art. 8 [HG1133] | Medicul | În afara acestui raport (modulul de medicamente) | — |
| 29 | Concediul medical, rețeta compensată, biletele de trimitere și de internare CNAS | Formulare CNAS cu regim special | — | — | Amânate intenționat (D1, D2, D6, D7, D9) | În afara inventarului |

## 4. Câmpurile cerute de model pentru documentele lipsă cu prioritate P1

Fiecare listă de mai jos este **[Fapt]**, preluată din actul citat. Ce adaug eu e marcat **[Recomandare]**.

### 4.1 Acordul pacientului informat (#1), inclusiv refuzul (#2)

**Elementele minime** (Norme Ord. 482/2007 art. 8 alin. (1), forma din Ord. 1411/2016) [N482]:

- a) numele, prenumele și domiciliul sau reședința pacientului;
- b) actul medical la care urmează a fi supus;
- c) descrierea pe scurt a informațiilor primite de la medic, medic dentist, asistent medical sau moașă;
- d) acordul exprimat fără echivoc pentru efectuarea actului medical;
- e) semnătura și data exprimării acordului.

**Ce trebuie să conțină informarea** (Legea 95/2006 art. 660 alin. (3)) [L95]:

- diagnosticul;
- natura și scopul tratamentului;
- riscurile și consecințele tratamentului propus;
- alternativele viabile de tratament, cu riscurile și consecințele lor;
- prognosticul bolii fără tratament.

**Structura formularului din Anexa 1** („ACORDUL PACIENTULUI INFORMAT”) [O1411]:

1. **Datele pacientului:** numele și prenumele; domiciliul sau reședința.
2. **Reprezentantul legal al pacientului:** numele și prenumele, domiciliul sau reședința, calitatea. Se completează doar pentru minori și pentru majorii fără discernământ.
3. **Actul medical**, cu descriere.
4. **Informațiile furnizate pacientului despre actul medical**, fiecare cu Da/Nu:
   - date despre starea de sănătate;
   - diagnostic;
   - prognostic;
   - natura și scopul actului medical propus;
   - intervențiile și strategia terapeutică propuse;
   - beneficiile și consecințele actului medical, cu rânduri pentru cele subliniate;
   - riscurile potențiale ale actului medical, cu rânduri pentru cele subliniate;
   - alternativele viabile de tratament și riscurile lor, cu rânduri pentru cele subliniate;
   - riscurile neefectuării tratamentului;
   - riscurile nerespectării recomandărilor medicale.
5. **Consimțământ pentru recoltare** (Da/Nu): „Pacientul este de acord cu recoltarea, păstrarea și folosirea produselor biologice.” (vezi și Legea 46/2003 art. 18)
6. **Alte informații furnizate pacientului** (Da/Nu):
   - serviciile medicale disponibile;
   - identitatea și statutul profesional al personalului care îl va trata (din tabelul de personal);
   - regulile și practicile unității pe care trebuie să le respecte;
   - „Pacientul a fost încunoștințat că are dreptul la o a doua opinie medicală.”
7. „Pacientul dorește să fie informat în continuare despre starea sa de sănătate.” (Da/Nu)

**Declarația I (acord):** pacientul sau reprezentantul declară că a înțeles informațiile primite de la medic sau asistent, al căror nume e completat. Declară că i-a prezentat acestuia doar informații adevărate și își exprimă acordul informat. Urmează semnătura, **data și ora**.

**Declarația II (refuz):** pacientul sau reprezentantul declară că a înțeles informațiile, că i s-au explicat consecințele refuzului și că refuză actul medical. Urmează semnătura, **data și ora**.

**Tabelul personalului medical care îngrijește pacientul:** nr. crt., numele și prenumele, statutul profesional.

**Cazuri speciale** (Norme Ord. 482/2007 art. 8) [N482]:

- **alin. (2):** acordul scris se anexează la documentația de evidență primară. În NeuralMed, asta înseamnă Fișa pacientului.
- **alin. (3):** pentru minor semnează părintele sau reprezentantul legal. În lipsa lor semnează ruda cea mai apropiată: o rudă majoră care însoțește minorul, până la gradul IV inclusiv.
- **alin. (4):** pentru majorul lipsit de discernământ (stabilit prin decizia comisiei de expertiză medico-legală psihiatrică) semnează reprezentantul legal desemnat.
- **alin. (5):** dacă medicul nu poate comunica eficient cu pacientul major din cauza stării lui medicale, semnează soțul, soția sau ruda majoră cea mai apropiată, în ordinea: părinte, descendent, rude colaterale până la gradul IV.
- **alin. (6):** pacientul care nu poate semna din cauza unei infirmități consimte verbal, iar medicul face o mențiune pe formular. Pacientului care nu știe carte sau nu vede i se citește textul cu voce tare, iar medicul consemnează asta.

**[Fapt]** Minorii pot consimți singuri în două cazuri (Legea 95/2006 art. 661; Cod CMR art. 26 alin. (4)) [L95], [CMR]:

- urgență, când părinții nu pot fi contactați și minorul are discernământ;
- probleme sexuale și reproductive, la cererea expresă a minorului de peste 16 ani.

**[Recomandare]**

- Un singur șablon de platformă, „Acordul pacientului informat”, care reproduce Anexa 1 cu secțiunile marcate `legalCore`.
- Medicul completează **blocul pe procedură**: actul medical, beneficiile, riscurile și alternativele de subliniat. Blocurile sunt variante pe specialitate, scrise și semnate de medici, nu generate.
- Câmpurile pentru mențiunile de la alin. (6), ca opțiuni: „consimțământ verbal, pacientul nu poate semna”, „text citit cu voce tare”.
- Refuzul: aceeași machetă, cu declarația II. Propun și o variantă scurtă, „Refuz al recomandării”, pentru refuzul unei investigații sau trimiteri recomandate. Pentru ea nu există model, deci se bazează pe Legea 46/2003 art. 13.

### 4.2 Reprezentantul legal și minorul (#3)

**[Fapt]** Cine poate fi reprezentant legal (Legea 46/2003 art. 1 lit. f)) [L46]:

- soțul sau soția;
- copiii;
- părinții sau celelalte rude până la gradul IV;
- tutorele;
- orice persoană de cel puțin 18 ani desemnată de pacient prin declarație în formă autentică, înregistrată în Registrul național notarial.

**[Fapt]** Ce se cere pentru consimțământ:

- Reprezentantul legal al minorului „declară în scris, pe propria răspundere, că deține această calitate” (Cod CMR art. 26 alin. (1)) [CMR].
- Pacientul trebuie implicat în decizie cât îi permite capacitatea de înțelegere (Legea 46/2003 art. 16; Cod CMR art. 26 alin. (2), art. 27 alin. (2)) [L46], [CMR].
- Dacă reprezentantul refuză o intervenție pe care medicul o consideră în interesul pacientului, decizia trece la o comisie de arbitraj. În ambulatoriu comisia are 2 medici (Legea 46/2003 art. 17) [L46].

**Câmpurile minime** pentru declarația de reprezentant **[Recomandare]**, derivate din textele de mai sus:

- numele, prenumele și CNP-ul reprezentantului;
- calitatea: părinte, tutore, rudă (cu gradul), persoană desemnată prin act notarial (cu numărul actului);
- pacientul reprezentat;
- declarația pe propria răspundere;
- data și semnătura.

În NeuralMed, declarația s-ar completa o singură dată la legarea Aparținătorului de Persoana în grijă și s-ar reînnoi la cerere.

### 4.3 Teleconsultația (#4)

**[Fapt]** Informațiile listate pe platformă (HG 1133/2022, Anexa 2, art. 5 alin. (2)) [HG1133]:

- a) numele și calificarea profesioniștilor;
- b) modalitatea de contact a medicului;
- c) tarifele și metodele de plată;
- d) suportul tehnic și modul de conectare;
- e) limitele telemedicinei și posibilitatea ca medicul sau pacientul să transforme oricând serviciul într-o consultație față în față;
- f) condițiile de prelucrare a datelor personale.

**[Fapt]** Ce mai trebuie spus pacientului:

- Înainte de orice interacțiune, cabinetul transmite informațiile de mai sus și **detaliile despre desfășurarea serviciului** (art. 3).
- Pacientul e informat că medicul decide dacă serviciul la distanță e oportun sau dacă e nevoie de o consultație la cabinet (art. 2 lit. d)).
- Pacientul e informat despre mijloacele tehnice de transmitere a datelor și despre securizarea lor (Legea 95/2006 art. 30^9 alin. (1)) [L95].
- Pacientul e informat despre beneficiile și limitele îngrijirii la distanță (Cod CMR art. 35 alin. (3)) [CMR].

**[Fapt]** Consimțământul (art. 4):

- e **expres**, cu excepția urgențelor;
- cabinetul trebuie să poată dovedi că l-a obținut, „prin orice mijloc de probă”;
- pacientul poate refuza.

**[Fapt]** Telemedicina nu se folosește dacă medicul și pacientul nu vorbesc suficient de bine aceeași limbă (art. 9 alin. (1)).

**[Recomandare]**

- Un starter „Consimțământ teleconsultație”, cu:
  - o casetă pentru fiecare informare de la art. 5 alin. (2), cu textul completat automat din datele cabinetului și ale medicului;
  - casete pentru „am înțeles limitele” și „pot cere oricând o consultație la cabinet”;
  - acordul expres.
- Data și ora acordului se salvează pe server, ca probă.
- Un tip nou de consimțământ în `CONSENT_KINDS`.
- Acordul se cere înainte de plată, cum spune deja `docs/plans/telemedicina-cercetare.md`.

### 4.4 Persoanele desemnate să primească informații (#7)

**[Fapt]** Modelul din Anexa 5 la Normele Ord. 1410/2016 [N1410] are patru părți:

- **Pacientul:** numele și prenumele, CNP-ul. Declarația: își exprimă acordul ca informațiile despre starea sa de sănătate și datele sale medicale să fie comunicate persoanelor enumerate.
- **Reprezentantul legal** (minori, majori fără discernământ sau cu pierdere temporară a capacității de exercițiu): numele și prenumele, CNP-ul, calitatea, pacientul reprezentat, aceeași declarație.
- **Tabelul persoanelor indicate:** numele și prenumele; calitatea (grad de rudenie sau altă relație). Urmează data și semnătura.
- **Retragerea:** „Am retras accesul la datele cu caracter confidențial privind starea mea de sănătate domnului/doamnei …”, cu data și semnătura.

**[Fapt]** Medicul trebuie să-i spună pacientului că are dreptul să ceară să nu fie informat și să aleagă pe altcineva care să fie informat în locul lui (Norme Ord. 1410/2016 art. 11 alin. (1); Legea 46/2003 art. 7, 9) [N1410], [L46].

**[Recomandare]**

- Un starter cu lista de persoane repetabilă și o acțiune separată de retragere, păstrată în istoric.
- O casetă opțională „nu doresc să fiu informat; informați în locul meu pe …”.

### 4.5 Nota de informare GDPR (#5)

**[Fapt]** Informațiile obligatorii la colectarea datelor de la persoana vizată (Reg. (UE) 2016/679 art. 13) [GDPR]:

- **alin. (1):**
  - a) identitatea și datele de contact ale operatorului;
  - b) datele de contact ale responsabilului cu protecția datelor, dacă există;
  - c) scopurile și **temeiul juridic** al prelucrării;
  - d) interesele legitime, dacă temeiul e art. 6 alin. (1) lit. f);
  - e) destinatarii sau categoriile de destinatari;
  - f) transferurile în țări terțe și garanțiile lor.
- **alin. (2):**
  - a) perioada de stocare sau criteriile după care se stabilește;
  - b) drepturile de acces, rectificare, ștergere, restricționare, opoziție și portabilitate;
  - c) dreptul de a retrage consimțământul, unde temeiul e consimțământul;
  - d) dreptul de a depune plângere la autoritatea de supraveghere;
  - e) dacă furnizarea datelor e o obligație legală sau contractuală și ce se întâmplă dacă pacientul nu le dă;
  - f) existența deciziilor automatizate și a profilării.

**[Fapt]** Temeiul pentru datele de sănătate folosite în îngrijire:

- art. 9 alin. (2) lit. h): prelucrarea e necesară pentru diagnostic, pentru asistență medicală sau pentru tratament, „în temeiul dreptului Uniunii sau al dreptului intern sau în temeiul unui contract încheiat cu un cadru medical”;
- art. 9 alin. (3): condiția e ca datele să fie prelucrate de un profesionist supus secretului profesional sau sub responsabilitatea lui [GDPR].

**Ce lipsește din `consent_gdpr_health_data`** față de art. 13:

- identitatea operatorului și a responsabilului cu protecția datelor;
- scopurile și temeiul, pe fiecare scop;
- destinatarii: persoanele împuternicite, inclusiv NeuralMed și subprocesatorii lui;
- perioada de păstrare concretă;
- dreptul de plângere la ANSPDCP;
- obligația legală de a furniza datele;
- deciziile automatizate (relevant pentru funcțiile AI).

## 5. Recomandări

### 5.1 Consimțământul GDPR pentru datele de sănătate

**[Recomandare]** Documentul de bază ar trebui să fie nota de informare de la 4.5, cu o confirmare de luare la cunoștință, nu un consimțământ. Motivul:

- Dacă temeiul declarat e consimțământul, pacientul îl poate retrage oricând (art. 7 alin. (3)).
- Cabinetul însă trebuie să țină în continuare documentația medicală (Cod CMR art. 37; Norme Ord. 482/2007 art. 8 alin. (2)).
- Temeiul de la art. 9 alin. (2) lit. h) nu are această contradicție.

Consimțământul explicit rămâne pentru scopurile opționale: testimoniale, folosirea cazului în materiale educative, cercetare, mesaje care nu țin de îngrijire.

Ce rămâne de confirmat cu un specialist GDPR, înainte de a schimba textul `legalCore` al starterului existent:

- **[Neverificat]** Nu am citit ghidurile EDPB sau ANSPDCP pe această temă.
- **[Neverificat]** Nu știu ce texte au semnat deja cabinetele pilot.

### 5.2 Înregistrarea audio (scribe)

**[Fapt]** Legea 46/2003 art. 20 și Normele Ord. 1410/2016 art. 7 vorbesc despre **fotografiere și filmare**. Modelul din Anexa 1 este pentru scopuri „care le exclud pe cele medicale”. Nu am găsit un act care să reglementeze anume înregistrarea audio a consultației.

**[Recomandare]** Păstrăm `consent_audio_recording`. Propun trei adăugiri, de revizuit de un jurist:

- cine procesează înregistrarea (transcriere sau AI) și unde;
- cât timp se păstrează până la ștergere, dacă diferă de „după întocmirea notei”;
- faptul că nota rezultată intră în Fișă și e verificată de medic. Cod CMR art. 36: inteligența artificială nu înlocuiește raționamentul clinic.

### 5.3 Consimțământul pe procedură

**[Recomandare]** O singură machetă legală (4.1) și blocuri de conținut pe specialitate și procedură:

- actul medical;
- beneficiile;
- riscurile de subliniat;
- alternativele.

Blocurile le scriu medicii, nu le generează platforma. AI-ul poate cel mult sugera o ciornă, pe care medicul o aprobă. Asta respectă invariantul existent, „AI drafts, the human issues” (`docs/neuralmed-medical-documents.md` §1). Primele blocuri ar veni de la specialitățile pilotului (cardiologie) și de la procedurile cu risc frecvente în ambulatoriu: infiltrații, mici intervenții, biopsii, proceduri estetice.

### 5.4 Fluxuri de portal care decurg din modele

**[Recomandare]**

- **Cererea de copii (Anexa 3 și Anexa 4):** o acțiune în Portalul pacientului, cu termen vizibil de 48 de ore pentru Cabinet.
  - **[Neverificat]** Nu știu dacă descărcarea unui document din portal ține loc de „Declarația privind comunicarea documentelor medicale personale”.
- **Persoanele desemnate (Anexa 5):** legate de Aparținător și de Persoana în grijă. Atenție: Aparținătorul (reprezentant pentru minor) și persoana desemnată să fie informată sunt **două roluri diferite**. Doar primul semnează în locul pacientului.
- **Solicitarea de acordare a asistenței (Ord. 482/2007 art. 10):** un text scurt la prima programare sau la înregistrarea pacientului, salvat în Fișă.

### 5.5 Adeverințe cu model sau regim propriu

**[Neverificat]** Unele surse secundare și o adresă DSP indică un model de **adeverință medicală pentru înscrierea în colectivitate**: Anexa 1 la Metodologia aprobată prin Ord. MECTS/MS 5298/1668/2011, modificată prin Ord. 1002/5057/2015. Nu l-am citit pe legislatie.just.ro.

Adeverințele pentru permis auto, port-armă și angajare (medicina muncii) au regimuri și autorizări separate. Nu le-am cercetat.

D8 rămâne adeverința generică, deliberat fără diagnostic.

## 6. Revizuirea medicală înainte de livrare

**Niciun șablon derivat din acest raport nu se publică înainte să fie revăzut de un medic** (pentru conținutul clinic: blocurile de risc pe procedură, formulările de informare). Textele GDPR și cele marcate `legalCore` trebuie revăzute și de un jurist sau de un specialist în protecția datelor.

Acest raport:

- nu înlocuiește revizuirea;
- nu e consultanță juridică;
- nu acoperă formularele CNAS.

Starterii rămân, ca acum, ciorne pe care fiecare Cabinet le revede și le publică (FR-005). Cabinetul rămâne operatorul responsabil de propriile texte.

## 7. Neverificat și întrebări deschise

1. **[Neverificat]** Un model obligatoriu de fișă de consultație sau de registru de consultații pentru cabinetul **fără** contract CNAS. Nu l-am găsit. Absența nu e dovedită.
2. **[Neverificat]** Dacă o consultație obișnuită, fără proceduri, cere acordul scris din Anexa 1. Legea îl cere pentru metode „cu potențial de risc” (Legea 95/2006 art. 660 alin. (1)). În practică, multe cabinete îl cer pentru orice consultație.
3. **[Neverificat]** Dacă semnătura pe ecran sau un acord electronic cu dată și oră satisface „acordul scris” din Ord. 482/2007. Pentru teleconsultație, HG 1133/2022 acceptă „orice mijloc de probă”. Pentru documentele emise, Codul CMR art. 37 alin. (2) cere „semnătură olografă sau semnătură electronică extinsă”.
4. **[Neverificat]** Normele noi de telemedicină prevăzute de Legea 95/2006 art. 30^12 (introdus prin OG 2/2026) nu erau adoptate la data cercetării. Ele pot schimba informarea sau consimțământul.
5. **[Neverificat]** Modelul de adeverință pentru colectivitate (5.5).
6. **[Neverificat]** Termenele de păstrare a documentelor medicale. HG 1133/2022, Anexa 2, art. 2 lit. c) trimite la Legea Arhivelor Naționale 16/1996, dar nu am cercetat indicatorul de termene.

## Surse

Toate au fost accesate pe 2026-10-30.

- **[L46]** Legea drepturilor pacientului nr. 46/2003, forma consolidată (ultima modificare văzută: Legea 27/2026): <https://legislatie.just.ro/Public/DetaliiDocument/41483>
- **[N1410]** Normele de aplicare a Legii 46/2003, aprobate prin Ord. MS 1410/2016, forma consolidată (ultima modificare văzută: Ord. 949/2026), cu Anexele 1–5: <https://legislatie.just.ro/Public/DetaliiDocument/184665>. Ordinul: <https://legislatie.just.ro/Public/DetaliiDocument/184664>
- **[O1411]** Ord. MS 1411/2016 de modificare a Ord. MS 482/2007, cu Anexa 1 (Acordul pacientului informat) și Anexa 2 (Raport de urgență): <https://legislatie.just.ro/Public/DetaliiDocument/184936>
- **[N482]** Normele metodologice aprobate prin Ord. MS 482/2007 (Titlul XVI din Legea 95/2006), forma consolidată (ultima modificare: Ord. 1411/2016): <https://legislatie.just.ro/Public/DetaliiDocument/184728>
- **[L95]** Legea 95/2006 privind reforma în domeniul sănătății, forma consolidată (art. 30^1–30^13, art. 660–664): <https://legislatie.just.ro/Public/DetaliiDocument/71139>
- **[HG1133]** HG 1133/2022, Normele de telemedicină, Anexa 2: <https://legislatie.just.ro/Public/DetaliiDocument/259367>
- **[CMR]** Codul de deontologie medicală al CMR, Hotărârea 2/2025, în vigoare din 2026-01-01 (art. 19, 21, 24–29, 35–37, 42): <https://www.cmr.ro/wp-content/uploads/2026/01/codul-de-deontologie-medicala-al-colegiului-medicilor-din-romania-din-30102025-1.pdf>
- **[OG124]** OG 124/1998 privind organizarea și funcționarea cabinetelor medicale, republicată și consolidată: <https://legislatie.just.ro/Public/DetaliiDocument/15571>
- **[GDPR]** Regulamentul (UE) 2016/679, textul în limba română (art. 7, 9, 13): <https://eur-lex.europa.eu/legal-content/RO/TXT/HTML/?uri=CELEX:32016R0679>
- Codul existent, citit în worktree: `src/features/forms/starters/*.ts`, `src/features/documents/catalogue.ts`, `src/features/patients/consent.ts`, `docs/neuralmed-medical-documents.md`, `docs/plans/telemedicina-cercetare.md`.
