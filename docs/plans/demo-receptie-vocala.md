# Recepție vocală în cabinetul demo (+40 373 804 011)

Status: **implementat în demo** (2026-10-21), ramura `feat/voice-relay-fly`. Pasul 0
(serviciul de voce pentru producție) **nu** e făcut încă.

## Stare implementare

| Pas | Stare |
|---|---|
| Serviciul de voce demo pe Fly | ✅ `neuralmed-voice-relay-demo`, adresa `wss://neuralmed-voice-relay-demo.fly.dev/stream`. Domeniul `relay-demo.neuralmed.io` nu e pus |
| Variabile Vercel `neuralmed-demo` | ✅ `TWILIO_AUTH_TOKEN`, `VOICE_STREAM_URL`, `VOICE_STREAM_SECRET`, `VOICE_RELAY_SECRET`, `ELEVENLABS_VOICE_ID`, `DEMO_RECEPTION_NUMBER` |
| Rutele vocale deschise în demo | ✅ `src/lib/demo/blockedRoutes.ts` |
| Rutare după telefonul apelantului | ✅ `src/features/demo/server/callerRouting.ts`, migrarea 0097 (aplicată în demo) |
| Cardul „Testați recepția telefonică” | ✅ `src/components/features/demo/DemoCallCard.tsx` |
| Limita zilnică, linia fără WhatsApp, `twilio-sync` | ✅ |
| Twilio: +40 373 804 011 → `demo.neuralmed.io` | ✅ `FriendlyName` „NeuralMed demo reception” |
| Pasul 0: serviciul de voce pentru producție | ⏳ |


## De ce

Vrem ca un prospect (sau Sorin, la o prezentare) să poată suna pe **+40 373 804 011** și să
vorbească cu asistentul vocal al unui cabinet demo. Programarea trebuie să apară live în
calendarul demo. Numărul e deja cumpărat în contul Twilio de producție. Cabinetul „House”
din producție își păstrează numărul `+40 373 819 444`.

## Ce am găsit

1. **Demo-ul e izolat intenționat** (`src/lib/demo/mode.ts`, `docs/plans/cabinet-demo.md`):
   - are bază de date proprie;
   - nu are chei Twilio, Resend sau Stripe;
   - un filtru pe `fetch` blochează `*.twilio.com`.
   Un apel primit nu are nevoie de cereri *spre* Twilio, doar de `TWILIO_AUTH_TOKEN`,
   cu care se verifică semnătura. Deci filtrul poate rămâne activ.
2. **Serviciul de voce (`services/voice-relay`) nu rulează nicăieri în producție.**
   - Pe Fly există doar `neuralmed-agent-hub` și `neuralmed-redaction`.
   - Pe Vercel/producție lipsește `VOICE_STREAM_URL`, deci webhook-ul răspunde cu mesajul
     „nu este disponibil” (`src/app/api/webhooks/twilio/voice/route.ts`).
   - Testele vocale au rulat local, prin tunelul `relay-dev.neuralmed.ro`
     (`config/cloudflared.example.yml`).
3. **Serviciul de voce trimite replicile la o singură aplicație** (`VOICE_TURN_URL`, în
   `src/features/voice/turn.ts:22`). Demo-ul are nevoie de o instanță proprie.
4. **Demo-ul are mai multe cabinete:** câte unul per organizație, per membru staff și per
   prospect (`src/lib/demo/cabinet.ts`). Un număr de telefon se leagă de UN SINGUR cabinet,
   pentru că `cabinet_telephony.twilio_number` e UNIQUE.
5. Cabinetele demo sunt deja `premium` (`cabinet.ts:119`), deci trec de verificarea de plan.
6. **Plafonul zilnic al demo-ului** (`src/lib/demo/caps.ts`) se aplică doar la scribe
   (`src/features/scribe/server/capture.ts`), nu și la apelurile vocale.

## Decizie: fiecare prospect sună în cabinetul LUI, recunoscut după numărul de telefon (varianta 2)

