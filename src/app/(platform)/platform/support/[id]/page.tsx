import Link from "next/link";
import { notFound } from "next/navigation";

import { ReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import {
  GithubIssueButton,
  PlatformSupportThread,
  TicketStatusSelect,
} from "@/components/features/support/PlatformTicketControls";
import { SourceBadge, fmtSupportDate, originOf } from "@/components/features/support/support-display";
import { DEMO_TYPE_LABEL, type DemoType } from "@/features/platform/demoSchema";
import { signedAttachmentUrls } from "@/features/support/server/attachments";
import { githubIssuesConfigured } from "@/features/support/server/github";
import { getTicketForPlatform } from "@/features/support/server/platform";
import { SUPPORT_CATEGORY_LABEL, formatTicketNumber } from "@/features/support/support";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Suport" };

// One sesizare on the platform (#225): the thread, the state, the GitHub
// issue and where it came from. Opening it reads the cabinet's messages.

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">{label}</dt>
      <dd className="break-words font-mono text-xs">{children}</dd>
    </div>
  );
}

export default async function PlatformSupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePlatformCap("support");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const t = await getTicketForPlatform(id);
  if (!t) notFound();
  const number = formatTicketNumber(t.number);
  const canSeeClients = platformCaps(ctx).clients;
  const attachmentUrls = await signedAttachmentUrls(t.messages.flatMap((m) => m.attachments));

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <ReportBreadcrumbTrail labels={[number]} />
      <div className="grid gap-8 p-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section className="grid min-w-0 content-start gap-4">
          <header className="grid gap-2">
            <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
              Sesizarea {number} · {SUPPORT_CATEGORY_LABEL[t.category]}
            </p>
            <h1 className="font-sans text-xl font-semibold">{t.subject}</h1>
          </header>
          <PlatformSupportThread id={t.id} number={t.number} messages={t.messages} unread={t.unread} status={t.status} attachmentUrls={attachmentUrls} />
        </section>

        <aside className="grid content-start gap-6 lg:border-l lg:border-border-muted lg:pl-6" aria-label="Detaliile sesizării">
          <TicketStatusSelect key={t.status} id={t.id} status={t.status} />
          <GithubIssueButton id={t.id} issue={t.githubIssue} configured={githubIssuesConfigured()} />
          <dl className="grid gap-3">
            <Field label="Sursă">
              <SourceBadge t={t} />
            </Field>
            {t.source === "cabinet" ? (
              <Field label="Cabinet">
                {t.practiceId && canSeeClients ? (
                  <Link href={`/platform/clients/${t.practiceId}`} className="text-primary hover:underline">
                    {originOf(t)}
                  </Link>
                ) : (
                  originOf(t)
                )}
              </Field>
            ) : (
              <>
                {t.prospect && (
                  <>
                    <Field label="Cabinet (declarat)">{t.prospect.practiceName}</Field>
                    <Field label="Persoana de contact">{t.prospect.contactName}</Field>
                  </>
                )}
                {t.demoType && <Field label="Tip demo">{DEMO_TYPE_LABEL[t.demoType as DemoType] ?? t.demoType}</Field>}
                {t.accessExpiresAt && <Field label="Acces până la">{fmtSupportDate(t.accessExpiresAt)}</Field>}
                {t.practiceName && <Field label="Cabinetul real">{t.practiceName}</Field>}
              </>
            )}
            <Field label="Trimisă de">
              {t.senderName}
              {t.senderEmail && (
                <a href={`mailto:${t.senderEmail}`} className="block text-primary hover:underline">
                  {t.senderEmail}
                </a>
              )}
            </Field>
            <Field label="Primită">{fmtSupportDate(t.createdAt)}</Field>
            {t.closedAt && <Field label="Închisă">{fmtSupportDate(t.closedAt)}</Field>}
            <Field label="Ecran">{t.pagePath ?? "—"}</Field>
            <Field label="Versiune">{t.appVersion ?? "—"}</Field>
            <Field label="Browser">
              <span className="text-[10px] text-muted-foreground">{t.userAgent ?? "—"}</span>
            </Field>
          </dl>
        </aside>
      </div>
    </main>
  );
}
