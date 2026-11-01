import { describe, expect, it } from "vitest";

import { githubIssueFor } from "@/features/support/github-issue";

// Platformă › Suport › Creează issue în GitHub (#225): what the issue says.

const base = {
  number: 42,
  category: "bug" as const,
  subject: "Calendarul nu se încarcă",
  source: "cabinet" as const,
  demoKind: null,
  origin: "Cabinet Exemplu",
  pagePath: "/appointments",
  appVersion: "abc123def456",
  description: "Apare o eroare la deschidere.",
  platformUrl: "https://app.neuralmed.io/platform/support/0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f",
};

describe("githubIssueFor", () => {
  it("titles the issue with the sesizare's number", () => {
    expect(githubIssueFor(base).title).toBe("[S-0042] Calendarul nu se încarcă");
  });

  it("carries the type, origin, screen, version, description and the platform link", () => {
    const { body } = githubIssueFor(base);
    for (const text of ["S-0042", "Eroare", "Cabinet Exemplu", "/appointments", "abc123def456", "Apare o eroare la deschidere.", base.platformUrl]) {
      expect(body, text).toContain(text);
    }
  });

  it("marks a demo sesizare and its visitor kind", () => {
    const { body } = githubIssueFor({ ...base, source: "demo", demoKind: "prospect", origin: "Prospect: Ion Pop" });
    expect(body).toContain("Demo");
    expect(body).toContain("Prospect");
  });

  it("labels it for triage, by type", () => {
    expect(githubIssueFor(base).labels).toEqual(["bug", "needs-triage"]);
    expect(githubIssueFor({ ...base, category: "improvement" }).labels).toEqual(["enhancement", "needs-triage"]);
    expect(githubIssueFor({ ...base, category: "feature" }).labels).toEqual(["enhancement", "needs-triage"]);
    expect(githubIssueFor({ ...base, category: "question" }).labels).toEqual(["question", "needs-triage"]);
  });

  it("never carries the sender's e-mail", () => {
    expect(JSON.stringify(githubIssueFor(base))).not.toMatch(/@/);
  });
});