Un singur număr Twilio (+40 373 804 011) deservește toate cabinetele demo. Webhook-ul de voce al
demo-ului nu mai caută cabinetul după `To` (numărul sunat, mereu același), ci după `From` (numărul
de pe care sună prospectul).

**De unde știm telefonul prospectului.**
- Cererea de demo are telefonul **obligatoriu**, validat ca număr RO
  (`src/features/platform/server/demoActions.ts:42`), salvat în `tier1.demo_requests.phone` din
  baza de PRODUCȚIE. Demo-ul nu poate citi baza de producție (izolare), deci telefonul trebuie dus pe
  partea de demo. Îl ducem prin metadata Clerk, pe care demo-ul o citește deja
  (`demoAccessFor` în `src/lib/demo/cabinet.ts`): `demoAccess.phone` (E.164), scris de aplicația
  reală la emiterea accesului (`src/features/demo/server/access.ts`).
- La crearea cabinetului demo, telefonul se salvează în baza demo, pe cabinet (coloană nouă
  `practices.demo_caller_phone`, E.164, index parțial pe cabinetele neexpirate).
- **Pe ecranul demo** (Organizație › Recepție) apare cardul „Testați recepția telefonică: sunați la
  0373 804 011 de pe numărul {telefon}”, cu telefonul editabil, pentru cazul în care prospectul vrea
  să sune de pe alt telefon. Tot de aici își setează telefonul membrii staff, pentru cabinetele lor
  personale, care nu vin dintr-o cerere.

**Cum se alege cabinetul la un apel.** Doar în demo, și doar pentru `To` = `DEMO_RECEPTION_NUMBER`:
1. Normalizăm `From` la E.164 (`receptionPhoneE164`).
2. Căutăm cabinetul demo cu `demo_caller_phone = From` al cărui acces nu a expirat. Dacă sunt mai
   multe, îl alegem pe cel mai recent folosit.
3. **Găsit:** pornim asistentul pe acel cabinet, cu `practiceId` trimis în `<Parameter>` către relay,
   ca acum.
4. **Negăsit:** `<Say>` „Bună ziua. Acest număr este pentru demonstrația NeuralMed. Ca să testați
   recepția, adăugați numărul dumneavoastră de telefon în cabinetul demo, la Recepție, apoi sunați
   din nou.” urmat de `<Hangup>`. Nu ducem apelul într-un cabinet străin.
5. Numărul ascuns (`From` gol sau `anonymous`) e tratat ca negăsit.

**Date personale:** telefonul prospectului stă doar în baza demo. Se șterge odată cu cabinetul,
la expirare (`src/inngest/demo-access-expiry.ts` curăță deja cabinetul). În `reception_session`
rămâne doar hash-ul, ca acum.

**Ce rămâne la fel:** `cabinet_telephony` nu mai e folosit pentru rutare în demo. Rândul
cabinetului poate lipsi, iar setările lipsă (salut, voce) iau valorile implicite ale cabinetului
demo.

## Pași

### 0. Serviciul de voce pentru producție (neuralmed.io), făcut primul
- Aplicația Fly `neuralmed-voice-relay` (`fra`, o mașină pornită permanent), construită din
  `services/voice-relay/Dockerfile`.
- Domeniu propriu `relay.neuralmed.io`:
  - `fly certs add relay.neuralmed.io`;
  - înregistrarea DNS cerută de Fly, adăugată cu `vercel dns add neuralmed.io relay …`.
- Secrete Fly:
  - `VOICE_STREAM_SECRET` și `VOICE_RELAY_SECRET` cu aceleași valori ca în Vercel producție
    (acolo există deja);
  - `VOICE_TURN_URL=https://neuralmed.io`;
  - `ELEVENLABS_API_KEY`.
- Vercel producție: adăugăm `VOICE_STREAM_URL=wss://relay.neuralmed.io/stream`, singura
  variabilă care lipsește acum, apoi facem redeploy.
- Numerele Twilio rămân cu webhook pe adresa `*.vercel.app` (regula din memoria proiectului).
  Semnătura se verifică pe URL-ul pe care l-a apelat Twilio, deci funcționează oricare domeniu,
  cu condiția să nu treacă printr-un redirect.
