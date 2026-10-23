import { Workbook } from "exceljs";
import { NextResponse } from "next/server";

import { CHANNEL_LABEL_RO, type AppointmentChannel } from "@/components/features/schedule/calendar/types";
import { canClinical, canManage, canOpen, isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";
import {
  clinicalActivity,
  extractionQuality,
  prescriptionsReport,
  recallReport,
  type Period,
} from "@/features/reports/server/reports";
import {
  schedulingReport,
  teamActivityReport,
  utilizationReport,
} from "@/features/reports/server/operational";
import { collectionsReport, revenueReport } from "@/features/reports/server/financial";
import { accessLogReport, consentsReport } from "@/features/reports/server/compliance";

// Report exports (TASK-069/070): xlsx via exceljs, CSV where the spec says
// CSV (team activity, access log). One route, one role matrix — the same
// scoping rules as the overview action, re-checked here because downloads
// are directly addressable.

function currentMonth(): Period {
  const now = new Date();
  return {
    fromIso: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(),
    toIso: now.toISOString(),
  };
}

const money = (cents: number) => cents / 100;

async function buildXlsx(
  sheetName: string,
  header: string[],
  rows: (string | number | null)[][],
): Promise<Buffer> {
  const wb = new Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(header).font = { bold: true };
  for (const row of rows) ws.addRow(row);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function csv(header: string[], rows: (string | number | null)[][]): string {
  const esc = (v: string | number | null) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}

type Export =
  | { kind: "xlsx"; name: string; buffer: Buffer }
  | { kind: "csv"; name: string; text: string };

async function buildExport(
  key: string,
  ctx: PracticeContext,
): Promise<Export | "forbidden" | null> {
  const physician = isPhysician(ctx);
  const admin = canManage(ctx);
  const staff = canClinical(ctx) || admin;
  const period = currentMonth();

  switch (key) {
    // --- clinical (physician-own ONLY; admin alone is refused) --------------
    case "clinical-activity": {
      if (!physician) return "forbidden";
      const a = await clinicalActivity(ctx, period);
      return {
        kind: "xlsx",
        name: "activitate-clinica.xlsx",
        buffer: await buildXlsx(
          "Activitate",
          ["Indicator", "Valoare"],
          [
            ["Vizite totale", a.totalVisits],
            ["Vizite confirmate", a.confirmedVisits],
            ["Note manuale", a.manualVisits],
            ["Timp mediu documentare (min)", a.avgDocumentationMin],
            ...a.byVisitType.map((t): (string | number | null)[] => [
              `Tip: ${t.visitTypeName}`,
              t.visits,
            ]),
          ],
        ),
      };
    }
    case "recall": {
      if (!physician) return "forbidden";
      const rows = await recallReport(ctx, 6);
      return {
        kind: "xlsx",
        name: "pacienti-recall.xlsx",
        buffer: await buildXlsx(
          "Recall",
          ["Pacient", "Ultima vizită", "Luni"],
          rows.map((r) => [r.patientName, r.lastVisit.slice(0, 10), r.monthsAgo]),
        ),
      };
    }
    case "prescriptions": {
      if (!physician) return "forbidden";
      const rows = await prescriptionsReport(ctx, period);
      return {
        kind: "xlsx",
        name: "retete.xlsx",
        buffer: await buildXlsx(
          "Rețete",
          ["Data", "Pacient", "Medicamente", "Linii"],
          rows.map((r) => [r.date.slice(0, 10), r.patientName, r.drugs, r.lineCount]),
        ),
      };
    }
    case "extraction-quality": {
      if (!physician) return "forbidden";
      const q = await extractionQuality(ctx, period);
      return {
        kind: "xlsx",
        name: "calitate-extractie.xlsx",
        buffer: await buildXlsx(
          "Calitate AI",
          ["Indicator", "Valoare"],
          [
            ["Schițe evaluate", q.drafts],
            ["% neschimbate", q.unchangedPct],
            ["% editate ușor", q.lightlyEditedPct],
            ["% editate semnificativ", q.significantlyEditedPct],
          ],
        ),
      };
    }
    // --- operational --------------------------------------------------------
    case "scheduling": {
      if (!staff) return "forbidden";
      const s = await schedulingReport(ctx, period);
      return {
        kind: "xlsx",
        name: "programari.xlsx",
        buffer: await buildXlsx(
          "Programări",
          ["Indicator", "Valoare"],
          [
            ["Total", s.total],
            ["Neprezentări", s.noShow],
            ["Rată neprezentare %", s.noShowRatePct],
            ["Anulate", s.cancelled],
            ...s.byChannel.map((c): (string | number | null)[] => [
              `Canal: ${CHANNEL_LABEL_RO[c.channel as AppointmentChannel] ?? c.channel}`,
              c.count,
            ]),
          ],
        ),
      };
    }
    case "utilization": {
      if (!staff) return "forbidden";
      const rows = await utilizationReport(ctx, period);
      return {
        kind: "xlsx",
        name: "utilizare-calendar.xlsx",
        buffer: await buildXlsx(
          "Utilizare",
          ["Medic", "Specialitate", "Programări", "Ore ocupate"],
          rows.map((r) => [r.physicianName, r.specialty, r.appointments, r.bookedHours]),
        ),
      };
    }
    case "team-activity": {
      if (!admin) return "forbidden";
      const rows = await teamActivityReport(ctx, period);
      return {
        kind: "csv",
        name: "activitate-echipa.csv",
        text: csv(
          ["Data", "Membru", "Acțiune", "Resursă"],
          rows.map((r) => [r.at, r.memberName, r.action, r.resourceTable]),
        ),
      };
    }
    // --- financial ----------------------------------------------------------
    case "revenue": {
      if (!admin && !physician) return "forbidden";
      const r = await revenueReport(
        ctx,
        { isAdmin: admin, physicianId: ctx.memberId },
        period,
      );
      return {
        kind: "xlsx",
        name: "venituri.xlsx",
        buffer: await buildXlsx(
          "Venituri",
          ["Luna/Serviciu", "Emis (RON)", "Încasat (RON)"],
          [
            ...r.byMonth.map((m): (string | number | null)[] => [
              m.month,
              money(m.issuedCents),
              money(m.paidCents),
            ]),
            ...r.byService.map((s): (string | number | null)[] => [
              `Serviciu: ${s.service}`,
              money(s.cents),
              null,
            ]),
          ],
        ),
      };
    }
    case "collections": {
      if (!admin && !physician) return "forbidden";
      const c = await collectionsReport(
        ctx,
        { isAdmin: admin, physicianId: ctx.memberId },
        period,
      );
      return {
        kind: "xlsx",
        name: "incasari.xlsx",
        buffer: await buildXlsx(
          "Încasări",
          ["Indicator", "Valoare"],
          [
            ["Ciorne", c.draft],
            ["Emise", c.issued],
            ["Plătite", c.paid],
            ["Anulate", c.voided],
            ["De încasat (RON)", money(c.outstandingCents)],
          ],
        ),
      };
    }
    // --- compliance ---------------------------------------------------------
    case "access-log": {
      if (!admin && !physician) return "forbidden";
      const rows = await accessLogReport(
        ctx,
        { isAdmin: admin, physicianId: ctx.memberId },
        period,
      );
      return {
        kind: "csv",
        name: "jurnal-acces.csv",
        text: csv(
          ["Data", "Actor", "Acțiune", "Resursă", "Pacient (id)"],
          rows.map((r) => [r.at, r.actor, r.action, r.resourceTable, r.patientId]),
        ),
      };
    }
    case "consents": {
      if (!admin) return "forbidden";
      const rows = await consentsReport(ctx);
      return {
        kind: "xlsx",
        name: "consimtaminte.xlsx",
        buffer: await buildXlsx(
          "Consimțăminte",
          ["Pacient", "Tip", "Acordat", "Revocat"],
          rows.map((r) => [
            r.patientName,
            r.kind,
            r.grantedAt.slice(0, 10),
            r.revokedAt?.slice(0, 10) ?? null,
          ]),
        ),
      };
    }
    default:
      return null;
  }
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  const ctx = await getPracticeContext().catch(() => null);
  // Same rule as the Rapoarte page (canOpen).
  if (!ctx || !canOpen(ctx, "reports")) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const result = await buildExport(key, ctx);
  if (result === null) return NextResponse.json({ error: "unknown report" }, { status: 404 });
  if (result === "forbidden") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  if (result.kind === "csv") {
    return new Response(result.text, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.name}"`,
        "Cache-Control": "private, no-store",
      },
    });
  }
  return new Response(new Uint8Array(result.buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${result.name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
