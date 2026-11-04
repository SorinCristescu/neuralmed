# Demo: teleconsultația, Medic | Pacient pe același ecran, plus QR spre telefon (#294)

> **Stare (4 noiembrie 2026):** în PR; plan aprobat pe 4 noiembrie (portalul demo e mereu Vlad; tichet de 5 minute pentru telefon). Tichet #294, desprins din 5.8 (#257). Design: `docs/plans/telemedicina-design/index.html` § 8 (Q-F1).

## Ce construim

- **Configurator demo › Teleconsultația, din ambele părți**: o pagină împărțită în două.
  - În stânga, **Dr. Ana Pop**: Fișa lui Vlad, cu panoul apelului.
  - În dreapta, **Vlad Munteanu** în portal: verificarea camerei, sala de așteptare, apelul.
  - Vizitatorul îl primește pe Vlad în stânga și îl vede trecând din sala de așteptare în apel în dreapta. Mesajele trimise dintr-o parte apar în cealaltă.
- **„Deschide pe telefon” (QR)**: partea lui Vlad pornește pe telefonul vizitatorului, iar pe ecran rămâne doar medicul.
- Apelul rămâne simulat: fiecare parte își vede propria cameră și filmarea în buclă a celeilalte părți.

## Cum funcționează

### 1. Pe demo, portalul este întotdeauna Vlad

Azi, persoana „Pacient” e un cookie comun tuturor ferestrelor. Medicul și pacientul nu pot sta deci în același browser.

- **Propunerea:** pe demo, `/portal` arată întotdeauna portalul lui Vlad, indiferent de cookie.
  - Doar paginile și acțiunile portalului citesc contextul de pacient, iar paginile cabinetului nu-l ating niciodată. Așa, cele două părți pot rula în paralel în același browser.
  - „Deschide portalul” devine un simplu link spre `/portal`.
  - Bara din portal păstrează „Înapoi la cabinet” (link spre Configurator).
  - Cookie-ul `patient` dispare.
- **Ce se pierde:** comportamentul de azi, în care o persoană din cabinet care deschide `/portal` ajunge în Configurator.

### 2. Pagina împărțită

- Ruta: `/demo-cabinet/teleconsultatie`, doar pe demo.
- Două cadre (`iframe`) din același site:
  - stânga: `/patients/<Vlad>?teleconsult=<id>`;
  - dreapta: `/portal/teleconsultatie/<id>`.
  - Ambele cu `allow="camera; microphone; autoplay"`.
- **În cadru** (fără parametru: aplicația își dă seama singură că rulează într-un cadru al aceluiași site, doar pe demo): dispar meniul lateral al cabinetului, butonul asistentului și bara demo a portalului. La lățimea cadrului, panoul apelului plutește peste Fișă, ca pe tabletă.
- **La deschidere:**
  - persoana cabinetului trece pe Dr. Ana Pop, medicul teleconsultației;
  - teleconsultația lui Vlad trece în fereastra deschisă, cu regula de pe Azi, care rulează acum și aici;
  - dacă apelul de azi a fost închis sau e în afara programului video, apare „Pregătește o teleconsultație acum”: o mută la ora curentă, **la orice oră** (pagina e locul de probă al vizitatorului; Azi păstrează programul video).
- **Pe ecran îngust** (telefon), pagina arată doar QR-ul și linkul spre partea medicului.

### 3. „Deschide pe telefon”

- **QR-ul** duce la intrarea în demo care există deja, `/demo/intra`.
  - Intrarea folosește un tichet de autentificare Clerk de 5 minute, pentru **același utilizator** ca vizitatorul. E mecanismul folosit deja pentru linkurile de demo ale prospecților.
  - Am adăuga un parametru nou, „unde merge după intrare”, limitat la `/portal/teleconsultatie/<id>`.
- **Pe telefon**, vizitatorul ajunge direct în verificarea camerei lui Vlad.
- **Pe calculator**, cadrul pacientului se închide și rămâne doar medicul.
- **Securitate:**
  - QR-ul îl vede doar vizitatorul logat și îi dă acces doar la propriul cont;
  - tichetul expiră în 5 minute și se folosește o singură dată;
  - funcționează doar pe demo.

### 4. Regula care ține teleconsultația deschisă rulează și din portal

Azi rulează doar când medicul deschide Azi. Pe demo, o rulăm și când se deschide portalul. Altfel, Vlad nu-și găsește teleconsultația dacă vizitatorul începe cu partea de pacient.

## Teste

- **Unit:**
  - parametrul „unde merge după intrare” acceptă doar `/portal/teleconsultatie/<uuid>`;
  - pe demo, portalul e Vlad fără cookie;
  - modul compact apare doar pe demo.
- **Izolare:** regula de deschidere pornită din portal.
- **Browser, pe demo.neuralmed.io:**
  - pagina împărțită: Vlad intră în sala de așteptare, iar medicul vede „Vă așteaptă” și îl primește;
  - Vlad ajunge în apel;
  - un mesaj trece dintr-o parte în cealaltă;
  - QR-ul deschis într-un al doilea browser, care ține locul telefonului, duce în sala de așteptare.

## Documentație

- Configurator demo: secțiunea nouă.
- Telemedicina › Apelul: `InDemo` cu drumul spre pagina împărțită.
- O captură a paginii împărțite.

## Nu intră aici

- Apelul real Whereby pe demo.
- Mai mulți pacienți pentru pagina împărțită.
