"use client";

import Link from "next/link";

import type { AssistantCard } from "@/features/assistant/server/agent";
import { isInAppPath, isNavigateCard, type NavigateCardData } from "@/features/assistant/navigation/cards";
import type { ProposeResult } from "@/features/assistant/server/tools.write";
import { ConfirmCard } from "@/features/assistant/components/ConfirmCard";

// Structured result cards (TASK-102): compact renderers per read tool.
// Unknown/unhandled tools render nothing — the text answer already covers
// them.

const timeRo = (iso: string) =>
  new Date(iso).toLocaleTimeString("ro-RO", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Bucharest",
  });

const dateRo = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", {
    day: "2-digit",
    month: "short",
    timeZone: "Europe/Bucharest",
  });

const money = (cents: number, currency: string) =>
  `${(cents / 100).toLocaleString("ro-RO")} ${currency}`;

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-2 border border-border-muted bg-surface-card p-3">
      <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">
        {title}
      </span>
      {children}
    </div>
  );
}

function ScheduleCard({ data }: { data: { items: { appointmentId: string; startsAt: string; visitTypeName: string; patientName: string | null; status: string }[] } }) {
  if (data.items.length === 0) return null;
  return (
    <Card title="Program">
      <ul className="grid gap-1 text-xs">
        {data.items.map((i) => (
          <li key={i.appointmentId} className="flex justify-between gap-2">
            <span className="tabular-nums text-muted-foreground">
              {dateRo(i.startsAt)} {timeRo(i.startsAt)}
            </span>
            <span className="flex-1 truncate">{i.patientName ?? "—"}</span>
            <span className="text-faint">{i.visitTypeName}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function BillingCard({ data }: { data: { outstandingCents: number; outstandingCount: number; draftCount: number; currency: string } }) {
  return (
    <Card title="Facturi">
      <p className="text-xs">
        <span className="font-medium">{money(data.outstandingCents, data.currency)}</span>{" "}
        neîncasați ({data.outstandingCount} facturi emise) · {data.draftCount} ciorne
      </p>
    </Card>
  );
}

function ListCard({ title, rows }: { title: string; rows: { key: string; left: string; right: string }[] }) {
  if (rows.length === 0) return null;
  return (
    <Card title={title}>
      <ul className="grid gap-1 text-xs">
        {rows.map((r) => (
          <li key={r.key} className="flex justify-between gap-2">
            <span className="flex-1 truncate">{r.left}</span>
            <span className="tabular-nums text-muted-foreground">{r.right}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// The screen the assistant opened, with the way back to where the doctor was.
function NavigateCard({ data }: { data: NavigateCardData }) {
  const back = data.from && isInAppPath(data.from) && data.from !== data.href ? data.from : null;
  return (
    <Card title="Am deschis">
      <div className="flex items-center justify-between gap-3 text-xs">
        <Link href={data.href} className="min-w-0 truncate font-medium text-foreground hover:text-primary">
          {data.label}
        </Link>
        {back && (
          <Link
            href={back}
            className="shrink-0 font-mono text-[11px] uppercase tracking-[0.04em] text-primary hover:underline"
          >
            ← Înapoi
          </Link>
        )}
      </div>
    </Card>
  );
}

// The docs page a help answer came from: the answer cites it, the card
// links it ("Vezi: Documentație › …").
function HelpCard({ title, href, tour }: { title: string; href: string; tour?: boolean }) {
  if (!isInAppPath(href)) return null;
  return (
    <Card title={tour ? "Ghid pe ecran" : "Documentație"}>
      <Link href={href} className="truncate text-xs font-medium text-foreground hover:text-primary">
        {title} →
      </Link>
    </Card>
  );
}

export function ResultCards({ cards }: { cards: AssistantCard[] }) {
  return (
    <div className="grid gap-2">
      {cards.map((card, i) => {
        switch (card.tool) {
          case "getSchedule":
            return <ScheduleCard key={i} data={card.data as Parameters<typeof ScheduleCard>[0]["data"]} />;
          case "getBillingStatus":
            return <BillingCard key={i} data={card.data as Parameters<typeof BillingCard>[0]["data"]} />;
          case "getPendingReviews": {
            const d = card.data as { items: { visitId: string; patientName: string; formName: string }[] };
            return (
              <ListCard
                key={i}
                title="Note de revizuit"
                rows={d.items.map((x) => ({ key: x.visitId, left: x.patientName, right: x.formName }))}
              />
            );
          }
          case "getRecallList": {
            const d = card.data as { items: { patientName: string; monthsAgo: number; lastVisit: string }[] };
            return (
              <ListCard
                key={i}
                title="Restanți la control"
                rows={d.items.map((x) => ({
                  key: x.patientName + x.lastVisit,
                  left: x.patientName,
                  right: `${x.monthsAgo} luni`,
                }))}
              />
            );
          }
          case "getFollowupsDue": {
            const d = card.data as { items: { followupId: string; patientName: string; status: string; scheduledAt: string }[] };
            return (
              <ListCard
                key={i}
                title="Follow-up-uri"
                rows={d.items.map((x) => ({
                  key: x.followupId,
                  left: x.patientName,
                  right: `${x.status} · ${dateRo(x.scheduledAt)}`,
                }))}
              />
            );
          }
          case "readHelpPage": {
            const d = card.data as { kind?: string; title?: string; docsHref?: string };
            return d.kind === "page" && d.title && d.docsHref ? <HelpCard key={i} title={d.title} href={d.docsHref} /> : null;
          }
          case "showHelpTour": {
            const d = card.data as { kind?: string; title?: string; docsHref?: string };
            return d.kind === "tour" && d.title && d.docsHref ? <HelpCard key={i} title={d.title} href={d.docsHref} tour /> : null;
          }
          case "openScreen":
            return isNavigateCard(card) ? <NavigateCard key={i} data={card.data} /> : null;
          case "proposeBooking":
          case "proposeReschedule":
          case "proposeCancellation":
          case "proposeFollowupMessage": {
            const d = card.data as ProposeResult;
            return d.ok ? <ConfirmCard key={i} proposal={d.proposal} /> : null;
          }
          default:
            return null; // patient summaries etc. live in the text answer
        }
      })}
    </div>
  );
}
