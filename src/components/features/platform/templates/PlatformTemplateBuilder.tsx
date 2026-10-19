"use client";

import * as React from "react";

import {
  BuilderShell,
  type BuilderPersistence,
} from "@/components/features/form-builder/BuilderShell";
import type { FormKind } from "@/features/forms/guard";
import type { FormSchema } from "@/features/forms/schema";
import {
  publishPlatformDraftAction,
  savePlatformDraftAction,
} from "@/features/platform/server/formTemplateActions";
import { NMField, NMTextarea } from "@/components/nm/input";

// The practice form builder, pointed at a platform template: autosave writes
// the draft (0081), Publish makes it the next version every adopting practice
// is offered. The publish dialog adds what only the platform has: a change
// note for the practices, and the "legally mandated" flag that auto-merges
// into their copies (§5.5 — an operator claim, never inferred).
export function PlatformTemplateBuilder({
  id,
  name,
  kind,
  version,
  initialSchema,
  frozenKeys,
}: {
  id: string;
  name: string;
  kind: FormKind;
  version: number;
  initialSchema: FormSchema;
  frozenKeys: string[];
}) {
  const [changeNote, setChangeNote] = React.useState("");
  const [mandated, setMandated] = React.useState(false);
  // Read at publish time, without re-creating the persistence object (which
  // would restart the builder's autosave timer on every keystroke here).
  const publishOpts = React.useRef({ changeNote, mandated });
  React.useEffect(() => {
    publishOpts.current = { changeNote, mandated };
  }, [changeNote, mandated]);

  const persistence = React.useMemo<BuilderPersistence>(
    () => ({
      save: async (schema) => {
        const r = await savePlatformDraftAction({ id, schema });
        return r.ok ? { ok: true } : { ok: false, message: r.message };
      },
      publish: async () => {
        const r = await publishPlatformDraftAction({
          id,
          name,
          changeNote: publishOpts.current.changeNote || undefined,
          mandatedChange: publishOpts.current.mandated,
        });
        if (r.ok) {
          setChangeNote("");
          setMandated(false);
          return { ok: true, version: r.version };
        }
        return { ok: false, message: r.message, issues: "issues" in r ? r.issues : undefined };
      },
    }),
    [id, name],
  );

  return (
    <BuilderShell
      templateId={id}
      templateName={name}
      currentVersion={version}
      frozenKeys={frozenKeys}
      initialSchema={initialSchema}
      kind={kind}
      persistence={persistence}
      publishExtras={
        <div className="grid gap-3">
          <NMField label="Ce s-a schimbat (pentru cabinete)" htmlFor="pt-note">
            <NMTextarea
              id="pt-note"
              value={changeNote}
              className="min-h-16"
              onChange={(e) => setChangeNote(e.target.value)}
            />
          </NMField>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={mandated}
              onChange={(e) => setMandated(e.target.checked)}
              className="mt-1"
            />
            <span>
              Modificare impusă legal — se aplică automat în copiile tuturor
              cabinetelor, fără să mai ceară acordul lor.
            </span>
          </label>
        </div>
      }
    />
  );
}
