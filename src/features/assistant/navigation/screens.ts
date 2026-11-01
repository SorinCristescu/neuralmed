import { z } from "zod";

import { dayParam } from "@/components/features/schedule/calendar/helpers";
import { canClinical, canOpen, type AppPage, type MemberCaps } from "@/lib/auth/capabilities";
import { ACCOUNT_TABS, PATIENT_TABS, PROFILE_TABS, RECEPTION_TABS, REPORT_TABS, tabKeys } from "@/lib/nav/tabs";

// The screen registry (docs/plans/asistent-ghid-si-navigare.md, A): the only
// places the assistant may take the doctor. The model names a screen id and
// its params; the href is ALWAYS built here, never taken from the model, and
// the records a link points at come back in `records` so the server re-checks
// them against the doctor's RLS before navigating. Pure: unit-tested.

const uuid = z.uuid();
const tabOf = <T extends Record<string, string>>(tabs: T) => z.enum(tabKeys(tabs) as [string, ...string[]]);
// A docs slug is path segments of lowercase words: nothing that climbs out
// of /documentatie or leaves the app.
const docSlug = z.string().regex(/^[a-z0-9-]+(\/[a-z0-9-]+)*$/);

export type ScreenTarget = {
  href: string;
  /** Where the doctor lands, for "Am deschis «…»". */
  label: string;
  /** What the link points at, for the server to re-check. */
  records: { patientId?: string; visitId?: string; appointmentId?: string; formId?: string; docSlug?: string };
};

type Screen<P extends z.ZodType> = {
  /** The page gate (canOpen); null: every member opens it. */
  page: AppPage | null;
  /** Also needs a clinical role: Datele clinice, not just the page. */
  clinical?: boolean;
  params: P;
  build: (p: z.infer<P>) => ScreenTarget;
  /** For the tool description. */
  about: string;
};

const screen = <P extends z.ZodType>(s: Screen<P>) => s;

const withTab = (path: string, tab: string | undefined) => (tab ? `${path}?tab=${tab}` : path);
const crumb = (base: string, tabs: Record<string, string>, tab: string | undefined) =>
  tab ? `${base} › ${tabs[tab]}` : base;

