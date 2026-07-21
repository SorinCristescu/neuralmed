# Playbook de prospectare conformă — NeuralMed

> Proces de identificare și colectare a cabinetelor/clinicilor țintă din surse publice, construit conform GDPR de la început. Regula care guvernează tot documentul: **un produs care vinde conformitate GDPR nu-și poate permite să prospecteze neconform** — procesul de mai jos e parte din promisiunea de brand, nu o formalitate.

---

## 1. Principiul de bază — două categorii de date, două regimuri

| Categorie                          | Exemple                                                                                        | Regim                                                                                                                          |
| ---------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Date de business ale entității** | Denumire cabinet/firmă, CUI, adresă punct de lucru, telefon recepție, specialitate contractată | Liber de folosit din registre publice oficiale                                                                                 |
| **Date cu caracter personal**      | Email personal (`dr.x@gmail.com`), nume medic asociat cu note, telefon personal                | Sub GDPR — permise pentru prospectare B2B pe temeiul interesului legitim, dar cu obligații (transparență, opt-out, minimizare) |

**Regula practică:** construiește baza de prospectare în jurul **entității** (cabinetul ca firmă), nu al persoanei. Numele medicului e context, nu ținta colectării. Astfel majoritatea datelor tale sunt „de business", iar sarcina GDPR rămâne ușoară.

---

## 2. Sursele, mapate pe câmpuri

Fiecare sursă acoperă anumite câmpuri. Combinația lor dă lista completă.

| Sursă                                                                        | Ce oferă                                                      | Câmpuri acoperite                                                  | Legalitate                                     |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------- |
| **INS Tempo Online** (tempo.insse.ro, tabel SAN101B)                         | Numărători oficiale per județ, categorie, proprietate privată | _doar numere_ (verificare completitudine)                          | Date statistice publice                        |
| **CJAS / CASMB** (listele de furnizori în contract)                          | Lista nominală a cabinetelor în contract CNAS                 | Denumire, adresă, specialitate, uneori telefon, cod contract       | Registru public oficial                        |
| **Registrul firmelor** (termene.ro, risco.ro, listafirme.ro; CAEN 8621/8622) | Entitățile juridice (CMI/SRL/SCM)                             | Denumire, CUI, adresă sediu, telefon, an înființare, cifră afaceri | Registru public (ONRC)                         |
| **Colegiul Medicilor** (cmr.ro + colegii teritoriale)                        | Medici cu drept de practică, pe specialități                  | Validare specialitate, plafon teoretic per județ                   | Registru public profesional                    |
| **Directoare medicale** (romedic.ro, directoare locale)                      | Profil public afișat de cabinet                               | Telefon public, specialitate, uneori email de contact              | Public, dar verifică ToS la colectare automată |

**Ordinea de construcție:**

