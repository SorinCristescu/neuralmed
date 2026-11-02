import { describe, expect, it } from "vitest";

import {
  teleconsultReportItem,
  teleconsultWaitingItem,
  teleconsultWaitingItemId,
  eventAudience,
  eventNotification,
  groupNotifications,
  portalAppointmentEvent,
  unreadCount,
  type CenterItem,
} from "@/features/notifications/center";

// 7.14 (#180): the bell's panel — grouping, unread count, patient events.

const NOW = new Date("2026-11-02T10:00:00Z"); // 12:00 in Bucharest

function item(over: Partial<CenterItem>): CenterItem {
  return {
    id: "x",
    priority: "normal",
    title: "T",
    detail: null,
    href: "/",
    createdAt: NOW.toISOString(),
    dismissible: false,
    read: false,
    ...over,
  };
}

describe("groupNotifications", () => {
  it("puts urgent items first whatever their age, then Azi, Ieri, Mai devreme", () => {
    const groups = groupNotifications(
      [
        item({ id: "old", createdAt: "2026-10-25T08:00:00Z" }),
        item({ id: "today", createdAt: "2026-11-02T06:00:00Z" }),
        item({ id: "urgent-old", priority: "high", createdAt: "2026-10-20T08:00:00Z" }),
        item({ id: "yesterday", createdAt: "2026-11-01T18:00:00Z" }),
      ],
      NOW,
    );
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ["Urgente", ["urgent-old"]],
      ["Azi", ["today"]],
      ["Ieri", ["yesterday"]],
      ["Mai devreme", ["old"]],
    ]);
  });

  it("days follow Romania, not UTC: 23:30 UTC on the 1st is the 2nd in Bucharest", () => {
    const groups = groupNotifications([item({ id: "late", createdAt: "2026-11-01T23:30:00Z" })], NOW);
    expect(groups[0].label).toBe("Azi");
  });

  it("drops empty groups and sorts newest first inside a group", () => {
    const groups = groupNotifications(
      [item({ id: "a", createdAt: "2026-11-02T06:00:00Z" }), item({ id: "b", createdAt: "2026-11-02T08:00:00Z" })],
      NOW,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].items.map((i) => i.id)).toEqual(["b", "a"]);
  });
});

describe("unreadCount", () => {
  it("counts unread items, and an open urgent item even once read", () => {
    expect(
      unreadCount([
        item({ id: "1" }),
        item({ id: "2", read: true }),
        item({ id: "3", priority: "high", read: true }),
      ]),
    ).toBe(2);
  });
});

describe("eventNotification", () => {
  const base = { id: "e1", patientId: "p1", patientName: "Ion Pop", createdAt: NOW.toISOString() };

  it("a booking from the portal names the patient and the time, and opens the agenda on that day", () => {
    const n = eventNotification({
      ...base,
      kind: "portal_booked",
      detail: { appointmentId: "a1", startsAt: "2026-11-12T08:30:00Z" },
    });
    expect(n).toMatchObject({
      id: "event:e1",
      title: "Programare nouă din portal",
      detail: "Ion Pop · 12.11, 10:30",
      href: "/appointments?date=2026-11-12&appointment=a1",
    });
  });

  it("a move shows both times", () => {
    const n = eventNotification({
      ...base,
      kind: "portal_moved",
      detail: { appointmentId: "a1", startsAt: "2026-11-14T07:00:00Z", previousStartsAt: "2026-11-12T08:30:00Z" },
    });
    expect(n.title).toBe("Programare mutată din portal");
    expect(n.detail).toBe("Ion Pop · 12.11, 10:30 → 14.11, 09:00");
  });

  it("a cancellation", () => {
    const n = eventNotification({
      ...base,
      kind: "portal_cancelled",
      detail: { appointmentId: "a1", startsAt: "2026-11-12T08:30:00Z" },
    });
    expect(n.title).toBe("Programare anulată din portal");
    expect(n.detail).toBe("Ion Pop · 12.11, 10:30");
  });

  it("a completed form opens the patient's record", () => {
    const n = eventNotification({ ...base, kind: "form_completed", detail: { formName: "Chestionar inițial" } });
    expect(n).toMatchObject({
      title: "Formular completat de pacient",
      detail: "Ion Pop · Chestionar inițial",
      href: "/patients/p1",
    });
  });
});

