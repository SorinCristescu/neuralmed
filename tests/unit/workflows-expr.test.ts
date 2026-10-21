import { describe, expect, it } from "vitest";

import { ExpressionError, renderTemplate, resolveParams, type ExprScope } from "@/features/workflows/expr";

// Expressions in node settings (docs/plans/automatizari.md, step 4): path
// lookups plus a whitelist of functions. Never eval.

const scope: ExprScope = {
  json: { name: "Cabinet Pop", email: "office@pop.ro", tags: ["a", "b"], n: 3, nested: { city: "Cluj" } },
  trigger: { kind: "manual", list: [{ id: 7 }] },
  nodes: {
    "Caută clienți": { json: { total: 12 }, items: [{ total: 12 }, { total: 4 }] },
  },
  run: { id: "run-1", workflowId: "wf-1" },
  now: new Date("2026-10-21T07:30:00Z"), // 10:30 in Bucharest (EEST)
};

describe("renderTemplate", () => {
  it("leaves plain text alone", () => {
    expect(renderTemplate("Bună ziua", scope)).toBe("Bună ziua");
  });

  it("resolves paths inside text", () => {
    expect(renderTemplate("Către {{ $json.name }} ({{ $json.nested.city }})", scope)).toBe("Către Cabinet Pop (Cluj)");
    expect(renderTemplate("{{ $trigger.list[0].id }}", scope)).toBe(7);
    expect(renderTemplate('{{ $node["Caută clienți"].json.total }}', scope)).toBe(12);
    expect(renderTemplate('{{ length($node["Caută clienți"].items) }}', scope)).toBe(2);
    expect(renderTemplate("{{ $run.id }}", scope)).toBe("run-1");
  });

  it("keeps the raw value when the whole string is one expression", () => {
    expect(renderTemplate("{{ $json.tags }}", scope)).toEqual(["a", "b"]);
    expect(renderTemplate("{{ $json.n }}", scope)).toBe(3);
    expect(renderTemplate("n = {{ $json.n }}", scope)).toBe("n = 3");
  });

  it("renders missing values as empty text, and default() fills them", () => {
    expect(renderTemplate("[{{ $json.missing }}]", scope)).toBe("[]");
    expect(renderTemplate('{{ default($json.missing, "—") }}', scope)).toBe("—");
    expect(renderTemplate('{{ default($json.name, "—") }}', scope)).toBe("Cabinet Pop");
  });

  it("supports the whitelisted functions", () => {
    expect(renderTemplate("{{ upper($json.name) }}", scope)).toBe("CABINET POP");
    expect(renderTemplate("{{ lower($json.name) }}", scope)).toBe("cabinet pop");
    expect(renderTemplate('{{ trim("  x ") }}', scope)).toBe("x");
    expect(renderTemplate('{{ join($json.tags, ", ") }}', scope)).toBe("a, b");
    expect(renderTemplate("{{ length($json.name) }}", scope)).toBe(11);
    expect(renderTemplate('{{ date($now, "dd.MM.yyyy HH:mm") }}', scope)).toBe("21.10.2026 10:30");
    expect(renderTemplate('{{ date(addDays($now, 3), "dd.MM.yyyy") }}', scope)).toBe("24.10.2026");
  });

  it("refuses anything that is not data", () => {
    for (const bad of [
      "{{ $json.__proto__ }}",
      "{{ $json.constructor }}",
      '{{ $json["constructor"] }}',
      "{{ process.env }}",
      "{{ eval(1) }}",
      "{{ $json.name; 1 }}",
      "{{ $json.name + 1 }}",
      "{{ $json.name.toString() }}",
      "{{ }}",
    ]) {
      expect(() => renderTemplate(bad, scope), bad).toThrow(ExpressionError);
    }
  });

  it("says which node is unknown", () => {
    expect(() => renderTemplate('{{ $node["Nu există"].json.x }}', scope)).toThrow(/Nu există/);
  });
});

describe("resolveParams", () => {
  it("renders strings deep in params and leaves other values", () => {
    const out = resolveParams(
      { to: "{{ $json.email }}", count: 5, list: ["{{ $json.n }}", "x"], nested: { s: "Bună {{ $json.name }}" } },
      scope,
    );
    expect(out).toEqual({ to: "office@pop.ro", count: 5, list: [3, "x"], nested: { s: "Bună Cabinet Pop" } });
  });
});
