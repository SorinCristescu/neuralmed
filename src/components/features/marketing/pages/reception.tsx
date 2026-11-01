"use client";

import * as React from "react";
import {
  BellRing,
  CalendarClock,
  CalendarPlus,
  MailCheck,
  MessageSquareText,
  PhoneForwarded,
  Siren,
  SlidersHorizontal,
  UserRoundX,
} from "lucide-react";

import { ArrowLink, Bi, DiagramFrame } from "@/components/features/landing/primitives";
import { ReceptionCall } from "../illustrations/reception-call";
import { ReceptionChannels } from "../illustrations/reception-channels";
import { MotionRoot } from "../motion";
import {
  CTABand,
  FAQ,
  FeatureGrid,
  PageHero,
  ProductShot,
  Section,
  StatRow,
  StepFlow,
} from "../primitives";

// Reception: what every plan does for bookings (e-mail confirmations and
// reminders, the patient app, the front desk) and what Premium adds (the AI
// phone reception). Claims and evidence: docs/marketing/texte-landing.md §4.

export function ReceptionPage() {
  return (
    <MotionRoot>
      <PageHero
        chip={{ number: "01", ro: "Recepție", en: "Reception" }}
        title={{
          ro: "Niciun apel pierdut. Nicio programare uitată.",
          en: "No missed call. No forgotten appointment.",
        }}
        lead={{
          ro: "Pacientul primește confirmarea pe e-mail și mementoul cu o zi înainte, din care își confirmă, mută sau anulează programarea. Pe planul Premium, Recepția AI preia apelurile la care nu răspunde nimeni la cabinet, programează în limba română și lasă echipei o sarcină atunci când este nevoie de un om.",
          en: "Patients get the confirmation by e-mail and a reminder the day before, from which they confirm, move or cancel. On Premium, the AI reception picks up the calls nobody at the practice answers, books in Romanian and leaves the team a task when a person is needed.",
        }}
        ctas={
          <>
            <ArrowLink href="/contact#demo" className="h-13 px-6">
              <Bi ro="Solicitați acces la demo" en="Get demo access" />
            </ArrowLink>
            <ArrowLink href="/pricing" variant="ghost" className="h-13 px-6">
              <Bi ro="Prețuri" en="Pricing" />
            </ArrowLink>
          </>
        }
        aside={
          <DiagramFrame enlarge={false}>
            <ReceptionCall />
          </DiagramFrame>
        }
      />

      <Section dark className="py-16 md:py-20">
        <StatRow
          items={[
            { value: "24 h", label: { ro: "înainte, mementoul pe e-mail cu Confirm / Mut / Anulez", en: "before, the e-mail reminder with Confirm / Move / Cancel" } },
            { value: "4 canale", label: { ro: "telefon, recepție, aplicația pacientului și venit direct, într-o singură agendă", en: "phone, front desk, patient app and walk-in, in one agenda" } },
            { value: "~10 s", label: { ro: "de sunat la cabinet, apoi apelul trece la Recepția AI (Premium, reglabil)", en: "of ringing at the practice, then the call moves to the AI reception (Premium, adjustable)" } },
            { value: "112", label: { ro: "la cuvintele de urgență, programarea se oprește", en: "on emergency keywords, booking stops" } },
          ]}
        />
      </Section>

      <Section
        id="channels"
        chip={{ number: "02", ro: "Canale", en: "Channels" }}
        title={{ ro: "Patru intrări. O singură agendă.", en: "Four ways in. One agenda." }}
        lead={{
          ro: "Fiecare programare își păstrează sursa, ca să știți de unde vin pacienții. E-mailurile către pacient pleacă în numele cabinetului dumneavoastră, „prin NeuralMed”.",
          en: "Every booking keeps its source, so you know where patients come from. E-mails to the patient go out as “Your practice (via NeuralMed)”.",
        }}
      >
        <DiagramFrame enlarge={false}>
          <div className="mx-auto max-w-3xl">
            <ReceptionChannels />
          </div>
        </DiagramFrame>
      </Section>

      <Section
        id="patients"
        chip={{ number: "03", ro: "Pentru pacient", en: "For the patient" }}
        title={{ ro: "Pacientul își gestionează singur programările.", en: "Patients manage their own appointments." }}
        className="bg-(--lp-panel)"
      >
        <FeatureGrid
          items={[
            { icon: <MailCheck />, title: { ro: "Confirmare pe e-mail", en: "E-mail confirmation" }, body: { ro: "La orice programare nouă, din orice canal, împreună cu formularele de completat, dacă este cazul.", en: "For every new booking, from any channel, plus the forms to fill in when there are any." } },
            { icon: <BellRing />, title: { ro: "Mementoul cu 24 h înainte", en: "Reminder 24 h before" }, body: { ro: "Cu butoanele Confirm prezența, Mut și Anulez și cu formularele care încă lipsesc.", en: "With Confirm / Move / Cancel and the forms still missing." } },
            { icon: <CalendarClock />, title: { ro: "Mută sau anulează singur", en: "Moves or cancels on their own" }, body: { ro: "Până la termenul ales de dumneavoastră (implicit 24 h, între 0 și 72 h). După acest termen, doar la telefon.", en: "Up to the deadline you choose (24 h by default, 0–72 h). After that, by phone only." } },
            { icon: <CalendarPlus />, title: { ro: "Programare online", en: "Online booking" }, body: { ro: "Din aplicația pacientului, doar pentru tipurile de vizită pe care le permiteți, cu orele libere reale.", en: "From the patient app, only for the visit types you allow, with the real free slots." } },
            { icon: <MessageSquareText />, title: { ro: "Mesaje cu recepția", en: "Messages with the front desk" }, body: { ro: "Pentru întrebări administrative. Un banner permanent îi amintește să nu scrie simptome și, în caz de urgență, să sune la 112.", en: "For admin questions. A permanent banner reminds them not to write symptoms and to call 112 in an emergency." } },
            { icon: <UserRoundX />, title: { ro: "Pacientul fără e-mail", en: "Patients without e-mail" }, body: { ro: "Primește totul prin contul Aparținătorului sau este marcat „Fără email”, iar recepția îl sună.", en: "Gets everything through their Guardian's account, or is marked “No e-mail” and the front desk calls them." } },
          ]}
        />
        <div data-rv className="mt-8">
          <ArrowLink href="/pacienti" variant="ghost" className="h-11 px-5">
            <Bi ro="Vedeți aplicația pacientului" en="See the patient app" />
          </ArrowLink>
        </div>
      </Section>

      <Section
        id="ai"
        chip={{ number: "04", ro: "Recepția AI · Premium", en: "AI reception · Premium" }}
        title={{ ro: "Cine răspunde când nu răspunde nimeni.", en: "Who answers when nobody can." }}
        lead={{
          ro: "Răspunde în limba română la apelurile pe care telefonul cabinetului nu le preia. Numărul îl alocăm noi, iar dumneavoastră activați redirecționarea de pe telefonul cabinetului (Orange, Vodafone, Digi, Telekom).",
          en: "It answers in Romanian, on the calls the practice phone doesn't pick up. We allocate the number and you turn on forwarding from the practice phone (Orange, Vodafone, Digi, Telekom).",
        }}
      >
        <StepFlow
          steps={[
            { title: { ro: "Îl identifică", en: "Identifies the caller" }, body: { ro: "După numărul de telefon. Dacă nu îl găsește, înregistrează un pacient nou cu datele minime. Programează și pentru un copil sau pentru altcineva.", en: "By number, or registers a new patient with the minimum details. It also books for a child or someone else." } },
            { title: { ro: "Specialitatea, medicul, tipul vizitei", en: "Specialty, doctor, visit type" }, body: { ro: "Prețurile le spune doar dacă îi permiteți, din setări.", en: "It quotes prices only if you allow it in the settings." } },
            { title: { ro: "Ora dorită", en: "The preferred time" }, body: { ro: "Din agenda reală: până la trei variante înainte și trei după ora cerută, în aceeași zi.", en: "From the real agenda: up to three options before and three after the time asked for, on the same day." } },
            { title: { ro: "E-mailul, literă cu literă", en: "The e-mail, letter by letter" }, body: { ro: "Îl cere și îl repetă. Dacă nu reușește, programarea se face oricum, iar recepția primește sarcina „Lipsește emailul”.", en: "It asks and spells it back. If that fails, the booking still goes ahead and the front desk gets a “Missing e-mail” task." } },
            { title: { ro: "„Confirmați?”", en: "“Shall I confirm?”" }, body: { ro: "Citește programarea și așteaptă „da”. Apoi pacientul primește confirmarea pe e-mail.", en: "Reads the booking out and waits for a “yes”. Then the patient gets the e-mail confirmation." } },
          ]}
          aside={
            <ProductShot
              shot="configurare-cabinet/receptie"
              alt="Organizație › Recepție: starea Recepției AI, numărul cabinetului și vocea."
              caption={{ ro: "Setările Recepției AI: starea, numărul, vocea.", en: "AI reception settings: status, number, voice." }}
            />
          }
        />
        <div className="mt-14">
          <FeatureGrid
            items={[
              { icon: <PhoneForwarded />, title: { ro: "Când este nevoie de un om", en: "When a person is needed" }, body: { ro: "Transferă apelul la cabinet, cu un rezumat de o frază. Dacă nu răspunde nimeni, preia un mesaj: întârziere, rezultate, rețetă, documente, reclamație.", en: "Transfers the call to the practice with a one-sentence summary. If nobody answers, it takes a message: running late, results, prescription, documents, complaint." } },
              { icon: <Siren />, title: { ro: "La o urgență", en: "In an emergency" }, body: { ro: "Nu răspunde la întrebări medicale. La cuvintele de urgență oprește programarea, îi spune pacientului să sune la 112 și creează o sarcină urgentă pentru echipă.", en: "It answers no medical questions. On emergency keywords it stops booking, tells the caller to dial 112 and creates an urgent task for the team." } },
              { icon: <SlidersHorizontal />, title: { ro: "Setările dumneavoastră", en: "Your settings" }, body: { ro: "Vocea, cuvintele de urgență, dacă poate spune prețurile, termenul de autoservire și după câte secunde preia apelul.", en: "The voice, emergency keywords, whether it may quote prices, the self-service deadline and after how many seconds it takes the call." } },
            ]}
          />
        </div>
      </Section>

      <Section
        id="desk"
        chip={{ number: "05", ro: "Pentru recepție", en: "For the front desk" }}
        title={{ ro: "Recepția vede doar ce are nevoie de un om.", en: "The front desk sees only what needs a person." }}
        className="bg-(--lp-panel)"
      >
        <div className="grid gap-10 md:grid-cols-2 md:gap-8">
          <ProductShot shot="programari/calendarul" alt="Calendarul programărilor, pe medic." caption={{ ro: "Agenda fiecărui medic, cu sursa programărilor. Programările neconfirmate a căror oră a trecut devin automat „Neprezentat”.", en: "The agenda per doctor, with each booking's source. Unconfirmed appointments past their time turn into “No-show” automatically." }} />
          <ProductShot shot="receptie-si-tablete/formulare-de-completat" alt="Ecranul Azi al recepției, cu lista Formulare de completat." caption={{ ro: "Azi, pentru recepție: cine mai are formulare de completat. Pacientul le completează pe tableta din sala de așteptare.", en: "Today, for the front desk: who still has forms to fill in. The patient completes them on the waiting-room tablet." }} />
        </div>
        <ul className="mt-10 grid gap-3 font-mono text-sm text-(--lp-ink) md:grid-cols-3">
          {[
            ["„Lipsește emailul”: pacienții fără email, într-o listă, ca recepția să-i sune.", "“Missing e-mail”: patients without e-mail, in one list, for the front desk to call."],
            ["Mesaje: firul cu fiecare pacient și „Răspuns standard: programați o consultație”.", "Messages: one thread per patient, plus “Standard reply: book a visit”."],
            ["Pacient sosit și Venit direct, din calendar, într-un dialog.", "Patient arrived and Walk-in, from the calendar, in one dialog."],
          ].map(([ro, en], i) => (
            <li key={i} data-rv className="flex items-start gap-3 border border-(--lp-hairline) bg-(--lp-surface) px-4 py-3">
              <span aria-hidden className="mt-1.5 h-2.5 w-2.5 shrink-0 bg-(--lp-primary)" />
              <Bi ro={ro} en={en} />
            </li>
          ))}
        </ul>
      </Section>

      <Section
        id="compliance"
        chip={{ number: "06", ro: "Conformitate", en: "Compliance" }}
        title={{ ro: "Transparent cu pacientul.", en: "Transparent with the patient." }}
      >
        <FeatureGrid
          columns={3}
          items={[
            { title: { ro: "Spune că este asistent", en: "Says it is an assistant" }, body: { ro: "De la prima frază: asistent automat, apel procesat automat. Nu păstrăm înregistrarea apelului.", en: "From the first sentence: an automated assistant, the call processed automatically. We keep no call recording." } },
            { title: { ro: "Fără date clinice în e-mail", en: "No clinical data by e-mail" }, body: { ro: "E-mailurile pleacă în numele cabinetului și spun doar „Aveți un document nou”. Documentul se deschide în aplicația pacientului.", en: "E-mails go out in the practice's name and only say “you have a new document”. It opens in the patient app." } },
            { title: { ro: "Rechemarea, doar cu acord", en: "Recall only with consent" }, body: { ro: "E-mailurile despre programări pleacă mereu. „E timpul pentru control” pleacă doar cu acordul de contact al pacientului, cu dezabonare.", en: "Appointment e-mails always go out. “Time for a check-up” only goes with the patient's contact consent, with unsubscribe." } },
          ]}
        />
      </Section>

      <Section chip={{ number: "07", ro: "Întrebări", en: "Questions" }} title={{ ro: "Întrebări frecvente", en: "Frequently asked" }} className="bg-(--lp-panel)">
        <FAQ
          items={[
            { q: { ro: "Îmi păstrez numărul cabinetului?", en: "Do we keep our practice number?" }, a: { ro: "Da. Activați redirecționarea apelurilor nepreluate către numărul Recepției AI, iar noi vă dăm codul pentru operatorul dumneavoastră.", en: "Yes. You forward unanswered calls to the AI reception's number; we give you the code for your carrier." } },
            { q: { ro: "Confirmă singură programarea?", en: "Does it confirm bookings on its own?" }, a: { ro: "Da: după ce citește programarea și pacientul spune „da”, programarea intră în agendă, iar pacientul primește e-mailul.", en: "Yes: once it reads the booking out and the caller says “yes”, it goes into the agenda and the patient gets the e-mail." } },
            { q: { ro: "Ce se întâmplă la o urgență?", en: "What happens in an emergency?" }, a: { ro: "Oprește programarea, îi spune pacientului să sune la 112 și creează o sarcină urgentă pentru echipa dumneavoastră.", en: "It stops booking, tells the caller to dial 112 and creates an urgent task for your team." } },
            { q: { ro: "Și pacientul fără e-mail?", en: "And patients without e-mail?" }, a: { ro: "Se programează normal la telefon. Fișa lui apare în „Lipsește emailul”, ca recepția să i-l ceară.", en: "They book by phone as usual. Their record shows up under “Missing e-mail” so the front desk can ask for it." } },
            { q: { ro: "Recepția AI este inclusă în toate planurile?", en: "Is the AI reception in every plan?" }, a: { ro: "Nu, doar în Premium. Confirmările, mementourile, aplicația pacientului și Mesajele sunt în toate planurile.", en: "No, Premium only. Confirmations, reminders, the patient app and Messages are in every plan." } },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Vedeți recepția pe agenda dumneavoastră.", en: "See the reception on your own agenda." }}
        lead={{ ro: "Într-un demo vă arătăm confirmările, mementourile, aplicația pacientului și setările Recepției AI.", en: "In a demo we show you the confirmations, reminders, the patient app and the AI reception settings." }}
        secondary={{ href: "/pricing", label: { ro: "Prețuri", en: "Pricing" } }}
      />
    </MotionRoot>
  );
}
