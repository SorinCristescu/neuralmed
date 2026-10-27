import { describe, expect, it } from "vitest";

import { checkAnswers, decideLinks, groupByPerson, type EmailCandidate } from "@/features/portal/link-questions";

// Ticket #83: who the Pacienți on an account's email are. One adult links by
// itself; a family, or a lone minor, is a question.

const now = new Date("2026-10-27T12:00:00Z");
const c = (id: string, fullName: string, dateOfBirth: string | null, practiceId = "p1"): EmailCandidate => ({ id, fullName, dateOfBirth, practiceId });

describe("the people on an account's email (#83)", () => {
  it("groups one person's records across cabinets, names in any order", () => {
    const people = groupByPerson([c("1", "Ana Popescu", "1985-03-12", "p1"), c("2", "Popescu Ana", null, "p2"), c("3", "Matei Popescu", "2019-05-01")], now);
    expect(people.map((p) => [p.fullName, p.records.map((r) => r.id), p.minor])).toEqual([
      ["Ana Popescu", ["1", "2"], false],
      ["Matei Popescu", ["3"], true],
    ]);
  });

  it("keeps two people with one name apart when their birth dates differ", () => {
    expect(groupByPerson([c("1", "Ion Pop", "1950-01-01"), c("2", "Ion Pop", "1980-01-01")], now)).toHaveLength(2);
  });

  it("links one adult by itself, and asks about a lone minor or a family", () => {
    const ana = groupByPerson([c("1", "Ana Popescu", "1985-03-12")], now);
    expect(decideLinks(ana, [])).toEqual({ link: ana, ask: [] });
    const matei = groupByPerson([c("3", "Matei Popescu", "2019-05-01")], now);
    expect(decideLinks(matei, [])).toEqual({ link: [], ask: matei });
    const family = groupByPerson([c("1", "Ana Popescu", "1985-03-12"), c("3", "Matei Popescu", "2019-05-01")], now);
    expect(decideLinks(family, [])).toEqual({ link: [], ask: family });
  });

  it("adds the holder's records at a new cabinet, and asks about the others", () => {
    const people = groupByPerson([c("4", "Ana Popescu", null, "p9"), c("5", "Ion Ionescu", null)], now);
    const { link, ask } = decideLinks(people, ["Ana Popescu"]);
    expect(link.map((p) => p.fullName)).toEqual(["Ana Popescu"]);
    expect(ask.map((p) => p.fullName)).toEqual(["Ion Ionescu"]);
  });

  it("allows one „eu”, and none once the account holds a record", () => {
    expect(checkAnswers(["self", "care", "unknown"], false)).toBeNull();
    expect(checkAnswers(["self", "self"], false)).toMatch(/Doar o singură/);
    expect(checkAnswers(["self"], true)).toMatch(/are deja/);
    expect(checkAnswers(["care", "unknown"], true)).toBeNull();
  });
});
