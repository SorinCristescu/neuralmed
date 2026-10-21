import { createHash, randomBytes, randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";

// node --env-file-if-exists=.env.local --import tsx scripts/docs/prepare-cabinet.ts [--retire]
//
// Puts the Documentație capture user's personal demo cabinet into the extra
// states some screenshots need (docs/plans/documentatie-capturi.md). The
// demo seed (src/lib/demo/seed.ts) builds a normal working day; these are the
// states a normal day does not have:
//
//   1. Sofia Pârvu: one lab value back to draft ("Confirmă valoarea") and her
//      recording consent revoked (Consimțăminte: "Lipsă" + "Colectează").
//   2. Adela Roman: her recording consent revoked too.
//   3. Elena Dobre (assistant) is an administrator, so she has Azi; three of
//      today's appointments owe forms ("Formulare de completat"), computed
//      by the app's own rule table (features/onboarding/rules.ts).
//   4. A published "Scrisoare medicală (Anexa 43)" form, adopted from the
//      platform library: Emite document shows the form step.
//   5. One archived form (Formulare › Arhivate).
//   6. Two library updates on Formulare: a normal one and a mandated one.
//   7. Reception AI configured and live (fake numbers), forwarding codes shown.
//   8. One active tablet, "Tabletă recepție".
//   9. Plan Professional with a fake Stripe subscription id (no Stripe call).
//
// --retire retires the cabinet exactly like "Resetează acum"
// (retireDemoCabinet in src/lib/demo/cabinet.ts); the next visit seeds a
// fresh one. Run this script again after that first visit.
//
// Safety:
//   - refuses, before any connection, unless every DATABASE_URL_* points at
//     the demo Supabase project and none at production;
//   - touches only rows of the capture user's cabinet, with one exception:
//     the "mandated" flag and change note of ONE platform library row
//     (consent_gdpr_health_data) — the flag lives only there. It shows only to
//     a fork that has not seen the row's version, i.e. to this cabinet's;
//   - idempotent: a re-run changes nothing, and restores what a capture
//     session undid (a confirmed value, a merged update, a revoked tablet…);
//   - tier2 is written only inside the practice context (the same
//     set_config transaction as runWithPracticeContext, which cannot be
//     imported here: its module graph is server-only). No audit rows.

// Same values as scripts/docs/seed-platform.ts / scripts/demo/setup.ts.
const DEMO_REF = "pbwtfqwztsqeqxikpgge";
const PROD_REFS = ["tckhftermzbfttpnyxhx"];

const CAPTURE_USER = "user_3Kzaw4JQurTZDWNJFM3LY7UUbs3";
const OWNER_KEY = `staff:${CAPTURE_USER}`;

const LAB_PATIENT = "Sofia Pârvu";
const LAB_TEST = "Feritină";
const CONSENT_PATIENTS = ["Sofia Pârvu", "Adela Roman"];
const CONSENT_KIND = "audio_recording";
const DOCUMENT_FORM_KEY = "doc_medical_letter"; // Scrisoare medicală (Anexa 43)
// Not the cabinet's specialty, so archiving it hides nothing the shots use.
const ARCHIVED_FORM_KEY = "pediatrie_clinical_note";
// The only follow-up form in the library: published, so the follow-up dialog
// after a confirmed note lists it.
const FOLLOWUP_FORM_KEY = "cardiology_followup";
// Not cardiology_clinical_note: its seeded schema (code starter) is weaker
// than the library row, so an update there classifies as "Corecție de
// siguranță" (auto-applied), not as the practice's choice.
const NORMAL_UPDATE_KEY = "medicina_familie_clinical_note";
const MANDATED_UPDATE_KEY = "consent_gdpr_health_data";
const MANDATED_NOTE =
  "Formularea informării despre prelucrarea datelor de sănătate a fost actualizată conform modificărilor legislative (exemplu demo).";
const TABLET_LABEL = "Tabletă recepție";
const REAL_PHONE = "+40700000150";
// Fake NeuralMed numbers. twilio_number is unique across practices (the
// seed-platform fixtures hold +40700000901…906): take the first free one.
const NUMBER_POOL = Array.from({ length: 50 }, (_, i) => `+40700000${950 + i}`);
const STRIPE_SUBSCRIPTION = "sub_EXEMPLUDOCS";
const READINESS_COUNT = 3;

function assertDemoDatabase(): void {
  const prodRefs = [
    ...PROD_REFS,
    ...(process.env.PROD_SUPABASE_REFS ?? "").split(",").map((s) => s.trim()),
  ].filter(Boolean);
  if (!process.env.DATABASE_URL_TIER1 || !process.env.DATABASE_URL_TIER2) {
    throw new Error("Refuz: DATABASE_URL_TIER1/TIER2 lipsesc (rulați cu --env-file-if-exists=.env.local).");
  }
  const urls = Object.entries(process.env).filter(([k]) => k.startsWith("DATABASE_URL"));
  for (const [key, value = ""] of urls) {
    if (prodRefs.some((ref) => value.includes(ref))) throw new Error(`Refuz: ${key} indică baza de date de PRODUCȚIE.`);
    if (!value.includes(DEMO_REF)) throw new Error(`Refuz: ${key} nu indică proiectul demo (${DEMO_REF}).`);
  }
}

type Rows<T> = T[];
const log = (step: string, what: string) => console.log(`  ${step.padEnd(28)} ${what}`);

async function main() {
  assertDemoDatabase();
  const retire = process.argv.includes("--retire");

  // DB clients only after the guard: importing them opens the pools.
  const { db1 } = await import("@/lib/db/tier1/client");
  const { db2 } = await import("@/lib/db/tier2/client");
  const { computeAssignments } = await import("@/features/onboarding/rules");
  const { deriveLockedKeys } = await import("@/features/forms/fork-rules");
  const { parseFormSchema } = await import("@/features/forms/schema");
  const { STARTERS } = await import("@/features/forms/starters");
  const { SCRIBE_CASES } = await import("@/lib/demo/blueprint");

  const q1 = async <T>(query: ReturnType<typeof sql>) => (await db1.execute(query)) as unknown as Rows<T>;

  const [practice] = await q1<{ id: string; seeded: boolean }>(sql`
    select id, demo_seeded_at is not null as seeded
    from tier1.practices where demo_owner = ${OWNER_KEY} limit 1
  `);
  if (!practice || !practice.seeded) {
    throw new Error(
      `Cabinetul demo al utilizatorului de capturi (${OWNER_KEY}) nu există încă. ` +
        "Deschideți demo-ul (http://localhost:3100) o dată ca utilizatorul de capturi, apoi rulați din nou.",
    );
  }
  const practiceId = practice.id;

  if (retire) {
    // retireDemoCabinet (src/lib/demo/cabinet.ts), same UPDATE.
    await db1.execute(sql`
      update tier1.practices set demo_owner = ${`retired:${randomUUID()}`}
      where id = ${practiceId} and demo_owner = ${OWNER_KEY}
    `);
    console.log(`prepare-cabinet: cabinetul ${practiceId} a fost retras; următoarea vizită creează unul nou.`);
    return;
  }

  console.log(`prepare-cabinet: cabinetul ${practiceId}`);

  const memberRows = await q1<{ id: string; persona: string; role: string; is_admin: boolean }>(sql`
    select id, demo_persona as persona, role, is_admin from tier1.members
    where practice_id = ${practiceId} and demo_persona is not null
  `);
  const member = Object.fromEntries(memberRows.map((m) => [m.persona, m]));
  for (const key of ["owner", "doctor", "assistant", "reception"]) {
    if (!member[key]) throw new Error(`Persona ${key} lipsește din cabinet.`);
  }

  // runWithPracticeContext, inlined (see the header).
  type Tx = Parameters<Parameters<typeof db2.transaction>[0]>[0];
  const asMember = <T>(persona: "owner" | "doctor", fn: (tx: Tx) => Promise<T>) =>
    db2.transaction(async (tx) => {
      await tx.execute(sql`
        select set_config('app.practice_id', ${practiceId}, true),
               set_config('app.member_id', ${member[persona].id}, true),
               set_config('app.member_role', 'physician', true),
               set_config('app.is_admin', ${persona === "owner" ? "true" : "false"}, true)
      `);
      return fn(tx);
    });
  const q2 = async <T>(tx: Tx, query: ReturnType<typeof sql>) => (await tx.execute(query)) as unknown as Rows<T>;

  // Patient ids by name (the owner is an admin physician: sees every patient).
  const names = [...new Set([LAB_PATIENT, ...CONSENT_PATIENTS])];
  const patients = await asMember("owner", (tx) =>
    q2<{ id: string; full_name: string }>(tx, sql`
      select p.id, p.full_name from tier2.patients p
      where p.created_by_practice_id = ${practiceId}
        and p.full_name in (${sql.join(names.map((n) => sql`${n}`), sql`, `)})
    `),
  );
  const patientId = (name: string) => {
    const row = patients.find((p) => p.full_name === name);
    if (!row) throw new Error(`Pacientul ${name} lipsește din cabinet.`);
    return row.id;
  };

  // ── 1. Sofia Pârvu: one lab value unconfirmed ─────────────────────────────
  // RLS: lab results are the issuing physician's; try each physician.
  {
    let done = false;
    for (const persona of ["doctor", "owner"] as const) {
      const result = await asMember(persona, async (tx) => {
        const rows = await q2<{ id: string; test_name: string; status: string }>(tx, sql`
          select id, test_name, status from tier2.lab_results
          where practice_id = ${practiceId} and patient_id = ${patientId(LAB_PATIENT)}
          order by collected_at desc, test_name
        `);
        if (rows.length === 0) return null;
        const drafts = rows.filter((r) => r.status === "draft");
        if (drafts.length > 0) return `neschimbat (${drafts.map((d) => d.test_name).join(", ")} neconfirmat)`;
        const target = rows.find((r) => r.test_name === LAB_TEST) ?? rows[0];
        await tx.execute(sql`
          update tier2.lab_results set status = 'draft', confirmed_at = null
          where id = ${target.id}
        `);
        return `${target.test_name} → neconfirmat`;
      });
      if (result) {
        log("analize Sofia Pârvu", result);
        done = true;
        break;
      }
    }
    if (!done) throw new Error(`${LAB_PATIENT} nu are rezultate de laborator.`);
  }

  // ── 1–2. Recording consent revoked (Sofia Pârvu, Adela Roman) ─────────────
  // The app's own revocation (revokeConsent in features/patients/server/
  // actions.ts). tier2.consents has no DELETE policy: revoked is how a
  // consent stops being active. A revoked consent is never re-assigned by
  // the rule table, so neither patient's forms are touched by step 3.
  for (const name of CONSENT_PATIENTS) {
    const revoked = await asMember("owner", (tx) =>
      q2<{ id: string }>(tx, sql`
        update tier2.consents set revoked_at = now()
        where practice_id = ${practiceId} and patient_id = ${patientId(name)}
          and kind = ${CONSENT_KIND} and revoked_at is null
        returning id
      `),
    );
    log(`consimțământ ${name}`, revoked.length ? `${CONSENT_KIND} revocat` : "neschimbat");
  }

  // ── 3a. Elena Dobre (assistant) is an administrator ──────────────────────
  {
    const updated = await q1<{ id: string }>(sql`
      update tier1.members set is_admin = true
      where id = ${member.assistant.id} and is_admin = false
      returning id
    `);
    log("asistent administrator", updated.length ? "is_admin = true" : "neschimbat");
  }

  // ── Forms: adopt from the platform library ────────────────────────────────
  // resolveStarter (features/platform/server/formTemplates.ts): an active
  // platform row wins; a key with no platform row falls back to the code
  // STARTERS at version 1; an inactive row shadows its fallback.
  async function resolveStarter(key: string) {
    const [row] = await q1<{ kind: string; name: string; schema: unknown; version: number; active: boolean }>(sql`
      select kind, name, schema, version, active from tier1.platform_form_templates where key = ${key}
    `);
    if (row) return row.active ? row : null;
    const starter = STARTERS[key];
    return starter ? { kind: starter.kind, name: starter.name, schema: starter.schema, version: 1, active: true } : null;
  }

  type Fork = { id: string; name: string; status: string; current_version: number };
  const forksOf = (key: string) =>
    q1<Fork>(sql`
      select id, name, status, current_version from tier1.form_templates
      where practice_id = ${practiceId} and source_starter_key = ${key}
      order by (status = 'archived'), created_at
    `);

  /** createFromStarterForContext + publish, in one transaction (as the demo seed does). */
  async function adopt(key: string, status: "active" | "archived"): Promise<string> {
    const starter = await resolveStarter(key);
    if (!starter) throw new Error(`Șablonul ${key} nu există în biblioteca platformei.`);
    const parsed = parseFormSchema(starter.schema);
    const locked = parsed.success ? deriveLockedKeys(parsed.data) : [];
    const templateId = randomUUID();
    await db1.transaction(async (tx) => {
      await tx.execute(sql`
        insert into tier1.form_templates
          (id, practice_id, kind, name, status, current_version, source,
           source_starter_key, source_version, locked_field_keys)
        values (${templateId}, ${practiceId}, ${starter.kind}, ${starter.name}, ${status}, 1,
                'starter_template', ${key}, ${starter.version},
                ${sql.raw(`ARRAY[${locked.map((k) => `'${k.replace(/'/g, "''")}'`).join(",")}]::text[]`)})
      `);
      await tx.execute(sql`
        insert into tier1.form_template_versions (template_id, version, schema, published_by, published_at)
        values (${templateId}, 1, ${JSON.stringify(starter.schema)}::jsonb, ${member.owner.id}, now())
      `);
      // upstream_version_seen starts at the forked version: up to date.
      await tx.execute(sql`
        insert into tier1.template_lineage
          (practice_template_id, source_starter_key, forked_from_version, upstream_version_seen)
        values (${templateId}, ${key}, ${starter.version}, ${starter.version})
      `);
    });
    return templateId;
  }

  // ── 4. Published "Scrisoare medicală (Anexa 43)" ──────────────────────────
  {
    const forks = await forksOf(DOCUMENT_FORM_KEY);
    const live = forks.find((f) => f.status !== "archived");
    if (!live && forks.length === 0) {
      await adopt(DOCUMENT_FORM_KEY, "active");
      log("formular Anexa 43", "preluat din bibliotecă, publicat");
    } else {
      // Restore what a capture session changed: archived, or never published.
      const fork = live ?? forks[0];
      if (fork.status === "active" && fork.current_version > 0) {
        log("formular Anexa 43", "neschimbat");
      } else if (fork.current_version > 0) {
        await db1.execute(sql`update tier1.form_templates set status = 'active' where id = ${fork.id}`);
        log("formular Anexa 43", "reactivat");
      } else {
        throw new Error(`Formularul ${fork.name} nu a fost publicat niciodată; ștergeți-l sau publicați-l din aplicație.`);
      }
    }
  }

  // ── 5. One archived form ──────────────────────────────────────────────────
  {
    const forks = await forksOf(ARCHIVED_FORM_KEY);
    if (forks.length === 0) {
      await adopt(ARCHIVED_FORM_KEY, "archived");
      log("formular arhivat", "preluat din bibliotecă, arhivat");
    } else {
      const restored = await q1<{ id: string }>(sql`
        update tier1.form_templates set status = 'archived'
        where practice_id = ${practiceId} and source_starter_key = ${ARCHIVED_FORM_KEY} and status <> 'archived'
        returning id
      `);
      log("formular arhivat", restored.length ? "arhivat din nou" : "neschimbat");
    }
  }

  // ── 5b. A published follow-up form (Programați un follow-up?) ────────────
  {
    const forks = await forksOf(FOLLOWUP_FORM_KEY);
    if (forks.length === 0) {
      await adopt(FOLLOWUP_FORM_KEY, "active");
      log("formular follow-up", "preluat din bibliotecă, publicat");
    } else {
      const restored = await q1<{ id: string }>(sql`
        update tier1.form_templates set status = 'active'
        where practice_id = ${practiceId} and source_starter_key = ${FOLLOWUP_FORM_KEY} and status = 'archived'
        returning id
      `);
      log("formular follow-up", restored.length ? "reactivat" : "neschimbat");
    }
  }

  // ── 6. Library updates (features/forms/server/upstream.ts) ────────────────
  // An update shows when the origin's version is above what the fork has
  // seen. Lowering THIS cabinet's upstream_version_seen below the library
  // version is the practice-only way to get there (bumping the library
  // version would notify every cabinet).
  async function markBehind(key: string, label: string) {
    const starter = await resolveStarter(key);
    const [fork] = (await forksOf(key)).filter((f) => f.status !== "archived");
    if (!starter || !fork) throw new Error(`Cabinetul nu are formularul ${key}.`);
    const behind = starter.version - 1;
    const updated = await q1<{ practice_template_id: string }>(sql`
      update tier1.template_lineage set upstream_version_seen = ${behind}
      where practice_template_id = ${fork.id}
        and upstream_version_seen is distinct from ${behind}
      returning practice_template_id
    `);
    log(label, updated.length ? `${fork.name}: v${starter.version} disponibilă` : "neschimbat");
  }
  await markBehind(NORMAL_UPDATE_KEY, "actualizare bibliotecă");
  {
    // The mandated flag is the library row's (§5.5): the one global write.
    const updated = await q1<{ key: string }>(sql`
      update tier1.platform_form_templates
      set mandated_change = true, change_note = ${MANDATED_NOTE}
      where key = ${MANDATED_UPDATE_KEY} and active = true
        and (mandated_change = false or change_note is distinct from ${MANDATED_NOTE})
      returning key
    `);
    if (updated.length) log("bibliotecă (global)", `${MANDATED_UPDATE_KEY}: marcat obligatoriu`);
  }
  await markBehind(MANDATED_UPDATE_KEY, "actualizare obligatorie");

  // ── 3b. Today's appointments with forms to complete ──────────────────────
  // What bookAppointmentForContext would have written (assignForAppointment,
  // features/onboarding/server/assign.ts): the same facts, the same rule
  // table, the practice's own forks. The demo seed books without the funnel,
  // so its cabinet has no assignments at all. No invitation is issued (it
  // would only matter to a patient's phone).
  {
    const now = new Date();
    // Azi's window: the server's local day (dashboard/page.tsx).
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayEnd.getDate() + 1);
    const appts = await q1<{ id: string; starts_at: string | Date; patient_ref: string; intake_key: string | null }>(sql`
      select a.id, a.starts_at, a.patient_ref, ft.source_starter_key as intake_key
      from tier1.appointments a
      left join tier1.visit_types vt on vt.id = a.visit_type_id and vt.practice_id = a.practice_id
      left join tier1.form_templates ft on ft.id = vt.intake_template_id
      where a.practice_id = ${practiceId}
        and a.starts_at >= ${dayStart.toISOString()}::timestamptz
        and a.starts_at < ${dayEnd.toISOString()}::timestamptz
        and a.status in ('booked', 'confirmed')
      order by a.starts_at, a.id
    `);
    if (appts.length === 0) throw new Error("Cabinetul nu are programări azi (booked/confirmed).");

    const scribeNames = new Set<string>(SCRIBE_CASES.map((s) => s.fullName));
    const facts = await asMember("owner", async (tx) => {
      const out = [];
      for (const a of appts) {
        const [p] = await q2<{ full_name: string; clerk_user_id: string | null; date_of_birth: string | Date | null }>(tx, sql`
          select full_name, clerk_user_id, date_of_birth from tier2.patients where id = ${a.patient_ref}
        `);
        if (!p) continue;
        const consents = await q2<{ kind: string; revoked_at: string | Date | null }>(tx, sql`
          select kind, revoked_at from tier2.consents
          where patient_id = ${a.patient_ref} and practice_id = ${practiceId}
          order by granted_at desc
        `);
        const [visits] = await q2<{ n: number }>(tx, sql`
          select count(*)::int as n from tier2.visits
          where patient_id = ${a.patient_ref} and practice_id = ${practiceId} and status <> 'aborted'
        `);
        const [intake] = await q2<{ n: number }>(tx, sql`
          select count(*)::int as n from tier2.intake_responses
          where practice_id = ${practiceId} and appointment_ref = ${a.id}
        `);
        out.push({ appt: a, patient: p, consents, visits: visits?.n ?? 0, hasIntake: (intake?.n ?? 0) > 0 });
      }
      return out;
    });

    const candidates = facts
      // The AI-scribe patients answered their questionnaire already: leave them be.
      .filter((f) => !f.hasIntake && !scribeNames.has(f.patient.full_name))
      .map((f) => {
        // foldConsents (assign.ts), without template-version supersession.
        const state: Record<string, { kind: "valid" } | { kind: "revoked"; revokedAt: string }> = {};
        for (const c of f.consents) {
          if (state[c.kind]) continue;
          state[c.kind] = c.revoked_at
            ? { kind: "revoked", revokedAt: new Date(c.revoked_at).toISOString() }
            : { kind: "valid" };
        }
        const dob = f.patient.date_of_birth ? new Date(f.patient.date_of_birth) : null;
        const adult = dob ? new Date(dob.getFullYear() + 18, dob.getMonth(), dob.getDate()) : null;
        const result = computeAssignments({
          hasAccount: Boolean(f.patient.clerk_user_id),
          firstVisitAtPractice: f.visits === 0,
          consents: state,
          visitTypeIntakeKey: f.appt.intake_key,
          daysSinceCumulativeRefresh: null,
          refreshIntervalDays: 365,
          isMinor: adult ? adult.getTime() > Date.now() : false,
        });
        return { ...f, decisions: result.assignments, inOffice: result.assignments.some((d) => d.inOfficeOnly) };
      })
      .filter((c) => c.decisions.length > 0);

    // At least one "În așteptare" (Adela Roman when she is on today) and the
    // rest "La cabinet" (recording consent never collected).
    const chaseable = candidates.filter((c) => !c.inOffice);
    const inOffice = candidates.filter((c) => c.inOffice);
    const first = chaseable.find((c) => c.patient.full_name === "Adela Roman") ?? chaseable[0];
    const picked = first ? [first] : [];
    for (const c of [...inOffice, ...chaseable]) {
      if (picked.length >= READINESS_COUNT) break;
      if (!picked.includes(c)) picked.push(c);
    }

    const templates = await q1<{ id: string; key: string; version: number; kind: string }>(sql`
      select id, source_starter_key as key, current_version as version, kind from tier1.form_templates
      where practice_id = ${practiceId} and status = 'active' and current_version > 0
    `);
    let written = 0;
    let restored = 0;
    await asMember("owner", async (tx) => {
      for (const c of picked) {
        const dueAt = new Date(c.appt.starts_at).toISOString();
        for (const d of c.decisions) {
          const t = templates.find((x) => x.key === d.templateKey);
          if (!t) continue; // assign.ts skips a form the practice has not adopted
          const rows = await q2<{ inserted: boolean }>(tx, sql`
            insert into tier2.form_assignment
              (patient_id, practice_id, appointment_ref, form_template_ref,
               form_template_version, required, reason, in_office_only, is_consent, due_at)
            values (${c.appt.patient_ref}, ${practiceId}, ${c.appt.id}, ${t.id}, ${t.version},
                    ${d.required}, ${d.reason}, ${d.inOfficeOnly}, ${t.kind === "consent"},
                    ${dueAt}::timestamptz)
            on conflict (appointment_ref, form_template_ref, reason) do update
              set status = 'pending', channel = null, completed_at = null, completed_by = null,
                  waived_by = null, waive_reason = null
              where tier2.form_assignment.status <> 'pending'
            returning (xmax = 0) as inserted
          `);
          for (const r of rows) {
            if (r.inserted) written++;
            else restored++;
          }
        }
      }
    });
    for (const c of picked) {
      const at = new Date(c.appt.starts_at).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit" });
      log("formulare de completat", `${at} ${c.patient.full_name}: ${c.inOffice ? "La cabinet" : "În așteptare"}`);
    }
    log("", written || restored ? `${written} atribuiri noi, ${restored} readuse la „pending”` : "neschimbat");
  }

  // ── 7. Reception AI configured and live ───────────────────────────────────
  {
    const [mine] = await q1<{ twilio_number: string | null }>(sql`
      select twilio_number from tier1.cabinet_telephony where practice_id = ${practiceId}
    `);
    let number = mine?.twilio_number ?? null;
    if (!number || !NUMBER_POOL.includes(number)) {
      const taken = await q1<{ n: string }>(sql`
        select twilio_number as n from tier1.cabinet_telephony
        where twilio_number is not null and practice_id <> ${practiceId}
      `);
      const used = new Set(taken.map((t) => t.n));
      number = NUMBER_POOL.find((n) => !used.has(n)) ?? null;
      if (!number) throw new Error("Niciun număr demo liber pentru recepție.");
    }
    const upserted = await q1<{ practice_id: string }>(sql`
      insert into tier1.cabinet_telephony
        (practice_id, real_phone, twilio_number, carrier, forwarding_verified,
         ai_reception_enabled, no_answer_seconds, greeting_name)
      values (${practiceId}, ${REAL_PHONE}, ${number}, 'orange', true, true, 15, 'Cabinetul Demo')
      on conflict (practice_id) do update
        set real_phone = excluded.real_phone, twilio_number = excluded.twilio_number,
            carrier = excluded.carrier, forwarding_verified = true, ai_reception_enabled = true
        where tier1.cabinet_telephony.real_phone is distinct from excluded.real_phone
           or tier1.cabinet_telephony.twilio_number is distinct from excluded.twilio_number
           or tier1.cabinet_telephony.carrier is distinct from excluded.carrier
           or not tier1.cabinet_telephony.forwarding_verified
           or not tier1.cabinet_telephony.ai_reception_enabled
      returning practice_id
    `);
    log("recepție AI", upserted.length ? `activă, număr NeuralMed ${number}` : "neschimbat");
  }

  // ── 8. One active tablet ──────────────────────────────────────────────────
  {
    const [tablet] = await q1<{ id: string; active: boolean }>(sql`
      select id, active from tier1.kiosk_device
      where practice_id = ${practiceId} and label = ${TABLET_LABEL}
      order by active desc, created_at limit 1
    `);
    if (!tablet) {
      // A token nobody holds: the row is a listed tablet, not a usable one.
      const hash = createHash("sha256").update(randomBytes(32).toString("base64url")).digest("hex");
      await db1.execute(sql`
        insert into tier1.kiosk_device (practice_id, label, device_token_hash, last_seen_at, active)
        values (${practiceId}, ${TABLET_LABEL}, ${hash}, now() - interval '25 minutes', true)
      `);
      log("tabletă", `${TABLET_LABEL} înregistrată`);
    } else if (!tablet.active) {
      await db1.execute(sql`update tier1.kiosk_device set active = true where id = ${tablet.id}`);
      log("tabletă", `${TABLET_LABEL} reactivată`);
    } else {
      log("tabletă", "neschimbat");
    }
  }

  // ── 9. Plan Professional with a (fake) subscription ───────────────────────
  {
    const updated = await q1<{ id: string }>(sql`
      update tier1.practices
      set subscription_tier = 'premium', stripe_subscription_id = ${STRIPE_SUBSCRIPTION}
      where id = ${practiceId}
        and (subscription_tier <> 'premium' or stripe_subscription_id is distinct from ${STRIPE_SUBSCRIPTION})
      returning id
    `);
    log("abonament", updated.length ? `premium, ${STRIPE_SUBSCRIPTION}` : "neschimbat");
  }

  console.log("prepare-cabinet: gata");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