describe("eventAudience (mirrors the 0142 select policy)", () => {
  const appt = { kind: "portal_booked" as const, physicianId: "doc1" };
  const form = { kind: "form_completed" as const, physicianId: "doc1" };

  it("the physician of the appointment, not a colleague", () => {
    expect(eventAudience(appt, { memberId: "doc1", clinicalRole: "physician", isAdmin: false })).toBe(true);
    expect(eventAudience(appt, { memberId: "doc2", clinicalRole: "physician", isAdmin: false })).toBe(false);
  });

  it("the Recepție and assistants see appointment events; only assistants see forms", () => {
    expect(eventAudience(appt, { memberId: "r", clinicalRole: "receptionist", isAdmin: false })).toBe(true);
    expect(eventAudience(appt, { memberId: "a", clinicalRole: "assistant", isAdmin: false })).toBe(true);
    expect(eventAudience(form, { memberId: "r", clinicalRole: "receptionist", isAdmin: false })).toBe(false);
    expect(eventAudience(form, { memberId: "a", clinicalRole: "assistant", isAdmin: false })).toBe(true);
  });

  it("an admin sees everything", () => {
    expect(eventAudience(form, { memberId: "x", clinicalRole: "none", isAdmin: true })).toBe(true);
  });
});

describe("portalAppointmentEvent", () => {
  const appt = {
    id: "a1",
    practiceId: "pr",
    physicianId: "doc1",
    patientRef: "p1",
    startsAt: new Date("2026-11-12T08:30:00Z"),
  };

  it("a confirmation is not an event", () => {
    expect(portalAppointmentEvent(appt, { kind: "confirm" })).toBeNull();
  });

  it("a cancellation reaches the appointment's physician, with its time", () => {
    expect(portalAppointmentEvent(appt, { kind: "cancel" })).toEqual({
      practiceId: "pr",
      physicianId: "doc1",
      patientId: "p1",
      kind: "portal_cancelled",
      detail: { appointmentId: "a1", startsAt: "2026-11-12T08:30:00.000Z" },
    });
  });

  it("a move keeps the old time next to the new one", () => {
    expect(portalAppointmentEvent(appt, { kind: "move", startsAt: "2026-11-14T07:00:00.000Z" })).toMatchObject({
      kind: "portal_moved",
      detail: { startsAt: "2026-11-14T07:00:00.000Z", previousStartsAt: "2026-11-12T08:30:00.000Z" },
    });
  });
});

describe("teleconsultWaitingItem (#253, Q-C2)", () => {
  const item = {
    appointmentId: "a1",
    patientRef: "p1",
    startsAt: "2026-11-06T12:30:00Z",
    waitingSince: "2026-11-06T12:25:00Z",
  };
  it("is urgent, opens the call beside the Fișa, and says since when", () => {
    expect(teleconsultWaitingItemId(item)).toBe("tele:a1");
    expect(teleconsultWaitingItem(item, new Date("2026-11-06T12:28:10Z"))).toMatchObject({
      id: "tele:a1",
      priority: "high",
      title: "Pacientul vă așteaptă la teleconsultație",
      detail: "Programarea de la 14:30 · în sala de așteptare de 3 min",
      href: "/patients/p1?teleconsult=a1",
      dismissible: false,
    });
  });
});

describe("teleconsultReportItem (#256, Q-E2)", () => {
  it("leads the cabinet to the report, to write its version", () => {
    expect(teleconsultReportItem({ appointmentId: "a1", reportedAt: "2026-11-06T13:00:00Z", startsAt: "2026-11-06T12:30:00Z" })).toMatchObject({
      id: "tele-report:a1",
      priority: "normal",
      title: "Un pacient spune că teleconsultația nu s-a ținut",
      detail: "Teleconsultația din 6 noiembrie, 14:30 · scrieți versiunea cabinetului",
      href: "/appointments/semnalari/a1",
    });
  });
});