- Test: apel pe +40 373 819 444 (House) → salutul vine în mai puțin de ~2 s și apare un rând nou
  în `reception_session`.

### 1. Serviciul de voce pentru demo (aceeași imagine)
- Aplicația Fly `neuralmed-voice-relay-demo` cu domeniul `relay-demo.neuralmed.io`.
  Cheile sunt separate de producție.
- Secrete Fly:
  - `VOICE_STREAM_SECRET` și `VOICE_RELAY_SECRET`, noi, generate pentru demo;
  - `VOICE_TURN_URL=https://demo.neuralmed.io`;
  - `ELEVENLABS_API_KEY`.
- Verificare: `/healthz` răspunde 200.

### 2. Variabile pe proiectul Vercel demo
- `TWILIO_AUTH_TOKEN`: același cont de producție, folosit doar pentru verificarea semnăturii.
- `VOICE_STREAM_URL=wss://relay-demo.neuralmed.io/stream`, plus cele două secrete
  de la pasul 1.
- `ELEVENLABS_ZRM_CONFIRMED=1` și `ELEVENLABS_VOICE_ID`.
- **Nu** adăugăm `TWILIO_ACCOUNT_SID`. Filtrul pe `fetch` rămâne.
- Redeploy demo.

### 3. Cod (worktree propriu, PR mic)
- **Rutare după `From`:** vezi decizia de mai sus. Fișiere: `src/app/api/webhooks/twilio/voice/route.ts`
  (ramura demo), `src/features/reception/server/telephony.ts`, migrare pentru `demo_caller_phone`,
  cardul din `ReceptionPanel.tsx` (doar în demo), `src/features/demo/server/access.ts` (telefonul în
  metadata Clerk).
- **Plafon de cost:** în `voice/route.ts`, în modul demo, refuzăm apelul cu mesajul
  „nu este disponibil” peste `DEMO_VOICE_DAILY_CALLS` (implicit 20/zi), numărate pe
  `reception_session`. Se adaugă la limita existentă de 5 apeluri pe oră de pe același număr.
- **Mesajul de final:** în demo, fără „Veți primi și o confirmare pe WhatsApp”
  (`src/features/reception/server/agent.ts`, linia de succes).
- **`scripts/twilio-sync.ts`:** sare peste numerele al căror `FriendlyName` începe cu
  `NeuralMed demo`, ca să nu le mute pe producție.
- **Teste:**
  - apel de pe telefonul prospectului → cabinetul lui; de pe un număr necunoscut, ascuns sau al unui
    prospect expirat → mesajul de demonstrație și închiderea apelului;
  - telefonul din metadata Clerk ajunge pe cabinetul demo la creare;
  - plafonul refuză al 21-lea apel;
  - linia de succes din demo nu conține „WhatsApp”;
  - `twilio-sync` sare peste numărul demo.

### 4. Twilio (o singură scriere, cu aprobarea ta)
- `POST IncomingPhoneNumbers/{SID}.json` cu
  `VoiceUrl=https://demo.neuralmed.io/api/webhooks/twilio/voice`, `VoiceMethod=POST`,
  `FriendlyName="NeuralMed demo reception"`.

## Verificare
1. Suni pe +40 373 804 011. Auzi salutul cabinetului demo în mai puțin de ~2 s.
2. Faci o programare. Aceasta apare în calendarul demo cu canalul „Telefon (AI)”.
3. Logurile demo arată `[demo] outbound request blocked: api.twilio.com` la confirmarea
   WhatsApp, nu o eroare.
4. După resetarea demo-ului (`seed`), un al doilea apel funcționează la fel.
5. Al 21-lea apel din zi primește „nu este disponibil”.

## Ce NU face acest plan
- Nu repornește recepția vocală în producție. E nevoie de un relay de producție; e același
  pas 1, dar cu `VOICE_TURN_URL` de producție, și se tratează separat.
- Nu schimbă promptul vocal. Pentru asta va exista un plan separat, `reception-voice-prompt.md`.
