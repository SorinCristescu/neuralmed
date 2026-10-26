"use client";

import * as React from "react";
import {
  BellRing,
  CalendarClock,
  CalendarPlus,
  CalendarX2,
  ClipboardList,
  Inbox,
  PhoneForwarded,
  Siren,
  TabletSmartphone,
} from "lucide-react";

import { AlwaysDiagram, JourneyDiagram } from "@/components/features/landing/diagrams";
import { ArrowLink, Bi, DiagramFrame } from "@/components/features/landing/primitives";
import { ChatMock } from "../chat-mock";
import { ChannelsDiagram } from "../diagrams";
import { MotionRoot } from "../motion";
import {
  CTABand,
  FAQ,
  FeatureGrid,
  PageHero,
  ScreenshotPlaceholder,
  Section,
  StatRow,
  StepFlow,
} from "../primitives";

export function ReceptionPage() {
  return (
    <MotionRoot>
      <PageHero
        chip={{ number: "01", ro: "Recepție", en: "Reception" }}
        title={{
          ro: "Recepția care nu pune niciodată în așteptare.",
          en: "The front desk that never puts anyone on hold.",
        }}
        lead={{
          ro: "Programări, reprogramări și anulări la telefon, 24/7, în română și engleză, cu confirmări și remindere pe email. Când e nevoie de un om, recepționera ta primește o sarcină în aplicație.",
          en: "Booking, rescheduling and cancellations on the phone, 24/7, in Romanian and English, with confirmations and reminders by e-mail. When a human is needed, your receptionist gets a task in the app.",
        }}
        ctas={
          <>
            <ArrowLink href="/contact#demo" className="h-13 px-6">
              <Bi ro="Programează demo" en="Book a demo" />
            </ArrowLink>
            <ArrowLink href="/pricing" variant="ghost" className="h-13 px-6">
              <Bi ro="Prețuri" en="Pricing" />
            </ArrowLink>
          </>
        }
        aside={
          <ChatMock
            lines={[
              { from: "patient", ro: "Bună seara, aș vrea o programare la dr. Ionescu săptămâna viitoare, după 17.", en: "Good evening, I'd like an appointment with Dr. Ionescu next week, after 5 pm.", time: "22:38" },
              { from: "nm", ro: "Bună seara! Sunt asistentul automat al cabinetului. Dr. Ionescu are loc marți la 17:30 sau joi la 18:00. Care vă convine?", en: "Good evening! I'm the practice's automated assistant. Dr. Ionescu is free Tuesday 17:30 or Thursday 18:00. Which suits you?", time: "22:38" },
              { from: "patient", ro: "Joi la 18.", en: "Thursday at 6.", time: "22:39" },
              { from: "nm", ro: "Gata: joi, 28 aug, 18:00, dr. Ionescu. Primiți confirmarea pe email și un memento cu o zi înainte. Seară bună!", en: "Done: Thursday 28 Aug, 18:00, Dr. Ionescu. You'll get the confirmation by e-mail and a reminder the day before. Good night!", time: "22:39" },
            ]}
          />
        }
      />

      <Section dark className="py-16 md:py-20">
        <StatRow
          items={[
            { value: "<60 s", label: { ro: "Timp de răspuns, la orice oră.", en: "Response time, any hour." } },
            { value: "24/7", label: { ro: "Fără pauză de masă, fără concediu.", en: "No lunch break, no leave." } },
            { value: "−40%", label: { ro: "Mai puține neprezentări, datorită reminderelor și reprogramărilor ușoare.", en: "Fewer no-shows, thanks to reminders and easy rescheduling." } },
            { value: "RO · EN", label: { ro: "Vorbește limba pacientului.", en: "Speaks the patient's language." } },
          ]}
        />
      </Section>

      <Section
        id="channels"
        chip={{ number: "02", ro: "Canale", en: "Channels" }}
        title={{ ro: "Pe unde vine pacientul, pe acolo răspundem.", en: "Wherever the patient comes from, that's where we answer." }}
        lead={{ ro: "Telefon cu voce AI, email, portalul pacientului, tableta din sala de așteptare, link-uri de formular. Toate scriu în aceeași agendă.", en: "AI-voice phone, e-mail, the patient portal, the waiting-room tablet, form links. All write into the same agenda." }}
      >
        <DiagramFrame>
          <ChannelsDiagram />
        </DiagramFrame>
      </Section>

      <Section
        id="virtual"
        chip={{ number: "03", ro: "Recepția virtuală", en: "The virtual front desk" }}
        title={{ ro: "Tot ce face o recepție bună. Fără să obosească.", en: "Everything a good front desk does. Without getting tired." }}
        className="bg-(--lp-panel)"
      >
        <FeatureGrid
          columns={3}
          items={[
            { icon: <CalendarPlus />, title: { ro: "Programare nouă", en: "New booking" }, body: { ro: "Identifică pacientul (sau îl creează), alege medicul potrivit, propune sloturi în jurul orei dorite, confirmă.", en: "Identifies the patient (or creates them), picks the right doctor, offers slots around the preferred hour, confirms." } },
            { icon: <CalendarClock />, title: { ro: "Reprogramare", en: "Rescheduling" }, body: { ro: "„Nu pot joi” — primește alternative pe loc. Slotul eliberat pleacă spre lista de așteptare.", en: "“I can't do Thursday” — gets alternatives on the spot. The freed slot goes to the waiting list." } },
            { icon: <CalendarX2 />, title: { ro: "Anulare", en: "Cancellation" }, body: { ro: "Anulează politicos, notează motivul, oferă reprogramarea. Medicul află imediat.", en: "Cancels politely, notes the reason, offers to rebook. The doctor knows at once." } },
            { icon: <BellRing />, title: { ro: "Reminder 24 h", en: "24 h reminder" }, body: { ro: "Cu o zi înainte, cu confirmare dintr-un răspuns. Cine nu răspunde primește un telefon.", en: "The day before, confirmed with one reply. Whoever doesn't answer gets a call." } },
            { icon: <ClipboardList />, title: { ro: "Formulare înainte de vizită", en: "Pre-visit forms" }, body: { ro: "Consimțământ GDPR, anamneză, chestionare de specialitate — trimise pe email, completate de acasă.", en: "GDPR consent, intake, specialty questionnaires — sent by e-mail, filled in from home." } },
            { icon: <PhoneForwarded />, title: { ro: "Follow-up după vizită", en: "Post-visit follow-up" }, body: { ro: "Sumarul pe înțelesul pacientului, reminder pentru control, rechemarea pacienților cronici.", en: "A plain-language summary, a check-up reminder, recall of chronic patients." } },
          ]}
        />
      </Section>

      <Section
        id="booking-flow"
        chip={{ number: "04", ro: "Fluxul de programare", en: "The booking flow" }}
        title={{ ro: "Patru replici. O programare corectă.", en: "Four replies. One correct booking." }}
      >
        <StepFlow
          steps={[
            { title: { ro: "Cine ești", en: "Who you are" }, body: { ro: "Pacientul se identifică după numărul de telefon; un pacient nou e creat cu datele minime, restul vin din formular.", en: "The patient is identified by phone number; a new patient is created with minimal data, the rest comes from the form." } },
            { title: { ro: "La cine și pentru ce", en: "With whom and what for" }, body: { ro: "Specialitate, medic, tip de consultație. Prețurile din lista cabinetului, spuse când sunt cerute.", en: "Specialty, doctor, visit type. Prices from the practice's list, quoted when asked." } },
            { title: { ro: "Când", en: "When" }, body: { ro: "Sloturi reale din agendă, în jurul orei preferate (±3 h). Niciodată un loc deja ocupat.", en: "Real slots from the agenda, around the preferred hour (±3 h). Never a slot already taken." } },
            { title: { ro: "Confirmare — și mai departe", en: "Confirmation — and onwards" }, body: { ro: "Mesaj de confirmare, reminder programat, formularele trimise. Recepționera vede totul în inbox.", en: "Confirmation message, reminder scheduled, forms sent. The receptionist sees it all in the inbox." } },
          ]}
          aside={
            <DiagramFrame>
              <JourneyDiagram />
            </DiagramFrame>
          }
        />
      </Section>

      <Section
        id="manual"
        chip={{ number: "05", ro: "Recepția umană", en: "The human front desk" }}
        title={{ ro: "Recepționera ta vede tot. Și intervine când vrea.", en: "Your receptionist sees everything. And steps in whenever she wants." }}
        lead={{ ro: "Asistentul nu înlocuiește oamenii — le ia rutina. Fiecare conversație, fiecare programare propusă și fiecare escaladare ajung într-un singur inbox, cu aprobare dintr-un click.", en: "The assistant doesn't replace people — it takes their routine. Every conversation, proposed booking and escalation lands in one inbox, approved with one click." }}
        className="bg-(--lp-panel)"
      >
        <div className="grid gap-8 md:grid-cols-3">
          <ScreenshotPlaceholder id="reception/inbox" caption={{ ro: "Inbox-ul recepției: conversații live, ce a făcut asistentul, ce așteaptă un om.", en: "The reception inbox: live conversations, what the assistant did, what awaits a human." }} />
          <ScreenshotPlaceholder id="reception/staging" caption={{ ro: "Programări propuse de asistent, în așteptarea confirmării — sau confirmate automat, după regulile tale.", en: "Bookings proposed by the assistant, awaiting confirmation — or auto-confirmed, per your rules." }} />
          <ScreenshotPlaceholder id="schedule/agenda" caption={{ ro: "Agenda pe medic, cu sursele programărilor: telefon, portal, recepție, venit direct.", en: "The per-doctor agenda, with booking sources: phone, portal, front desk, walk-in." }} />
        </div>
        <div className="mt-12">
          <FeatureGrid
            columns={3}
            items={[
              { icon: <Inbox />, title: { ro: "Preia conversația oricând", en: "Take over any conversation" }, body: { ro: "Un click și răspunzi tu în aceeași conversație. Asistentul se retrage până îl chemi înapoi.", en: "One click and you reply in the same thread. The assistant steps back until you call it again." } },
              { icon: <Siren />, title: { ro: "Urgențele ajung la om", en: "Emergencies reach a human" }, body: { ro: "Cuvinte-cheie de triaj configurabile. O urgență e escaladată imediat, cu telefonul redirecționat.", en: "Configurable triage keywords. An emergency is escalated at once, with the call forwarded." } },
              { icon: <TabletSmartphone />, title: { ro: "Kiosk în sala de așteptare", en: "Waiting-room kiosk" }, body: { ro: "Pacientul se prezintă singur pe tabletă, semnează consimțămintele și completează formularele.", en: "The patient checks in on the tablet, signs consents and fills in the forms." } },
            ]}
          />
        </div>
      </Section>

      <Section
        id="patient"
        chip={{ number: "06", ro: "Partea pacientului", en: "The patient's side" }}
        title={{ ro: "Pentru pacient: un număr, un mesaj, gata.", en: "For the patient: one number, one message, done." }}
      >
        <div className="grid items-end gap-8 md:grid-cols-3">
          <ScreenshotPlaceholder id="kiosk/checkin" variant="tablet" caption={{ ro: "Check-in pe kiosk: pacientul confirmă sosirea și semnează ce lipsește.", en: "Kiosk check-in: the patient confirms arrival and signs what's missing." }} />
          <ScreenshotPlaceholder id="f/form" variant="phone" caption={{ ro: "Formular trimis pe link: anamneza completată de acasă, de pe telefon.", en: "A form sent by link: intake filled in from home, on the phone." }} />
          <DiagramFrame>
            <AlwaysDiagram />
          </DiagramFrame>
        </div>
      </Section>

      <Section
        id="compliance"
        chip={{ number: "07", ro: "Conformitate", en: "Compliance" }}
        title={{ ro: "Spune mereu că e asistent. Și o dovedește.", en: "Always says it's an assistant. And proves it." }}
        className="bg-(--lp-panel)"
      >
        <FeatureGrid
          columns={4}
          items={[
            { title: { ro: "Număr dedicat", en: "Dedicated number" }, body: { ro: "Un număr de telefon al cabinetului, pe numele cabinetului.", en: "A phone number of the practice, in the practice's name." } },
            { title: { ro: "Înregistrare anunțată", en: "Recording announced" }, body: { ro: "Apelurile anunță înregistrarea și scopul ei. Consimțământul se notează.", en: "Calls announce recording and its purpose. Consent is recorded." } },
            { title: { ro: "Emailuri în numele cabinetului", en: "E-mails in the practice's name" }, body: { ro: "Confirmările și reamintirile pleacă de la cabinet, prin NeuralMed. Fiecare trimitere rămâne în jurnal.", en: "Confirmations and reminders go out from the practice, through NeuralMed. Every send stays in the log." } },
            { title: { ro: "Jurnal de sesiune", en: "Session log" }, body: { ro: "Fiecare conversație, cu ce a făcut asistentul și de ce, păstrată pentru audit.", en: "Every conversation, with what the assistant did and why, kept for audit." } },
          ]}
        />
      </Section>

      <Section chip={{ number: "08", ro: "Întrebări", en: "Questions" }} title={{ ro: "Întrebări frecvente", en: "Frequently asked" }}>
        <FAQ
          items={[
            { q: { ro: "Ce se întâmplă cu numărul nostru de telefon actual?", en: "What happens to our current phone number?" }, a: { ro: "Îl păstrezi. Fie îl portezi la NeuralMed, fie redirecționezi apelurile nepreluate către numărul asistentului — tu alegi.", en: "You keep it. Either port it to NeuralMed or forward unanswered calls to the assistant's number — your choice." } },
            { q: { ro: "Poate asistentul să confirme singur programările?", en: "Can the assistant confirm bookings on its own?" }, a: { ro: "Da, dacă activezi confirmarea automată. Altfel propune, iar recepția confirmă dintr-un click.", en: "Yes, if you enable auto-confirmation. Otherwise it proposes and reception confirms with one click." } },
            { q: { ro: "Cum gestionează un pacient care descrie o urgență?", en: "How does it handle a patient describing an emergency?" }, a: { ro: "Oprește programarea, îi spune să sune la 112 când e cazul, și escaladează conversația imediat către un om din cabinet.", en: "Stops the booking, tells them to call 112 when appropriate, and escalates the conversation to a human in the practice at once." } },
            { q: { ro: "Ce se întâmplă cu pacienții care nu au email?", en: "What about patients without e-mail?" }, a: { ro: "Recepția AI vorbește la telefon cu oricine. Fișa pacientului fără email e marcată, iar recepția știe că trebuie să-l sune ea pentru confirmări.", en: "The AI front desk talks to anyone on the phone. A patient without e-mail is flagged on the record, so the front desk knows to call them for confirmations." } },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Sună numărul demo. Vezi cum răspunde.", en: "Call the demo number. Hear how it answers." }}
        lead={{ ro: "Sau programează o prezentare și îți configurăm recepția pe agenda ta reală.", en: "Or book a walkthrough and we set reception up on your real agenda." }}
      />
    </MotionRoot>
  );
}
