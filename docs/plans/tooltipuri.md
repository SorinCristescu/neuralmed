# Plan: sfaturi contextuale (tooltipuri) în tot Cabinetul

> **Stare (2 noiembrie 2026):** livrat — #193–#202 închise (#208, #210, #212–#215, #219, #220).

## Context

Azi doar 6 elemente au tooltip: clopoțelul, butonul asistentului, panoul asistentului, „Ieșire” din Profil și două iconițe ⓘ din setările calendarului. Restul aplicației nu explică nimic la trecerea cursorului, iar sidebar-ul strâns (doar iconițe) nu arată nici măcar numele paginii. Vrem ca fiecare element interactiv din Cabinet (sidebar, header, toate cele 19 pagini) să aibă un sfat scurt, în același stil ca clopoțelul și asistentul.

Suportul tehnic există deja, deci planul aplică mai ales ce există:
- `src/components/ui/tooltip.tsx` (Radix): stilul cu chenar, fundal deschis și săgeată cu chenar. Săgeata e scrisă o singură dată și Radix o rotește pentru fiecare latură.
- `src/lib/tooltip-preference.ts` + `TooltipToggle` în Profil → Preferințe („Afișează sfaturile contextuale”): oprirea e aplicată în `TooltipContent`, deci orice tooltip nou o respectă automat.
- `TooltipProvider delayDuration={300}` e montat în `src/app/(practice)/layout.tsx`.
- `SidebarMenuButton` (`src/components/ui/sidebar.tsx:493`) acceptă deja prop-ul `tooltip`, dar nu îl folosește nimeni.

## Decizii luate

| Subiect | Decizie |
|---|---|
| Densitate | Toate elementele interactive: butoane, linkuri, taburi, iconițe, insigne de stare, filtre. Butoanele cu text primesc o explicație, nu eticheta repetată. |
| Suprafață | Doar Cabinetul: `(practice)`, 19 pagini, sidebar și header. Platforma, portalul, paginile cu token, onboarding-ul și kiosk-ul rămân în afară. |
| Sidebar | Tooltip mereu, strâns sau deschis, în dreapta, cu o frază despre ce conține pagina. |
| Touch | Ascunse pe telefon și tabletă (fără hover). Etichetele accesibile (`aria-label`) rămân. |
| Stil | Identic cu clopoțelul și asistentul: `TooltipContent` comun, `sideOffset={8}`. |
| Poziție | Toate cele patru laturi (sus, jos, stânga, dreapta), alese după locul elementului (regula de mai jos). Radix o răstoarnă singur lângă marginea ferestrei. |

## Regula de poziționare (latura)

Implicit `top`. Excepțiile țin de locul elementului:

| Unde stă elementul | Latura |
|---|---|
| Sidebar (toate itemele, brandul, cardul utilizatorului) | `right` |
| Header, partea stângă (buton meniu, selector cabinet, breadcrumb) | `bottom` |
| Header, partea dreaptă (ceas, clopoțel) | `left` (clopoțelul o are deja) |
| Buton fix în colțul dreapta-jos (asistent) | `left` (există deja) |
| Bare de unelte de sub header, taburi de pagină | `bottom` |
| Acțiuni pe rândurile tabelelor, butoane în conținut | `top` |
| Bare fixe jos (salvare, semnare), butoanele din subsolul dialogurilor | `top` |
| Elemente lipite de marginea dreaptă a conținutului | `left` |
| Elemente lipite de marginea stângă a conținutului (ex. primul buton al unei bare) | `right` |

Pe lângă latura aleasă, `collisionPadding={8}` (implicit în componentă) face ca Radix să mute tooltip-ul pe latura opusă când nu încape.

## Reguli pentru text

- Română, forma de politețe („Deschideți…”, „Se trimite…”), ca restul aplicației.
- O frază, maxim ~90 de caractere. Termenii din `GLOSSARY.md`.
- Buton cu text: spune ce se întâmplă sau ce costă, nu repetă eticheta (regula din `SignOutButton`, `ProfileSections.tsx:211`). Ex.: „Semnează” → „Fișa devine definitivă și nu mai poate fi modificată”.
- Buton doar cu iconiță: numele acțiunii. Același șir e și `aria-label`, ca la clopoțel („one string for both”).
- Buton dezactivat: spune de ce e dezactivat. Ex.: „Completați diagnosticul ca să puteți semna”.
- Insignă de stare: ce înseamnă starea și ce urmează.
- Textele stau lângă componentă (nu există dicționar de texte în aplicație). Fiecare PR are în descriere tabelul cu toate textele noi, ca să le poți corecta într-un singur loc.

