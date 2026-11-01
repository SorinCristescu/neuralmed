"use client";

import * as React from "react";
import { CalendarCheck, Mail, MessageCircle } from "lucide-react";

import { DemoRequestForm } from "@/components/features/platform/DemoRequestForm";
import { Bi } from "@/components/features/landing/primitives";
import { MotionRoot } from "../motion";
import { NewsletterForm } from "../NewsletterForm";
import { BODY, FAQ, H3, LABEL, PageHero, Section, SMALL } from "../primitives";

// Contact: three intents (demo, talk, newsletter), one short form, no wall
// of fields. The demo form reuses the existing server action + flood guard.

function IntentCard({
  href,
  icon,
  title,
  body,
}: {
  href: string;
  icon: React.ReactNode;
  title: { ro: string; en: string };
  body: { ro: string; en: string };
}) {
  return (
    <a
      href={href}
      data-rv
      className="group relative flex flex-col gap-4 border border-(--lp-hairline) bg-(--lp-surface) p-7 transition-colors hover:border-(--lp-primary) hover:bg-(--lp-panel)"
    >
      <span className={`${H3} flex items-start gap-3`}>
        <span aria-hidden className="mt-0.5 shrink-0 text-(--lp-primary) [&_svg]:size-5">
          {icon}
        </span>
        <Bi {...title} />
      </span>
      <span className={`${SMALL} text-(--lp-soft)`}>
        <Bi {...body} />
      </span>
      <span aria-hidden className="mt-auto font-mono text-xs uppercase tracking-[0.04em] text-(--lp-primary) transition-transform group-hover:translate-x-1">
        →
      </span>
    </a>
  );
}

