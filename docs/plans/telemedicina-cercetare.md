# Telemedicina: cercetare (24 oct. 2026)

> **Stare (2 noiembrie 2026):** cercetare (fără cod).

Faptele pe care se sprijină `docs/plans/telemedicina.md`. Sursele sunt paginile oficiale ale furnizorilor, citite pe 24 oct. 2026. Ce n-am putut confirma e marcat **[neverificat]**.

## Video

**Volum folosit la calcul:** 1.000 de Teleconsultații × 20 min × 2 participanți = 40.000 de minute-participant pe lună. Prețurile sunt de listă, în USD.

| Furnizor | Date în UE | Criptare cap-coadă | Efort | Cost estimat/lună |
|---|---|---|---|---|
| **Whereby Embedded** | utilizatorii din SEE se conectează la un centru de date din SEE; nu stochează audio sau video ([GDPR](https://whereby.com/information/gdpr/)) | da, la camerele cu 2 persoane (direct între participanți) | cel mai mic: interfață gata făcută | ≈ 171 $ (≈ 188 $ cu opțiunea HIPAA) ([prețuri](https://whereby.com/information/embedded/pricing)) |
| Daily | server în Frankfurt, prezentat ca opțiune de latență, nu ca garanție de rezidență ([blog](https://www.daily.co/blog/how-our-new-european-call-server-region-can-benefit-call-performance/)) | doar direct între participanți | mic | ≈ 120 $, plus 500 $ pentru HIPAA |
| LiveKit Cloud | proiect în Frankfurt; fixarea media în UE cere planul Scale ([docs](https://docs.livekit.io/deploy/admin/regions/region-pinning)) | da, prin SDK | mediu: interfața o facem noi | 50 $, sau 500 $ cu media fixată în UE |
| Twilio Video | regiunile `de1`/`ie1`; retragerea anunțată a fost anulată ([changelog](https://www.twilio.com/en-us/changelog/-twilio-video-will-remain-a-standalone-product)) | nu | mediu | ≈ 160 $ |
| Vonage, 8x8 JaaS, 100ms | zona UE și criptarea costă extra; criptarea Jitsi nu merge în Safari; poziția 100ms față de UE e neclară | — | — | 700–1.300 $ |

**Recomandare:** Whereby Embedded.
- Înainte de contract, de confirmat cu ei: subprocesatorii din DPA, faptul că un apel în doi merge direct între participanți, limita de participanți.
- Alternativa strategică e LiveKit.

**iPhone, aplicația instalată (PWA):**
- camera merge din iOS 13.4;
- **permisiunea pentru cameră se cere la fiecare pornire**, un bug Apple încă deschis ([WebKit 215884](https://bugs.webkit.org/show_bug.cgi?id=215884));
- consecințe pentru noi: tot apelul pe o singură pagină, fără navigare în timpul apelului, plus un ecran de verificare a camerei înainte de intrare;
- **[neverificat]** ce se întâmplă cu camera când aplicația trece în fundal. Se testează pe telefoane reale.

**Chat:** în baza noastră (Postgres), nu la un furnizor. Mesajele sunt Date clinice și rămân lângă Fișă, cu regulile noastre de acces și jurnal. Fișierele se încarcă în Supabase Storage.

**În cod azi:** nu există nimic video sau WebRTC. `getUserMedia` e folosit doar pentru audio (scribe, asistent) și pentru camera tabletei.

## Plăți (Stripe Connect)

- **Tipul de cont:**
  - conturi conectate cu „controller properties”, pentru că Standard, Express și Custom sunt marcate învechite ([docs](https://docs.stripe.com/connect/accounts));
  - platforma plătește taxele Stripe și răspunde de pierderi;
  - cabinetele au tabloul Express.
- **Tipul de plată:** Stripe recomandă destination charge cu `on_behalf_of` = contul cabinetului și `application_fee_amount` = comisionul ([docs](https://docs.stripe.com/connect/destination-charges)). **Decizia (Q45) e însă direct charges**, din motivul juridic de mai jos (banii nu trec prin NeuralMed).
  - Cabinetul e vânzătorul: numele lui apare pe extras.
  - Disputele și rambursările se iau întâi din soldul platformei, care le recuperează de la cabinet prin anularea transferului.
- **România:** e țară de platformă suportată; KYC pentru persoană fizică și firmă; virament în IBAN (primul după 7 zile, apoi după 3 zile lucrătoare); plata minimă e 2 lei ([docs](https://docs.stripe.com/payouts)).
  - **[neverificat]** cum se încadrează un cabinet medical individual sau un PFA.
- **Telemedicina e „restricționată”, nu interzisă:** Stripe cere licențe și procese și poate refuza ([listă](https://stripe.com/legal/restricted-businesses)). MCC 8011 (medici) și 8099 (servicii medicale) nu sunt restricționate ([docs](https://docs.stripe.com/connect/setting-mcc)).
- **Ținerea banilor:**
  - o autorizare pe card ține ~4–7 zile, iar cea extinsă la 30 de zile nu se aplică serviciilor medicale ([docs](https://docs.stripe.com/payments/extended-authorization));
  - deci **încasăm la programare** și **ținem viramentul** către cabinet până după consultație: virament manual, cel mult 90 de zile în România ([docs](https://docs.stripe.com/connect/manual-payouts));
  - rambursarea cu `reverse_transfer` ia banii înapoi de la cabinet; `refund_application_fee` întoarce și comisionul.
- **Factura:**
  - Stripe nu emite e-Factura ([docs](https://docs.stripe.com/invoicing/e-invoicing));
  - factura către pacient o emite cabinetul, sau noi în numele lui, printr-un furnizor e-Factura;
  - comisionul platformei către cabinet are TVA românesc (Stripe Tax suportă România; taxarea inversă nu se aplică între două firme din România).
- **Costuri** ([prețuri](https://stripe.com/en-ro/pricing), [Connect](https://stripe.com/en-ro/connect/pricing)):
  - card din SEE: 1,5% + 1 leu;
  - card premium: 2,8% + 1 leu;
  - dispută: 100 de lei;
  - 10 lei pe lună pentru fiecare cont activ;
  - virament: 0,25% + 1,50 lei.
- **Codul Stripe existent** (`neuralmed-stripe-onboarding`, nelivrat):
  - abonamente în EUR, `stripe@22.3.2`, fără Connect;
  - **riscul:** webhook-ul tratează orice `checkout.session.completed` ca activare de abonament. Plățile pentru teleconsultații au nevoie de propriul webhook (endpoint Connect separat), iar webhook-ul de abonamente trebuie să filtreze pe `mode === "subscription"`.

## Juridic
Textele primare citite: Legea 95/2006 (consolidată în aprilie 2026), HG 1133/2022, Codul de deontologie CMR (aprilie 2026), Legea 46/2003, OUG 28/1999. **Nu e consultanță juridică:** întrebările deschise de la final merg la un avocat.

### Legea telemedicinei
- **Cadrul legal:**
  - Legea 95/2006, art. 30¹–30¹² (introduse prin OUG 196/2020) ([text](https://www.cmr.ro/wp-content/uploads/2026/04/Legea-95-2006-actualizare-aprilie-2026.pdf));
  - normele sunt în **HG 1133/2022** ([text](https://legislatie.just.ro/Public/DetaliiDocument/259367));
  - **OG 2/2026** a introdus art. 30¹²: normele vor stabili, pe specialități, ce servicii se pot face la distanță și **când consultația față în față e obligatorie**. Normele noi nu sunt încă adoptate.
- **Teleconsultația** poate folosi „orice mijloace de comunicare”, deci și video, și chat (art. 30²).
- **Cine o poate oferi:**
  - doar unitățile medicale autorizate (cabinete, centre), fără contract CNAS obligatoriu (art. 30¹, 30¹⁰);
  - nu cere autorizație separată;
  - acreditarea ANMCS e neclară pentru cabinetele private.
- **Specialitățile:** sunt permise doar cele **51 din HG 1133**, Anexa 1 art. 2 (recitit pe 2 nov. 2026; prima lectură număra 49). Lista e în `db/migrations/0143_telemedicine.sql`.
- **Pacient nou** (văzut prima dată la distanță): azi nu e interzis. Se poate schimba prin normele de la art. 30¹².
- **Înainte de sesiune**, pacientul trebuie să primească (HG 1133, Anexa 2, art. 3 și art. 5):
  - numele și calificarea medicului;
  - contactul;
  - **tarifele și modalitatea de plată**;
  - suportul tehnic;
  - limitele telemedicinei și dreptul la consultație față în față;
  - prelucrarea datelor;
  - desfășurarea sesiunii.
- **Consimțământul** e expres și trebuie să poată fi dovedit (art. 4). Pacientul poate refuza.
- **Programarea și Fișa:**
  - programarea se face ca la o consultație obișnuită;
  - **medicul are Fișa deschisă în timpul sesiunii** (art. 9(3));
  - medicul decide dacă se poate la distanță și oferă alternative.
- **În Fișă se notează** (art. 10):
  - raportul;
  - canalul folosit;
  - data și intervalul;
  - documentele emise;
  - cine a participat;
  - incidentele tehnice.
- **Înregistrarea** nu e interzisă, dar filmarea pacientului cere consimțământ (Legea 46/2003, art. 20). O lăsăm oprită.
- **Documente după teleconsultație** (rețetă, trimitere, scrisoare medicală, concediu medical): sunt permise, fiecare după regulile lui. **[neverificat]** Concediul medical și rețeta compensată probabil cer contract CNAS.

### Colegiul Medicilor (Codul de deontologie, 2026)
- **Art. 35:**
  - medicul informează despre limitele telemedicinei;
  - cere consimțământul;
  - documentează ca la o consultație față în față;
  - trimite pacientul mai departe când e nevoie.
- **Prețul:**
  - tarifele se afișează (art. 24);
  - **fiecare medic își stabilește singur tariful**; platforma nu fixează și nu influențează prețuri (art. 41(2)(c)).
- **Riscul principal:** art. 41(2)(f) interzice „oferirea de avantaje materiale unei persoane fizice sau juridice pentru atragerea pacienţilor”. **Un comision procentual pe consultațiile aduse prin marketplace poate fi citit ca plată pentru atragerea pacienților.**
- **Publicitatea** (art. 42, 48):
  - doar informativă;
  - fără comparații sau superlative;
  - fără reduceri asociate cu medicul.
  - **Clasamentele, „top medici” și stelele sunt riscante.** O listă neutră, cu prețuri, e susținută chiar de HG 1133.
- **Reguli UE pentru marketplace:**
  - DSA art. 27 și 30: transparența recomandărilor, identificarea comerciantului;
  - P2B art. 5: criteriile de ordonare afișate.

### Plăți și fisc
- **Vânzătorul** serviciului medical e unitatea autorizată, adică Cabinetul.
- **Licența de plată:** excepția de agent comercial (PSD2) se potrivește prost unei platforme cu două părți. Varianta sigură: banii nu trec niciodată prin conturile NeuralMed. **Direct charges:** contul Stripe al Cabinetului încasează, iar NeuralMed ia un `application_fee`.
- **TVA:** serviciile medicale sunt scutite (Codul fiscal, art. 292). Comisionul platformei e taxabil (**[neverificat]** 21%).
- **Casa de marcat (OUG 28/1999):** liberalii neconstituiți ca firmă (CMI) sunt scutiți; un **SRL medical probabil nu**. De întrebat un contabil pentru plata online cu card.
- **e-Factura B2C:** obligatorie din 2025 pentru facturile către persoane fizice.

### GDPR
- **Rolurile:**
  - Cabinetul e operator pentru datele clinice (video, chat, Fișă), iar NeuralMed e **persoană împuternicită**, cu contract art. 28;
  - pentru marketplace (Cont de pacient, căutare, plăți), NeuralMed e probabil **operator** separat sau asociat.
- **DPIA obligatorie** (art. 35, Decizia ANSPDCP 174/2018).
- **EHDS** (Regulamentul 2025/327) se aplică în etape, din 2027.
- **Asigurarea de malpraxis** e obligatorie; acoperirea actelor la distanță trebuie verificată cu asigurătorul.

### Constrângeri pentru produs
1. Doar Cabinete autorizate, doar cele 51 de specialități din HG 1133.
2. Cabinetul e vânzătorul; banii trec prin Stripe (direct charges), nu prin NeuralMed.
3. Informațiile obligatorii se arată înainte de plată.
4. Consimțământ expres, cu dată și oră. Înregistrarea e oprită.
5. Medicul are Fișa deschisă în apel. După apel, Fișa primește automat canalul, data, participanții, documentele și incidentele.
6. Există calea „transformă în consultație la cabinet”.
7. Medicul își stabilește prețul.
8. Fără clasamente, superlative sau stele.
9. DPIA, DPA cu fiecare Cabinet și notă de informare pentru marketplace, înainte de lansare.
10. Comutatoare per specialitate pentru regulile viitoare de la art. 30¹².

### Întrebări pentru un avocat român
1. Comisionul procentual încalcă art. 41(2)(f) din Codul CMR? Ce variantă e sigură: abonament, taxă fixă sau taxă plătită de pacient? Merită un aviz CMR?
2. Stadiul normelor de la art. 30¹²: pacienții noi vor fi restricționați în unele specialități?
3. Acreditarea ANMCS e obligatorie pentru cabinetele private fără contract CNAS?
4. Ce primește pacientul la o plată online cu card la un SRL medical: bon fiscal, factură sau nimic? Ce obligații e-Factura are în 2026?
5. TVA pe comision pentru cabinetele neplătitoare de TVA.
6. Poate un cabinet fără contract CNAS să emită rețete, concedii medicale și scrisori după o teleconsultație?
7. Recenziile medicilor sunt permise (Codul CMR, Decizia CNCMR 20/2025)?
8. Operator separat sau asociat pentru marketplace; standardul de verificare a identității pacientului.
9. Contează excepția PSD2 cu Stripe Connect, ținând cont de PSD3?