## Etapa 0: infrastructura (un PR)

1. **`src/hooks/use-fine-pointer.ts`**: `useFinePointer()` cu `useSyncExternalStore` pe `(hover: hover) and (pointer: fine)`, server snapshot `true` (la fel ca `useIsMobile` din `src/hooks/use-mobile.ts`).
2. **`src/components/ui/tooltip.tsx`**:
   - `TooltipContent` întoarce `null` și când `!useFinePointer()`, lângă verificarea preferinței care există deja.
   - Valori implicite noi: `sideOffset = 8` (cum au clopoțelul și asistentul) și `collisionPadding = 8`. Clopoțelul și asistentul își păstrează valorile explicite.
   - Săgeata și animațiile se verifică vizual pe toate cele patru laturi. Animațiile `slide-in-from-*` există pentru fiecare latură.
3. **`src/components/ui/hint.tsx`**: componentă nouă `<Hint text side? align?>{trigger}</Hint>`, un strat subțire peste `Tooltip` / `TooltipTrigger asChild` / `TooltipContent`. Comentariul din fișier conține regula de poziționare de mai sus. Pentru triggere dezactivate, `Hint` învelește copilul într-un `<span tabIndex={0}>`, pentru că `NMButton` are `disabled:pointer-events-none` și Radix nu primește hover.
4. **`NMButton`** (`src/components/nm/button.tsx`, 279 de folosiri): props opționale `hint` și `hintSide`. Dacă există `hint`, butonul e învelit în `Hint`. Dacă butonul n-are text vizibil și nu are `aria-label`, `hint` devine și `aria-label`.
5. **`NMTabsTrigger`** (`src/components/nm/tabs.tsx`) și **`TrailTabs`** (`src/components/features/nav/TrailTabs.tsx`): același prop `hint`, latura implicită `bottom`.
6. Butonul de închidere din `ui/dialog`, `ui/sheet` și `NMDialog` primește tooltip-ul „Închide”.
7. Se scoate `TooltipProvider`-ul de pe al doilea nivel din `schedule/calendar/settings.tsx` (întârzierea lui de 100 ms diferă de restul), ca să existe o singură întârziere în toată aplicația.
8. **Teste (vitest)** în `src/components/ui/hint.test.tsx`: textul apare la focus și la hover; nu apare când cookie-ul `nm-tooltips=off`; nu apare pe pointer grosier (`matchMedia` simulat); `hint` pe un `NMButton` doar cu iconiță devine și `aria-label`; trigger-ul dezactivat afișează totuși sfatul.

## Etapa 1: shell-ul (sidebar + header)

- **`SidebarNav.tsx`**: tipul `NavItem` primește câmpul `hint`. Cele 9 iteme îl transmit ca `tooltip={{ children: item.hint, hidden: false }}`, ceea ce suprascrie `hidden` din primitivă și face tooltip-ul vizibil și cu sidebar-ul deschis. Latura rămâne `right`.
- **`user-card.tsx`**: în modul strâns, linkul n-are nume accesibil. Primește `aria-label` și sfatul „Profilul dumneavoastră: date, semnătură, preferințe”.
- **`sidebar-brand.tsx`**: sfat dacă e link.
- **`Topbar.tsx`**: `SidebarTrigger` primește textul ascuns în română („Restrânge meniul” / „Extinde meniul”, după stare) și tooltip `bottom`. `OrgSwitcher` primește „Schimbați cabinetul în care lucrați” (`bottom`), iar `Clock` primește tooltip `left`.

## Etapele 2–8: paginile, câte un PR pe grup

Fiecare etapă: lista elementelor interactive din paginile grupului (inclusiv dialogurile și panourile lor), sfaturile aplicate prin `hint` / `Hint`, apoi tabelul de texte în PR.

| Etapă | Pagini | Componente cu cele mai multe elemente |
|---|---|---|
| 2 | `/dashboard` (Azi), `/notifications` | `dashboard/org-onboarding.tsx`, cardurile din Azi |
| 3 | `/appointments`, `/schedule` | `schedule/calendar/*` (~10 butoane doar cu iconiță: `header.tsx`, `week-day-view.tsx`, `settings.tsx`) |
| 4 | `/patients`, `/patients/[id]`, `/patients/[id]/unire`, `/patients/uniri` | `PatientsView.tsx`, `PatientTabs.tsx`, `record-ui.tsx` (`StatusPill`) |
| 5 | `/visits/[id]`, `/medications` | scribul, `Icd10Picker`, `ManualMedicationLines`, `LabResultsPanel`, butoanele de emitere și semnare |
| 6 | `/forms`, `/forms/[id]` | `form-builder/Canvas.tsx`, `PropertyPanel`, `BuilderShell` |
| 7 | `/reports`, `/reports/dashboard` | filtrele și exporturile (tooltip-urile graficelor sunt Recharts, nu se ating) |
| 8 | `/account`, `/profile`, `/organizations/new`, `/documentatie`, `/demo-cabinet` | `account/page.tsx` (8 `aria-label`), `ProfileSections.tsx`, `DocsTree`, `EcranFrame` |

