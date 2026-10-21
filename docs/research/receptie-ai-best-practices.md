# Recepționer AI vocal pentru cabinet medical: bune practici

2026-10-21. Cercetare pentru `docs/plans/receptie-ai-v2.md`. Stack-ul nostru: Twilio Media Streams
→ ElevenLabs Scribe realtime (STT) → Claude Haiku 4.5, cu Sonnet ca fallback, cu tool-uri →
ElevenLabs Flash v2.5 (TTS). Toate afirmațiile au sursă, cu excepția celor marcate
**[deducție]**, care sunt recomandări proprii pentru stack-ul nostru.

**Ce nu s-a putut citi complet:**
- Ghidul OpenAI Realtime are ~2 MB, cu audio încorporat, deci l-am citit doar parțial.
- Bland nu are un ghid oficial de prompturi.
- Pentru regulile românești despre ce poate spune personalul la telefon n-am găsit nimic.
  E nevoie de un avocat.

## 1. Designul conversației

### Replici scurte, o întrebare pe replică
- 1–2 propoziții pe replică, o singură întrebare. Se colectează o valoare, se confirmă, apoi se
  trece mai departe. [Vapi](https://docs.vapi.ai/prompting-guide)
- Fără markdown, liste sau paranteze, pentru că TTS-ul le citește. În locul listelor se folosesc
  legături vorbite: „mai întâi… apoi…”.
  [Deepgram](https://developers.deepgram.com/docs/prompting-voice-agents),
  [Vapi](https://docs.vapi.ai/prompting-guide)
- Claude imită formatul promptului: un prompt fără markdown produce mai puțin markdown. Îi spunem
  ce să facă, nu ce să nu facă.
  [Claude best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)

### Fără repetiție
- O regulă explicită de variație. Frazele-exemplu din prompt sunt copiate cuvânt cu cuvânt.
  [OpenAI Realtime](https://developers.openai.com/cookbook/examples/realtime_prompting_guide)
- La reîntrebare după o neînțelegere: o variantă **mai scurtă** a întrebării. Repetarea identică
  „sună robotic”.
  [Google conversation design](https://developers.google.com/assistant/conversation-design/errors)
- Fără „să verific” pe răspunsurile normale.
  [Deepgram](https://developers.deepgram.com/docs/prompting-voice-agents)

### Confirmarea: cauza principală a problemelor noastre
- **Confirmarea implicită e regula.** Agentul repetă ce a înțeles în timp ce merge mai departe.
  Confirmarea explicită da/nu se folosește doar unde greșeala costă: scrieri, ștergeri.
  [Microsoft Speech](https://learn.microsoft.com/en-us/previous-versions/office/developer/speech-technologies/ms873258(v=msdn.10)),
  [Mycroft](https://mycroft-ai.gitbook.io/docs/skill-development/voice-user-interface-design-guidelines/interactions-and-guidelines/confirmations)
- Utilizatorii preferă **o singură confirmare finală** când nu a apărut nicio eroare.
  [ISCA 2004](https://www.isca-archive.org/interspeech_2004/sagawa04_interspeech.html)
- Înaintea unei acțiuni cu efect: rezumatul detaliilor, întrebarea de acord, apoi așteptarea
  unui „da”.
  [ElevenLabs](https://elevenlabs.io/docs/agents-platform/best-practices/prompting-guide)
- Nu se cere confirmare înaintea operațiilor fără risc, cum ar fi căutările, pentru că
  produc bucle de confirmare.
  [OpenAI Realtime](https://developers.openai.com/cookbook/examples/realtime_prompting_guide)
- **[deducție]** Regula noastră:
  - ecou implicit cât se colectează datele;
  - **exact o** citire combinată (pacient, medic, zi, oră) înainte de programare, anulare sau
    mutare;
  - după succes, doar „Gata, v-am programat.”;
  - dacă apelantul corectează un câmp, se recitește doar câmpul acela.

### Întreruperi (barge-in)
- Agentul se oprește, ascultă și răspunde. [Vapi](https://docs.vapi.ai/prompting-guide)
- Pe Twilio: `clear` golește audio-ul din buffer, iar `mark` spune ce s-a redat efectiv.
  [Twilio WS messages](https://www.twilio.com/docs/voice/media-streams/websocket-messages)
- **[deducție]** În istoric păstrăm doar partea din replică redată efectiv. Altfel Claude crede
  că a spus lucruri pe care apelantul nu le-a auzit.

### Tăcere
- Întâi presupunem că apelantul n-a auzit și reformulăm, fără „nu vă aud”. Cel mult două
  încercări.
  [Google](https://developers.google.com/assistant/conversation-design/errors)
- Pentru customer service, pauza înainte de reluare e de 5–10 s, iar la colectarea datelor de
  10–15 s. Dacă LLM-ul întârzie, se rostește o singură frază de umplutură, la ~3 s.
  [ElevenLabs conversation flow](https://elevenlabs.io/docs/agents-platform/customization/conversation-flow)

### Recunoaștere greșită
- Prima dată: o scuză scurtă și întrebarea condensată. A doua oară: exemple sau opțiuni. După
  3 erori la rând, o ieșire elegantă.
  [Google](https://developers.google.com/assistant/conversation-design/errors)
- După două încercări neclare, se oferă un transfer. [Vapi](https://docs.vapi.ai/prompting-guide)
- Formularea „audio-ul poate fi neinteligibil” în prompt a îmbunătățit măsurabil gestionarea
  zgomotului.
  [OpenAI](https://developers.openai.com/cookbook/examples/realtime_prompting_guide)

### Nume pe litere
- Confirmare literă cu literă, mai des la telefon.
  [OpenAI](https://developers.openai.com/cookbook/examples/realtime_prompting_guide),
  [Deepgram](https://developers.deepgram.com/docs/prompting-voice-agents)
- **[deducție]** Cerem silabisirea doar când căutarea nu găsește nimic sau găsește mai multe
  variante. Potrivirea se face fuzzy, fără diacritice, pentru că STT-ul încurcă ș/s, ț/t, ă/a
  și î/â.

### Date, ore, numere
- Numerele, datele și sumele se scriu în cuvinte.
  [Twilio ConversationRelay](https://www.twilio.com/docs/voice/conversationrelay/best-practices),
  [Vapi](https://docs.vapi.ai/prompting-guide)
- **Important pentru noi:** ElevenLabs spune că **Flash v2.5 citește numerele mai prost** decât
  Multilingual v2.
  [ElevenLabs TTS](https://elevenlabs.io/docs/overview/capabilities/text-to-speech/best-practices)
- Există două variante: LLM-ul scrie în cuvinte (rapid, cu scăpări) sau un normalizator pe
  server (sigur).
  [ElevenLabs](https://elevenlabs.io/docs/agents-platform/best-practices/prompting-guide)
- **[deducție]**
  - tool-urile întorc deja textul de rostit („marți, douăzeci și unu octombrie, la zece și
    jumătate”);
  - un normalizator în română pe server, pentru cifrele rămase, cu acord de gen („ora unu”,
    „ora două”, „douăzeci și unu de lei”);
  - „mâine” și „poimâine” când e cazul.

### Închiderea apelului
- Se închide când sarcina e gata sau apelantul vrea să încheie. Înainte se întreabă „Vă mai pot
  ajuta cu ceva?”. Tool-ul are `reason` și mesajul de rămas-bun.
  [ElevenLabs end_call](https://elevenlabs.io/docs/agents-platform/customization/tools/system-tools/end-call)
- Nu se apelează `end_call` cât timp alt tool e în curs.
  [Retell](https://docs.retellai.com/build/prompt-engineering-guide)
- Tool-urile de închidere și transfer au descrieri explicite.
  [Vapi](https://docs.vapi.ai/prompting-guide)

### Transfer și mesaj
- Omul care preia primește un rezumat (nume, problemă, date colectate), ca apelantul să nu fie
  întrebat din nou.
  [ElevenLabs](https://elevenlabs.io/docs/agents-platform/best-practices/prompting-guide)
- În transferul de tip conferință există un mesaj pentru apelant și unul pentru operator.
  [ElevenLabs transfer](https://elevenlabs.io/docs/agents-platform/customization/tools/system-tools/transfer-to-human)
- **[deducție]** Pe Twilio: `<Dial>` spre telefonul cabinetului, cu timeout de ~20 s. Dacă
  nu răspunde nimeni, se ia un mesaj.
- În afara programului: rezumat structurat per apel, pentru staff.
  [Empathia](https://www.empathia.ai/blog/ai-receptionist-missed-calls)

## 2. Arhitectura promptului

- **Secțiuni recomandate:**
  - ElevenLabs: Personalitate, Obiectiv, Reguli („# Guardrails” primește atenție sporită),
    Ton, Tool-uri.
    [ElevenLabs](https://elevenlabs.io/docs/agents-platform/best-practices/prompting-guide)
  - OpenAI: Rol, Ton, Context, Pronunții, Tool-uri, Reguli, Flux, Siguranță. Limba se fixează
    explicit.
    [OpenAI](https://developers.openai.com/cookbook/examples/realtime_prompting_guide)
  - Vapi: Identitate, Stil, Reguli, Context, Workflow, Exemple (cazul fericit, un caz-limită,
    recuperarea după eroare). [Vapi](https://docs.vapi.ai/prompting-guide)
  - Deepgram: fiecare subiect în afara ariei are o frază de rezervă. Un refuz fără alternativă
    e o fundătură. [Deepgram](https://developers.deepgram.com/docs/prompting-voice-agents)
- **Pentru Claude:**
  - explicăm *de ce* există o regulă;
  - separăm instrucțiunile, contextul și exemplele cu tag-uri XML;
  - dăm 3–5 exemple variate.
  [Claude best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)
- **Mașină de stări sau prompt liber?**
  - Retell: un singur prompt la început; grafurile de noduri „nu sunt automat mai fiabile”.
    [Retell](https://docs.retellai.com/build/single-multi-prompt/prompt-overview)
  - OpenAI: fazele se descriu cu criterii de ieșire.
    [OpenAI](https://developers.openai.com/cookbook/examples/realtime_prompting_guide)
  - Deepgram: **„promptul e politica, codul e impunerea”**. O regulă încălcată repetat se mută
    în cod. [Deepgram](https://developers.deepgram.com/docs/prompting-voice-agents)
  - Anthropic: „cea mai simplă soluție posibilă”.
    [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- **Lungimea:**
  - Peste ~2000 de tokeni crește latența.
    [ElevenLabs](https://elevenlabs.io/docs/agents-platform/best-practices/prompting-guide)
  - „Un prompt mai lung nu e un prompt mai bun.” Fiecare regulă apare o singură dată, iar
    regula care eșuează se corectează, fără peticiri de tip „nu face X”.
    [Retell](https://docs.retellai.com/build/prompt-engineering-guide)
  - Cache-ul de prompt pe Haiku 4.5 cere minimum **4096 de tokeni**; sub prag, cererea nu intră
    în cache.
    [Claude prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- **Contradicții:** instrucțiunile contradictorii degradează performanța, iar regulile repetate
  ajung să nu mai fie sincronizate.
  [OpenAI](https://developers.openai.com/cookbook/examples/realtime_prompting_guide),
  [Retell](https://docs.retellai.com/build/prompt-engineering-guide)
- **[deducție]** Contextul dinamic stă după partea statică:
  - data, ora, ziua și dacă cabinetul e deschis;
  - pentru un număr cunoscut, doar „număr cunoscut, 1 pacient asociat”, **fără nume și fără
    programări** până la verificare.

## 3. Designul tool-urilor

- **Puține tool-uri, bine gândite,** pe fluxurile cu impact mare. Descrieri de 3–4+ propoziții:
  ce face tool-ul, când se folosește și când nu.
  [Anthropic: writing tools](https://www.anthropic.com/engineering/writing-tools-for-agents),
  [Claude define tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools)
- **Commit în doi pași:**
  - programarea nu se anunță înainte ca tool-ul să răspundă;
  - disponibilitatea se reverifică dacă preferința se schimbă.
  [Retell](https://docs.retellai.com/build/prompt-engineering-guide)
  - Tool-urile se proiectează așa încât greșeala să fie greu de făcut („poka-yoke”).
    [Anthropic](https://www.anthropic.com/engineering/building-effective-agents)
- **Idempotență:** un retry cu aceeași cheie întoarce primul rezultat.
  [Stripe](https://docs.stripe.com/api/idempotent_requests) **[deducție]** Cheia e `stagedId`.
- **Răspunsul tool-urilor:**
  - câmpuri utile și nume lizibile, nu UUID-uri, ceea ce reduce halucinațiile;
    [Anthropic](https://www.anthropic.com/engineering/writing-tools-for-agents)
  - textul care trebuie repetat exact, pus în JSON.
    [OpenAI](https://developers.openai.com/cookbook/examples/realtime_prompting_guide)
  - **[deducție]** Câmp `say` gata de rostit și **maximum 3 ore** oferite.
- **Erorile sunt scrise pentru model,** nu pentru apelant: ce să facă concret, cu un exemplu.
  [Anthropic](https://www.anthropic.com/engineering/writing-tools-for-agents)
  - După ~2 eșecuri, escaladare.
    [ElevenLabs](https://elevenlabs.io/docs/agents-platform/best-practices/prompting-guide)

## 4. Identificarea apelantului și confidențialitatea

- **Identitatea se verifică înainte ca datele pacientului să intre în contextul LLM.**
  [Polaris, arXiv 2403.13313](https://arxiv.org/pdf/2403.13313)
- **Ghidul NHS:** 2–3 detalii de identificare, apoi întrebarea dacă apelantul *este* pacientul.
  Dacă nu, e nevoie de acord ca reprezentant.
  [NHS telephone confidentiality](https://nhsd-proxy.openprescribing.net/data-and-information/information-governance/guidance/protecting-peoples-confidentiality-and-privacy-on-the-telephone),
  [ELFT GPSU](https://elft.nhs.uk/sites/default/files/2023-07/gpsu_call_handler_id_check_process_v1.pdf)
- **Caller ID-ul nu e o verificare,** ci doar un indiciu pentru căutare.
- **Acces pe niveluri:** informațiile generale nu cer verificare; programările cer.
  [open.cx](https://www.open.cx/blog/voice-ai-for-healthcare-hipaa-safe-patient-phone-lines)
- **România și UE:**
  - datele de sănătate sunt categorie specială GDPR;
  - Legea 46/2003, art. 21–22, reglementează confidențialitatea;
    [Legea 46/2003](https://audit.ms.ro/media/documents/LEGE_Nr._46_2003_forma_la_data_de_20.11.2023.pdf)
  - **EU AI Act art. 50:** apelantul e informat că vorbește cu un AI la prima interacțiune,
    în vigoare din 2 august 2026.
    [AI Act art. 50](https://artificialintelligenceact.eu/article/50/)
- **Politica decisă pentru NeuralMed (2026-10-21):** nu ne adresăm pe nume din oficiu. Cerem
  numele, îl potrivim pe server cu fișa găsită după telefon și abia apoi folosim numele și
  dezvăluim programările.

## 5. Scenarii dincolo de programare, anulare, reprogramare și informații

- **Distribuția estimată a apelurilor la un medic de familie din UK:** programări 35–40%, rețete
  20–25%, rezultate 10–15% (estimare de vendor).
  [Softomate](https://www.softomatesolutions.com/blog/ai-receptionist-gp-surgeries-uk/)
- **Ce gestionează AI-ul și ce redirecționează,** cu cuvintele-cheie de declanșare.
  [MyAIFrontDesk](https://www.myaifrontdesk.com/blogs/ai-receptionist-healthcare-appropriate-use)
- **Urgență:** imediat 112 și oprirea colectării datelor.
  [MyAIFrontDesk](https://www.myaifrontdesk.com/blogs/ai-receptionist-healthcare-appropriate-use),
  [Deepgram](https://developers.deepgram.com/docs/prompting-voice-agents)
- **Simptome:** niciun sfat, i se oferă prima oră liberă. „Treaba AI-ului e transferul, nu
  sfatul.”
- **Apelant furios sau care cere un supervizor:** escaladare. Apelant abuziv: încheiere politicoasă.
  [ElevenLabs](https://elevenlabs.io/docs/agents-platform/best-practices/prompting-guide)
- **Spam sau tăcere:** oprire după limita de încercări.
  [Google](https://developers.google.com/assistant/conversation-design/errors)
- Lista completă și tratarea fiecărui scenariu sunt în `docs/plans/receptie-ai-v2.md` §2.

## 6. Testare și evaluare

- **Tipurile de test ElevenLabs:**
  - teste „următoarea replică”, evaluate de un LLM;
  - teste pe parametrii tool-urilor;
  - utilizator simulat pe toată conversația, cu tool-uri mock;
  - rulări repetate (2–20×), ca să obținem rate de reușită.
  [ElevenLabs testing](https://elevenlabs.io/docs/agents-platform/customization/agent-testing)
- **Anthropic:** sarcini realiste cu rezultat verificabil; urmărim apelurile redundante și
  parametrii invalizi.
  [Anthropic](https://www.anthropic.com/engineering/writing-tools-for-agents)
- **Categorii de metrici:** latență, rezultat, inteligență (WER, intenție), conversație,
  experiență. Testele text rulează la fiecare commit, iar cele vocale noaptea.
  [Hamming](https://hamming.ai/blog/how-to-test-voice-agents-built-with-vapi)
- Ascultăm înregistrările, nu doar transcrierile.
  [Deepgram](https://developers.deepgram.com/docs/prompting-voice-agents)
- **[deducție]** Metricile noastre, în `receptie-ai-v2.md` §8:
  - **citiri per programare:** ținta e exact 1;
  - **rata de repetiție;**
  - **succes:** starea corectă în DB;
  - **replici până la final;**
  - **dezvăluiri fără verificare:** ținta e 0;
  - **latență p50/p95.**

## Note specifice stack-ului
- Scribe realtime închide replica prin detecția de voce (VAD); există și commit manual.
  [ElevenLabs commit](https://elevenlabs.io/docs/eleven-api/guides/cookbooks/speech-to-text/realtime/transcripts-and-commit-strategies)
- Nu e clar dacă `keyterms` (numele medicilor, străzi) funcționează pe `scribe_v2_realtime`.
  LiveKit spune că doar în batch. [LiveKit](https://docs.livekit.io/agents/models/stt/elevenlabs/)
  De verificat în referința ElevenLabs.
