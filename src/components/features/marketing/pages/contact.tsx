"use client";

import * as React from "react";
import { CalendarCheck, Mail, MessageCircle } from "lucide-react";

import { DemoRequestForm } from "@/components/features/platform/DemoRequestForm";
import { Bi } from "@/components/features/landing/primitives";
import { MotionRoot } from "../motion";
import { NewsletterForm } from "../NewsletterForm";
import { BODY, CAPTION, FAQ, H3, PageHero, Section, SMALL } from "../primitives";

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
      <span className="flex h-10 w-10 items-center justify-center bg-(--lp-primary) text-white [&_svg]:size-4">
        {icon}
      </span>
      <span className={H3}>
        <Bi {...title} />
      </span>
      <span className={`${SMALL} text-(--lp-soft)`}>
        <Bi {...body} />
      </span>
      <span className="mt-auto font-mono text-xs uppercase tracking-[0.04em] text-(--lp-primary) transition-transform group-hover:translate-x-1">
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
        title={{ ro: "Hai să vorbim.", en: "Let's talk." }}
        lead={{
          ro: "O demonstrație pe formularele tale, o întrebare despre prețuri sau doar noutățile lunare — alege ce ai nevoie. Răspundem în aceeași zi lucrătoare.",
          en: "A demo on your own forms, a pricing question or just the monthly news — pick what you need. We reply the same business day.",
        }}
      />

      <Section className="pt-0">
        <div className="grid gap-6 md:grid-cols-3">
          <IntentCard href="#demo" icon={<CalendarCheck />} title={{ ro: "Programează o demonstrație", en: "Book a demo" }} body={{ ro: "30 de minute, pe un caz real de-al tău. Fără obligații.", en: "30 minutes, on one of your real cases. No strings." }} />
          <IntentCard href="#talk" icon={<MessageCircle />} title={{ ro: "Vânzări și suport", en: "Sales and support" }} body={{ ro: "Întrebări despre planuri, migrare, integrare. Email sau WhatsApp.", en: "Questions about plans, migration, integration. Email or WhatsApp." }} />
          <IntentCard href="#newsletter" icon={<Mail />} title={{ ro: "Newsletter", en: "Newsletter" }} body={{ ro: "Ce am lansat luna asta, într-un singur email.", en: "What we shipped this month, in one email." }} />
        </div>
      </Section>

      <Section id="demo" chip={{ number: "02", ro: "Demonstrație", en: "Demo" }} title={{ ro: "Programează o demonstrație", en: "Book a demo" }} className="bg-(--lp-panel) scroll-mt-20">
        <div className="grid gap-12 lg:grid-cols-[1.2fr_1fr]">
          <div data-rv className="border border-(--lp-hairline) bg-(--lp-surface) p-7">
            <DemoRequestForm />
          </div>
          <aside className="grid content-start gap-8">
            <div data-rv>
              <div className={CAPTION}><Bi ro="Ce se întâmplă după" en="What happens next" /></div>
              <ol className={`${SMALL} mt-3 grid gap-2 text-(--lp-soft)`}>
                <li>1 · <Bi ro="Confirmăm ora pe email, în aceeași zi lucrătoare." en="We confirm the time by email, the same business day." /></li>
                <li>2 · <Bi ro="Ne trimiți (opțional) un formular pe care îl folosești." en="You send us (optionally) a form you use." /></li>
                <li>3 · <Bi ro="30 de minute online: recepția, scribul și asistentul, pe cazul tău." en="30 minutes online: reception, the scribe and the assistant, on your case." /></li>
              </ol>
            </div>
            <div id="talk" data-rv className="scroll-mt-24">
              <div className={CAPTION}><Bi ro="Direct" en="Direct" /></div>
              <p className={`${BODY} mt-3 text-(--lp-ink)`}>
                <a href="mailto:contact@neuralmed.ro" className="underline underline-offset-4">contact@neuralmed.ro</a>
              </p>
              <p className={`${SMALL} text-(--lp-soft)`}>
                <Bi ro="WhatsApp: scrie-ne pe numărul cabinetului demo — răspunde asistentul, preia un om." en="WhatsApp: message the demo practice number — the assistant answers, a human takes over." />
              </p>
            </div>
            <div data-rv>
              <div className={CAPTION}><Bi ro="Date" en="Data" /></div>
              <p className={`${SMALL} mt-3 text-(--lp-faint)`}>
                <Bi
                  ro="Datele din formular sunt folosite exclusiv pentru programarea demonstrației (interes legitim). Poți cere oricând ștergerea la contact@neuralmed.ro."
                  en="Form data is used solely to schedule the demo (legitimate interest). You can request deletion any time at contact@neuralmed.ro."
                />
              </p>
            </div>
          </aside>
        </div>
      </Section>

      <Section id="newsletter" chip={{ number: "03", ro: "Newsletter", en: "Newsletter" }} title={{ ro: "Un email pe lună. Ce am lansat, ce urmează.", en: "One email a month. What we shipped, what's next." }} className="scroll-mt-20">
        <div className="max-w-130" data-rv>
          <NewsletterForm />
        </div>
      </Section>

      <Section chip={{ number: "04", ro: "Întrebări", en: "Questions" }} title={{ ro: "Înainte să ne scrii", en: "Before you write" }} className="bg-(--lp-panel)">
        <FAQ
          items={[
            { q: { ro: "Faceți și instalare la sediu?", en: "Do you do on-site setup?" }, a: { ro: "Nu e nevoie — totul rulează în browser. Pentru clinici facem onboarding-ul online, cu echipa ta, în una sau două sesiuni.", en: "No need — everything runs in the browser. For clinics we run onboarding online, with your team, in one or two sessions." } },
            { q: { ro: "Sunteți autorizați să prelucrăm date medicale?", en: "Are you authorised to process medical data?" }, a: { ro: "Da. Semnăm un acord de prelucrare a datelor (DPA) cu fiecare cabinet, datele stau în UE, iar accesul e separat pe cabinet.", en: "Yes. We sign a data-processing agreement (DPA) with every practice, data stays in the EU, and access is isolated per practice." } },
            { q: { ro: "Cât durează un răspuns?", en: "How long until a reply?" }, a: { ro: "În aceeași zi lucrătoare, de obicei în câteva ore.", en: "The same business day, usually within a few hours." } },
          ]}
        />
      </Section>
    </MotionRoot>
  );
}
