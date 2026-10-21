# Dosar pentru avocat — documentele GDPR publice NeuralMed

> Ce primește avocatul: trei texte publice (ciornă), DPIA-ul și registrul de
> subprocesatori. Ce îi cerem: aviz pe texte și răspuns la întrebările de mai
> jos. După aviz, setăm `LEGAL_DRAFT = false` în
> `src/components/features/marketing/legal-content/company.ts` și bannerul
> „Ciornă” dispare.

## Documentele de verificat

| Document | Unde se vede | Sursa textului |
|---|---|---|
| Politica de confidențialitate | neuralmed.io/confidentialitate | `legal-content/privacy.ts` |
| Termeni și condiții (cu DPA ca Anexa 1) | neuralmed.io/termeni | `legal-content/terms.ts` |
| Acordul de prelucrare a datelor (art. 28) | neuralmed.io/dpa | `legal-content/dpa.ts` |
| DPIA (art. 35) | intern | `docs/compliance/dpia.md` |
| Registrul subprocesatorilor | intern | `docs/compliance/dpa-register.md` |
| Procedura de breșă (art. 33–34) | intern | `docs/runbooks/data-breach.md` |
| Cereri ale persoanelor vizate vs Legea 95/2006 | intern | `docs/runbooks/gdpr-requests.md` |

Textele sunt în română și engleză; versiunea română prevalează (de confirmat).

## Contextul, pe scurt

- SaaS pentru cabinete medicale din România: recepție automată (WhatsApp,
  telefon), programări, formulare, scrib (înregistrare + transcriere +
  structurarea consultației propusă medicului), asistent, documente, facturare.
- Pentru datele pacienților și ale personalului: **cabinetul este operator,
  NeuralMed persoană împuternicită**. Pentru site, prospecți, newsletter,
  conturi și facturare: **NeuralMed este operator**.
- Date de sănătate (art. 9) la scară mare; date stocate în UE (Supabase);
  furnizori din SUA pentru LLM (Anthropic), voce/transcriere (ElevenLabs),
  mesagerie (Twilio) etc.
- Acceptarea Termenilor (și implicit a DPA-ului) se face printr-o bifă la
  crearea contului (Clerk), cu data acceptării salvată pe utilizator.

## Întrebări concrete

1. **Acceptarea DPA prin bifă.** E suficient ca DPA-ul să fie anexă la
   Termeni, acceptat prin bifa de la înscriere de persoana care creează
   contul cabinetului? Sau e nevoie de semnătură (inclusiv electronică) pe un
   DPA separat? Ar trebui salvată și versiunea documentului acceptat?
2. **Temeiul pentru cererile de demo** (`privacy.ts` §3). Am folosit interesul
   legitim, art. 6(1)(f), aliniat cu nota existentă de lângă formular. Ar fi
   mai potrivit art. 6(1)(b), adică demersuri precontractuale?
3. **Prospectarea B2B** a cabinetelor din surse publice: interes legitim +
   opoziție printr-un singur răspuns + informare la primul mesaj (art. 14).
   E suficient? Ce mențiuni trebuie să aibă primul e-mail? Vezi
   `docs/playbook-prospectare-conforma.md`.
4. **Termene de păstrare** propuse de noi, de confirmat: jurnale tehnice
   30 de zile; cereri de demo 12 luni de la ultimul contact; corespondență
   3 ani; facturare 10 ani.
5. **Notificarea breșelor către cabinet: 48 de ore** (`dpa.ts` §8). E un
   angajament rezonabil? Se mai așteaptă de obicei 24 sau 72 de ore?
6. **Limitarea răspunderii** la sumele plătite în ultimele 12 luni
   (`terms.ts` §9). Este valabilă față de cabinete (B2B)? Ce excepții impune
   legea română?
7. **Ștergerea la încetare:** 30 de zile pentru export, apoi ștergere în
   60 de zile (`dpa.ts` §9). Cum se împacă asta cu obligația cabinetului de
   păstrare a documentelor medicale (Legea 95/2006)? Trebuie să oferim
   explicit returnarea completă înainte de ștergere?
8. **Transferuri în SUA:** ne bazăm pe clauzele contractuale standard (SCC)
   și/sau pe Data Privacy Framework, după furnizor. E nevoie de o evaluare a
   impactului transferului (TIA) pentru Anthropic și ElevenLabs (audio și text
   cu date de sănătate)?
9. **Dispozitiv medical (MDR):** formularea „instrument de lucru, nu medic;
   nimic nu intră în fișă fără confirmarea medicului” (`terms.ts` §2) este
   suficientă ca poziționare? Vezi și `docs/decisions/cds-legal-review.md`.
10. **Banner de cookie-uri:** folosim doar cookie-uri strict necesare sau de
    preferință (lista în `cookies.ts`). Confirmați că nu e nevoie de
    consimțământ (Legea 506/2004, art. 4 alin. (5)).
11. **Responsabil cu protecția datelor (DPO):** NeuralMed prelucrează date de
    sănătate la scară mare, ca persoană împuternicită. Suntem obligați să
    numim un DPO (art. 37(1)(c))? Dacă da, îl trecem în politică.
12. **DPIA:** confirmați că nu e necesară consultarea prealabilă a ANSPDCP
    (`dpia.md` §4).

## Ce e deja pus la punct tehnic (pentru context)

- Izolare per cabinet în baza de date (row-level security), testată automat.
- Date medicale separate de cele administrative, cu roluri distincte.
- Jurnal de audit nemodificabil, scris înaintea oricărui acces la date
  medicale.
- Nicio propunere automată nu intră în fișă fără confirmarea medicului.
- Pacienții află de la primul mesaj că vorbesc cu un asistent automat.
- Niciun tracker sau cookie de analiză în browser.

## După aviz

- [ ] Corecturile avocatului aplicate în `legal-content/*.ts`
- [ ] `LEGAL_VERSION` actualizat, `LEGAL_DRAFT = false`
- [ ] Data avizului și numele avocatului notate în `dpia.md` §5