const SCREENS = {
  dashboard: screen({
    page: "today",
    params: z.object({}),
    build: () => ({ href: "/dashboard", label: "Azi", records: {} }),
    about: "Azi: programările zilei; medicul vede și schițele de revizuit, recepția formularele de completat.",
  }),
  appointments: screen({
    page: "appointments",
    params: z.object({
      date: z.string().refine((d) => dayParam(d) !== null).optional(),
      appointmentId: uuid.optional(),
    }),
    build: ({ date, appointmentId }) => {
      const q = new URLSearchParams();
      if (date) q.set("view", "day");
      if (date) q.set("date", date);
      if (appointmentId) q.set("appointment", appointmentId);
      const search = q.toString();
      return {
        href: `/appointments${search ? `?${search}` : ""}`,
        label: appointmentId ? "Programări › Programarea" : "Programări",
        records: appointmentId ? { appointmentId } : {},
      };
    },
    about: "Calendarul. date (AAAA-LL-ZZ) îl deschide pe acea zi; appointmentId deschide și programarea.",
  }),
  patients: screen({
    page: "patients",
    params: z.object({ q: z.string().trim().min(1).max(80).optional() }),
    build: ({ q }) => ({
      href: q ? `/patients?${new URLSearchParams({ q })}` : "/patients",
      label: "Pacienți",
      records: {},
    }),
    about: "Lista pacienților; q caută după nume.",
  }),
  patient: screen({
    page: "patients",
    params: z.object({ patientId: uuid, tab: tabOf(PATIENT_TABS).optional() }),
    build: ({ patientId, tab }) => ({
      href: withTab(`/patients/${patientId}`, tab),
      label: crumb("Fișa pacientului", PATIENT_TABS, tab),
      records: { patientId },
    }),
    about: `Fișa unui pacient (patientId din findPatientForNavigation). tab: ${tabKeys(PATIENT_TABS).join(", ")}.`,
  }),
  visit: screen({
    page: "patients",
    clinical: true,
    params: z.object({ visitId: uuid }),
    build: ({ visitId }) => ({ href: `/visits/${visitId}`, label: "Consultația", records: { visitId } }),
    about: "O consultație, deschisă în fișa pacientului.",
  }),
  forms: screen({
    page: "forms",
    params: z.object({}),
    build: () => ({ href: "/forms", label: "Formulare", records: {} }),
    about: "Formularele cabinetului.",
  }),
  form: screen({
    page: "forms",
    params: z.object({ formId: uuid }),
    build: ({ formId }) => ({ href: `/forms/${formId}`, label: "Formularul", records: { formId } }),
    about: "Un formular al cabinetului.",
  }),
  medications: screen({
    page: "medications",
    params: z.object({}),
    build: () => ({ href: "/medications", label: "Medicamente", records: {} }),
    about: "Nomenclatorul de medicamente.",
  }),
  reports: screen({
    page: "reports",
    params: z.object({ tab: tabOf(REPORT_TABS).optional() }),
    build: ({ tab }) => ({ href: withTab("/reports", tab), label: crumb("Rapoarte", REPORT_TABS, tab), records: {} }),
    about: `Rapoartele. tab: ${tabKeys(REPORT_TABS).join(", ")}.`,
  }),
  account: screen({
    page: "organization",
    params: z.object({ tab: tabOf(ACCOUNT_TABS).optional(), sectiune: tabOf(RECEPTION_TABS).optional() }),
    build: ({ tab, sectiune }) =>
      tab === "receptie" && sectiune
        ? {
            href: `/account?tab=receptie&sectiune=${sectiune}`,
            label: `${crumb("Organizație", ACCOUNT_TABS, tab)} › ${RECEPTION_TABS[sectiune as keyof typeof RECEPTION_TABS]}`,
            records: {},
          }
        : { href: withTab("/account", tab), label: crumb("Organizație", ACCOUNT_TABS, tab), records: {} },
    about: `Organizația (doar administratorul). tab: ${tabKeys(ACCOUNT_TABS).join(", ")}; CNAS = cnas. Cu tab receptie, sectiune: ${tabKeys(RECEPTION_TABS).join(", ")}.`,
  }),
  profile: screen({
    page: null,
    params: z.object({ tab: tabOf(PROFILE_TABS).optional() }),
    build: ({ tab }) => ({ href: withTab("/profile", tab), label: crumb("Profil", PROFILE_TABS, tab), records: {} }),
    about: `Profilul medicului. tab: ${tabKeys(PROFILE_TABS).join(", ")}.`,
  }),
  notifications: screen({
    page: null,
    params: z.object({}),
    build: () => ({ href: "/notifications", label: "Notificări", records: {} }),
    about: "Notificările.",
  }),
  documentatie: screen({
    page: null,
    params: z.object({ slug: docSlug }),
    build: ({ slug }) => ({ href: `/documentatie/${slug}`, label: "Documentație", records: { docSlug: slug } }),
    about: "O pagină din Documentație (slug din searchHelp).",
  }),
} as const;

export type ScreenId = keyof typeof SCREENS;
export const SCREEN_IDS = Object.keys(SCREENS) as ScreenId[];

/** One line per screen, for the openScreen tool description. */
export const SCREEN_CATALOG = SCREEN_IDS.map((id) => `${id}: ${SCREENS[id].about}`).join("\n");

export type ResolveResult = { ok: true; target: ScreenTarget } | { ok: false; error: string };

export function resolveScreen(caps: MemberCaps, id: string, params: unknown): ResolveResult {
  if (!Object.hasOwn(SCREENS, id)) {
    return { ok: false, error: `Ecran necunoscut: ${id}. Ecrane permise: ${SCREEN_IDS.join(", ")}.` };
  }
  const s = SCREENS[id as ScreenId] as Screen<z.ZodType>;
  if ((s.page && !canOpen(caps, s.page)) || (s.clinical && !canClinical(caps))) {
    return { ok: false, error: `Rolul dumneavoastră nu are acces la ecranul ${id}.` };
  }
  const parsed = s.params.safeParse(params ?? {});
  if (!parsed.success) {
    return { ok: false, error: `Parametri invalizi pentru ${id}: ${parsed.error.issues[0]?.message ?? "invalid"}.` };
  }
  return { ok: true, target: s.build(parsed.data) };
}