1. **CJAS** = scheletul (nume + adresă + specialitate, complet și legal pentru cabinetele în contract)
2. **Registrul firmelor** (CAEN 8621/8622, filtrat pe localitate) = adaugă cabinetele pur-private + datele fiscale
3. **Directoare** = completează telefoanele publice lipsă
4. **INS Tempo** = verificare de completitudine („am 340, INS zice 380 → mai caut 40")

---

## 3. Structura bazei de date țintă

Câmpurile de colectat, cu marcarea explicită a regimului fiecăruia:

```
cabinet_target {
  # --- Date de business (liber) ---
  id
  denumire                 # denumirea cabinetului/firmei
  forma_juridica           # CMI / SRL / SCM
  cui                      # din Registrul firmelor
  specialitate             # din CJAS — poate fi multiplă
  adresa_punct_lucru       # din CJAS / Registru
  oras
  judet
  telefon_receptie         # telefon de business, public
  in_contract_cnas         # da/nu — semnal de segment
  an_infiintare            # din Registru — proxy pentru "sistem vechi de migrat"
  sursa                    # de unde a venit fiecare câmp (trasabilitate)
  data_colectarii

  # --- Date personale (regim GDPR) ---
  medic_titular            # nume — context, minimizat
  email_contact            # DOAR dacă public și relevant; opt-out obligatoriu
  telefon_personal         # de evitat; folosește telefonul de recepție

  # --- Operațional prospectare ---
  status                   # necontactat / contactat / interesat / pilot / respins
  opt_out                  # dacă a cerut să nu fie contactat — respectat permanent
  note_interactiune
}
```

**Principiul minimizării aplicat:** `an_infiintare` e surprinzător de valoros — un cabinet înființat acum 10+ ani are probabil un sistem vechi de migrat (ținta perfectă pentru argumentul de migrare), unul nou nu. Colectezi date care **servesc un scop**, nu tot ce e disponibil.

---

## 4. Procesul pe faze — proporțional cu stadiul

### Faza 1 — Pilot (primele ~15–30 cabinete, București)

**Manual și țintit. Fără bază de date sistematică, fără scraping.**

- CJAS București (CASMB) → alegi cabinetele pe specialitățile prioritare (cardiologie, diabet, medicină internă — cele cu durere reală de recall)
- O căutare de firmă per cabinet (CUI, an înființare, telefon)
- Un telefon sau o vizită

La 15–30 de cabinete **nu ai nevoie** de infrastructură de date. Efortul de conformitate e minim pentru că volumul e minim. Nu construi un CRM de mii de contacte ca să validezi produsul cu 15.

### Faza 2 — Extindere (An 2, cu echipă de vânzări)

**Bază de date sistematică — dar cu procesul GDPR pus la punct ÎNAINTE de prima colectare în masă.**

Înainte de a colecta primul rând la scară, ai nevoie de:

- ✅ Notă de informare publicată (§6)
- ✅ Temei documentat (interes legitim, cu testul de echilibru făcut — §5)
- ✅ Proces de opt-out funcțional (§5)
- ✅ Registru de evidență a prelucrării (obligatoriu ca operator)
- ✅ Măsuri de securitate pe baza de date (e o bază cu date personale)

---

## 5. Obligațiile tale ca operator de date

Din momentul în care compilezi o bază sistematică cu date personale (nume + contact + note), ești **operator de date** și ai obligații:

### 5.1 Temeiul legal — interesul legitim (Art. 6(1)(f) GDPR)

Prospectarea B2B se sprijină pe interesul legitim, dar cere un **test de echilibru** documentat: interesul tău comercial vs. drepturile persoanei. Pentru contact profesional către un cabinet, cu mesaj relevant și opt-out ușor, echilibrul înclină legitim în favoarea ta. **Documentează acest raționament** — e prima întrebare a unui control ANSPDCP.

### 5.2 Transparența

Persoana contactată trebuie să poată afla, ușor: cine ești, ce date ai despre ea, de unde le ai, și cum se dezabonează. Un link către nota de informare în fiecare comunicare.

### 5.3 Opt-out / dreptul de opoziție

- Fiecare mesaj de prospectare conține o cale simplă de dezabonare.
- Un opt-out se respectă **permanent** — câmpul `opt_out` din bază, verificat înainte de orice contact ulterior.
- Cererile de acces/ștergere se onorează în 30 de zile.

### 5.4 Minimizarea

Nu colecta ce nu folosești. Fără email personal dacă telefonul de recepție e suficient. Fără note despre persoana medicului dincolo de ce e relevant comercial.

### 5.5 Securitatea

Baza de prospectare conține date personale → acces restricționat, nu pe laptopuri necriptate, nu în Google Sheets partajat public. Aceleași principii pe care le vinzi cabinetelor.

---

## 6. Nota de informare — conținut minim

O pagină publică (ex. `neuralmed.ro/prelucrare-date-prospectare`), la care trimiți din fiecare comunicare. Trebuie să conțină:

- **Cine ești** — operatorul (denumire firmă, CUI, contact DPO dacă e cazul)
- **Ce date prelucrezi** — categorii: date de contact profesionale ale cabinetelor
- **De unde le ai** — surse publice (CJAS, Registrul Comerțului, directoare publice)
- **De ce** — prospectare comercială B2B pentru un serviciu relevant activității destinatarului
- **Temeiul** — interesul legitim
- **Cât le păstrezi** — perioadă definită (ex. până la opt-out sau max. X ani de la ultimul contact)
- **Drepturile persoanei** — acces, rectificare, ștergere, opoziție; cum le exercită
- **Dreptul de plângere** la ANSPDCP

---

## 7. Ce să NU faci — liniile roșii

| Practică                                                       | De ce e problemă                                     |
| -------------------------------------------------------------- | ---------------------------------------------------- |
| Scraping automat agresiv al directoarelor                      | Poate încălca ToS-ul site-urilor; zona gri legal     |
| Colectarea email-urilor personale „pentru orice eventualitate" | Încalcă minimizarea; crește riscul fără scop         |
| Contactarea cuiva după ce a cerut opt-out                      | Încălcare directă; distruge credibilitatea           |
| Baza de prospectare în fișier partajat necriptat               | Încălcare de securitate — exact ce previi la clienți |
| Cumpărarea de baze de date de contacte medicale                | Proveniență neconformă = răspunderea trece la tine   |
| Prospectare fără notă de informare accesibilă                  | Lipsă de transparență, prima sancțiune la control    |

---

## 8. De ce contează dublu pentru NeuralMed

Un startup obișnuit poate trata prospectarea GDPR relaxat și scăpa. **NeuralMed nu.** Argumentul central de vânzare e „construit pe regulile europene de protecție a datelor de la zero". Dacă un medic-prospect descoperă că ai ajuns la el printr-o bază compilată neconform, ai pierdut exact vânzarea — și potențial reputația în comunitatea medicală, care e mică și vorbește. Prospectarea conformă nu e cost de conformitate, e **demonstrație live a produsului**: felul în care tratezi datele lor înainte să fie clienți e prima dovadă că vei trata corect datele pacienților lor după.