`AssistantPanel.tsx` și restul insulelor din layout se verifică în etapa 1, ca să urmeze aceeași regulă.

## Ce s-a schimbat față de plan, la implementare

- **Butoane dezactivate:** explicația e opțională, prin `disabledHint` pe `NMButton` (sau `explainDisabled` pe `Hint`). Când e cerută, învelișul `<span>` există mereu, nu doar cât timp butonul e dezactivat. Altfel React ar recrea butonul și s-ar pierde focusul.
- **Structura elementelor nu se schimbă niciodată** odată cu textul sau cu starea dezactivat. Fără text, sfatul stă închis (`open={false}`).
- **Sfaturile imbricate:** câștigă cel mai interior. De exemplu, iconița de canal din cardul de programare își arată sfatul ei, nu pe al cardului.
- **Sfaturile nu rămân deschise sub mouse** (`disableHoverableContent`), ca să nu blocheze elementul de alături.
- **Proprietățile primite de la un `…Trigger asChild`** trec la controlul real. Altfel, dialogurile deschise dintr-o pagină server nu mai porneau.
- **`hasText`** stă în `src/lib/has-text.ts`: o componentă server nu poate apela o funcție dintr-un modul `"use client"`.
- **Ceasul** își deschide sfatul în jos (`bottom`, aliniat la dreapta), ca să nu acopere clopoțelul.
- **Pagina Mesaje** (#90) a apărut pe `main` după plan și a intrat în etapa 2.
- **Fără sfat, intenționat:**
  - câmpurile de formular (inputuri, select-uri, comutatoare, butoane radio, opțiunile din combobox-uri);
  - elementele din paleta editorului de formulare, care arată deja „Trageți în Secțiuni formular” la hover;
  - cardurile și linkurile interne din textul documentației, care își descriu singure destinația.

## Cum lucrăm (din regulile proiectului)

- Worktree propriu: `../neuralmed-tooltipuri`, cu `node_modules` clonat prin `cp -Rc`, nu link simbolic.
- Primul commit din worktree: acest plan salvat în `docs/plans/tooltipuri.md`. Câte un issue GitHub pe etapă (0–8), lucrate pe rând. Fiecare merge așteaptă acordul tău.
- Nu există migrări. La fiecare etapă: `npm run test`, `npx tsc --noEmit`, `npm run lint`, rulate local (CI-ul e blocat de facturarea GitHub). Se rulează și `npm run docs:lint` dacă se ating ancore `data-doc`.
- O etapă e gata când e în `main`, demo-ul e redeployat și sfaturile sunt verificate pe demo.neuralmed.io.

## Verificare

1. **Teste unitare:** `hint.test.tsx` (etapa 0) trece. Testele existente rămân verzi.
2. **Vizual, local (`npm run dev` în worktree) și apoi pe demo:**
   - **Laturi:** sidebar = dreapta; header stânga = jos; ceas și clopoțel = stânga; rânduri de tabel = sus; bare de jos = sus. Săgeata e continuă, cu chenarul închis, pe toate cele patru laturi.
   - **Margini:** lângă marginea ferestrei, tooltip-ul trece pe latura opusă și nu e tăiat.
   - **Preferință:** Profil → Preferințe → „Afișează sfaturile contextuale” oprit ascunde tot. Pornit, le readuce imediat.
   - **Tastatură:** Tab pe un buton arată sfatul. Escape îl închide.
   - **Butoane dezactivate:** își arată motivul.
   - **Touch:** în emularea de telefon din DevTools nu apare niciun tooltip, iar etichetele accesibile rămân (verificat cu arborele de accesibilitate).
   - **Sidebar:** strâns și deschis, fiecare item arată descrierea în dreapta.
3. **Pe demo:** autentificare cu `docs:auth` și persona medic. Paginile grupului se parcurg cu chrome-devtools-axi și se face o captură pe fiecare latură, atașată la PR.
