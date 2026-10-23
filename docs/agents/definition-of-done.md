# Gata: când e terminat un ticket

Un ticket e gata doar când toți pașii de mai jos sunt făcuți. Până atunci rămâne deschis, chiar dacă PR-ul e pe `main`.

1. **Verificări verzi:** `npx tsc --noEmit`, `npm run lint`, `npm test`; CI pe PR (inclusiv testele de izolare) trece.
2. **Migrația, dacă există:** aplicată în producție (proiectul NeuralMed) **și** pe demo (proiectul demo), doar cu acordul utilizatorului, înainte ca codul care o folosește să ajungă pe `main`. Se probează întâi pe demo într-o tranzacție anulată. Numărul se ia din `git ls-files db/migrations`.
3. **Codul pe `main`:** producția se redeployează singură.
4. **Demo-ul redeployat** din `main`, din worktree-ul releului:
   ```bash
   cd ../neuralmed-voice-relay
   git fetch origin && git checkout --detach origin/main
   vercel deploy --prod --yes
   curl -X PUT https://demo.neuralmed.io/api/inngest
   ```
5. **Verificat pe demo:** funcția din ticket deschisă în browser pe demo.neuralmed.io, pe datele demo, cu captură de ecran în PR sau în comentariul de închidere. Dacă datele demo nu arată funcția, ticketul „Demo-ul urmează schema nouă” primește scenariul lipsă.

Închiderea ticketului spune ce s-a verificat pe demo și dacă a existat o migrație.