export function ContactPage() {
  return (
    <MotionRoot>
      <PageHero
        center
        chip={{ number: "01", ro: "Contact", en: "Contact" }}
        title={{ ro: "Să stăm de vorbă.", en: "Let's talk." }}
        lead={{
          ro: "Acces la un cabinet demo, o demonstrație cu echipa, o întrebare despre prețuri sau doar noutățile lunare: alegeți ce vă trebuie. Răspundem în aceeași zi lucrătoare.",
          en: "Access to a demo practice, a demo with the team, a pricing question or just the monthly news — pick what you need. We reply the same business day.",
        }}
      />

      <Section className="pt-0">
        <div className="grid gap-6 md:grid-cols-3">
          <IntentCard href="#demo" icon={<CalendarCheck />} title={{ ro: "Programați o demonstrație", en: "Book a demo" }} body={{ ro: "Acces la un cabinet demo, pentru oricine. La cerere, o oră online sau, în București, la cabinetul dumneavoastră.", en: "Access to a demo practice, for anyone. On request, one hour online or, in Bucharest, at your practice." }} />
          <IntentCard href="#talk" icon={<MessageCircle />} title={{ ro: "Vânzări și suport", en: "Sales and support" }} body={{ ro: "Întrebări despre planuri, prețuri sau pornire. Scrieți-ne la office@neuralmed.io.", en: "Questions about plans, pricing or getting started. Write to office@neuralmed.io." }} />
          <IntentCard href="#newsletter" icon={<Mail />} title={{ ro: "Newsletter", en: "Newsletter" }} body={{ ro: "Ce am lansat luna aceasta, într-un singur e-mail.", en: "What we shipped this month, in one email." }} />
        </div>
      </Section>

      <Section id="demo" chip={{ number: "02", ro: "Demonstrație", en: "Demo" }} title={{ ro: "Programați o demonstrație", en: "Book a demo" }} className="bg-(--lp-panel) scroll-mt-20">
        <div className="grid gap-12 lg:grid-cols-[1.2fr_1fr]">
          <div data-rv className="border border-(--lp-hairline) bg-(--lp-surface) p-7">
            <DemoRequestForm />
          </div>
          <aside className="grid content-start gap-8">
            <div data-rv>
              <div className={LABEL}><Bi ro="Ce primiți" en="What you get" /></div>
              <ul className={`${SMALL} mt-3 grid gap-2 text-(--lp-soft)`}>
                <li>
                  <span className="text-(--lp-ink)"><Bi ro="Doar linkul de acces" en="Access link only" /></span>{" · "}
                  <Bi ro="un link pe e-mail către un cabinet demo, cu pacienți și programări fictive. Îl explorați singur, când doriți." en="an email link to a demo practice with sample patients and appointments. Explore it on your own, any time." />
                </li>
                <li>
                  <span className="text-(--lp-ink)"><Bi ro="Online" en="Online" /></span>{" · "}
                  <Bi ro="linkul de acces, plus o oră pe video-call cu cineva din echipă. Alegeți zilele și intervalele orare." en="the access link, plus one hour on a video call with someone from the team. You pick the days and time slots." />
                </li>
                <li>
                  <span className="text-(--lp-ink)"><Bi ro="La cabinet" en="At your practice" /></span>{" · "}
                  <Bi ro="linkul de acces, plus o vizită la cabinetul dumneavoastră. Deocamdată doar în București; din alte orașe, alegeți varianta online." en="the access link, plus a visit to your practice. Bucharest only for now; from other cities, pick online." />
                </li>
              </ul>
            </div>
            <div data-rv>
              <div className={LABEL}><Bi ro="Ce se întâmplă după" en="What happens next" /></div>
              <ol className={`${SMALL} mt-3 grid gap-2 text-(--lp-soft)`}>
                <li>1 · <Bi ro="Vă trimitem pe e-mail linkul de acces la cabinetul demo." en="We e-mail you the demo-practice access link." /></li>
                <li>2 · <Bi ro="Online sau la cabinet: confirmăm pe e-mail ziua și ora, în aceeași zi lucrătoare. Pentru varianta online, trimitem și linkul de apel video." en="Online or at your practice: we confirm the day and time by email, the same business day. For online, we also send the call link." /></li>
                <li>3 · <Bi ro="Vă arătăm Scrib AI, asistentul, aplicația pacientului și recepția. Online, durează o oră. Dacă ne trimiteți dinainte un formular al cabinetului, îl vedeți completat de Scrib AI." en="We show you Scrib AI, the assistant, the patient app and the reception. Online, it takes one hour. Send us one of your forms beforehand and watch Scrib AI fill it in." /></li>
              </ol>
            </div>
            <div id="talk" data-rv className="scroll-mt-24">
              <div className={LABEL}><Bi ro="Direct" en="Direct" /></div>
              <p className={`${BODY} mt-3 text-(--lp-ink)`}>
                <a href="mailto:office@neuralmed.io" className="underline underline-offset-4">office@neuralmed.io</a>
              </p>
            </div>
            <div data-rv>
              <div className={LABEL}><Bi ro="Date" en="Data" /></div>
              <p className={`${SMALL} mt-3 text-(--lp-muted)`}>
                <Bi
                  ro="Datele din formular sunt folosite exclusiv pentru a vă trimite accesul la demo și pentru a programa demonstrația (interes legitim). Puteți cere oricând ștergerea lor la office@neuralmed.io."
                  en="Form data is used solely to send you demo access and to schedule the demo (legitimate interest). You can request deletion any time at office@neuralmed.io."
                />
              </p>
            </div>
          </aside>
        </div>
      </Section>

      <Section id="newsletter" chip={{ number: "03", ro: "Newsletter", en: "Newsletter" }} title={{ ro: "Un e-mail pe lună. Ce am lansat și ce urmează.", en: "One email a month. What we shipped, what's next." }} className="scroll-mt-20">
        <div className="max-w-130" data-rv>
          <NewsletterForm />
        </div>
      </Section>

      <Section chip={{ number: "04", ro: "Întrebări", en: "Questions" }} title={{ ro: "Înainte să ne scrieți", en: "Before you write" }} className="bg-(--lp-panel)">
        <FAQ
          items={[
            { q: { ro: "Puteți veni la cabinet pentru demonstrație?", en: "Can you come to my practice for the demo?" }, a: { ro: "Da, deocamdată doar în București. Din alte orașe, demonstrația este online, pe video-call. În ambele cazuri primiți și linkul de acces la cabinetul demo.", en: "Yes, in Bucharest only for now. From other cities, the demo is online, on a video call. Either way you also get the demo-practice access link." } },
            { q: { ro: "Faceți și instalare la sediu?", en: "Do you do on-site setup?" }, a: { ro: "Nu este nevoie: NeuralMed rulează în browser. Pentru verificările CNAS instalați agentul NeuralMed pe un calculator din cabinet, iar tableta din recepție o asociați cu un cod.", en: "No need: NeuralMed runs in the browser. For CNAS checks you install the NeuralMed agent on a practice computer, and you pair the reception tablet with a code." } },
            { q: { ro: "Cine răspunde de datele pacienților?", en: "Who is responsible for patient data?" }, a: { ro: "Cabinetul rămâne operatorul datelor; NeuralMed le prelucrează în numele cabinetului. Datele sunt stocate în UE, cu acces separat pentru fiecare cabinet. Contractul de prelucrare a datelor (DPA) se discută înainte de abonare.", en: "The practice remains the data controller; NeuralMed processes the data on the practice's behalf. Data is stored in the EU, with access isolated per practice. The data-processing agreement (DPA) is discussed before you subscribe." } },
            { q: { ro: "Cât durează un răspuns?", en: "How long until a reply?" }, a: { ro: "În aceeași zi lucrătoare, de obicei în câteva ore.", en: "The same business day, usually within a few hours." } },
          ]}
        />
      </Section>
    </MotionRoot>
  );
}
