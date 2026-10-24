# Fără WhatsApp: cu pacienții comunicăm doar prin portal și email

NeuralMed nu mai trimite și nu mai primește mesaje WhatsApp. Orice comunicare cu Pacientul stă în Portalul pacientului (PWA, cu notificări push), iar emailul doar o anunță și duce înapoi în portal. Fiecare Pacient are un Cont de pacient. Am renunțat la WhatsApp pentru că ambele variante de a-l folosi au costuri prea mari: un singur număr NeuralMed pentru toate cabinetele amestecă cabinetele într-o singură conversație, iar un număr propriu pentru fiecare cabinet cere expeditor WhatsApp Business și șabloane aprobate de Meta pentru fiecare. În plus, fereastra de 24 de ore ține mesajele în coadă.

## Considered Options

- **Un număr WhatsApp NeuralMed comun**: respins. Pacientul nu știe cu ce cabinet vorbește, iar un răspuns nu se poate lega sigur de un cabinet.
- **Un număr WhatsApp per cabinet**: respins. Cere aprobări Meta și șabloane pentru fiecare cabinet, pe care un cabinet mic nu le duce la capăt.
- **SMS ca rezervă**: respins. E tot un canal plătit, prin Twilio, și pacientul fără email e acoperit de Aparținător sau rămâne o excepție vizibilă („Fără email”).

## Consequences

- Recepția AI rămâne doar la telefon.
- Emailul intră în Câmpurile minime. Fără email, Pacientul e marcat „Fără email”, nu are cont și nu primește nimic automat.
- Emailurile nu conțin niciodată Date clinice, doar anunțul și linkul spre portal.
- Contul de pacient se leagă automat, după emailul verificat, de toți Pacienții omului, în orice Cabinet. Pacientul nu mai trebuie să-și facă singur cont pentru legare, cum spunea ADR-0001. Datele tot nu trec dintr-un Cabinet în altul: doar omul își vede toate fișele.
- Mesajele din portal sunt doar între Pacient și Recepție, pentru chestiuni administrative.
