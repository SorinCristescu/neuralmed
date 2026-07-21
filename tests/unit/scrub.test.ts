import { describe, expect, it } from "vitest";

import {
  scrubSentryEvent,
  scrubString,
  scrubValue,
} from "@/lib/observability/scrub";

describe("scrubString", () => {
  it("redacts CNPs (13 digits, leading 1-9)", () => {
    expect(scrubString("pacient 1960101223344 internat")).toBe(
      "pacient [cnp] internat",
    );
    expect(scrubString("2841203334455")).toBe("[cnp]");
  });

  it("leaves non-CNP digit runs alone", () => {
    expect(scrubString("id 12345")).toBe("id 12345");
    // 14 digits — not a CNP
    expect(scrubString("14000000000000")).toBe("14000000000000");
    // leading zero — not a CNP
    expect(scrubString("0123456789012")).toBe("0123456789012");
  });

  it("redacts Romanian phone formats", () => {
    expect(scrubString("sunati la +40 721 234 567")).toBe(
      "sunati la [phone]",
    );
    expect(scrubString("tel: 0721234567")).toBe("tel: [phone]");
    expect(scrubString("tel: 0721.234.567")).toBe("tel: [phone]");
    expect(scrubString("0040721234567")).toBe("[phone]");
  });

  it("redacts multiple hits in one string", () => {
    expect(scrubString("1960101223344 / 0722333444")).toBe(
      "[cnp] / [phone]",
    );
  });
});

describe("scrubValue", () => {
  it("deep-scrubs nested objects and arrays", () => {
    const scrubbed = scrubValue({
      msg: "cnp 1960101223344",
      list: ["0721234567", 42],
      nested: { phone: "+40-721-234-567" },
    });
    expect(scrubbed).toEqual({
      msg: "cnp [cnp]",
      list: ["[phone]", 42],
      nested: { phone: "[phone]" },
    });
  });

  it("survives cyclic structures", () => {
    const obj: Record<string, unknown> = { a: "1960101223344" };
    obj.self = obj;
    expect(() => scrubValue(obj)).not.toThrow();
  });
});

describe("scrubSentryEvent", () => {
  it("drops request payloads, query strings and cookies", () => {
    const event = scrubSentryEvent({
      request: {
        data: { cnp: "1960101223344" },
        query_string: "phone=0721234567",
        cookies: { session: "x" },
        headers: { host: "app" },
      },
    });
    expect(event.request?.data).toBeUndefined();
    expect(event.request?.query_string).toBeUndefined();
    expect(event.request?.cookies).toBeUndefined();
    expect(event.request?.headers).toEqual({ host: "app" });
  });

  it("drops breadcrumbs from tier2 modules and scrubs the rest", () => {
    const event = scrubSentryEvent({
      breadcrumbs: [
        { category: "db.tier2", message: "select ..." },
        { message: "import from /db/tier2/client failed" },
        { message: "patient called from 0721234567" },
      ],
    });
    expect(event.breadcrumbs).toHaveLength(1);
    expect(event.breadcrumbs?.[0].message).toBe(
      "patient called from [phone]",
    );
  });

  it("scrubs exception messages", () => {
    const event = scrubSentryEvent({
      exception: {
        values: [{ value: "duplicate key 1960101223344" }],
      },
    });
    expect(
      (event.exception as { values: { value: string }[] }).values[0].value,
    ).toBe("duplicate key [cnp]");
  });
});

// TASK-082: PHI-bearing THROWN ERRORS arrive scrubbed — the exact staging
// verification scenario (an Error whose message embeds CNP/phone reaches
// beforeSend as exception.values[].value and must leave redacted).
describe("scrubSentryEvent on exception events", () => {
  it("scrubs CNP + phone out of exception values and stack frames", () => {
    const event = {
      exception: {
        values: [
          {
            type: "Error",
            value:
              "update failed for pacient 1960101223344, tel +40 721 234 567",
            stacktrace: {
              frames: [
                {
                  filename: "app/x.ts",
                  vars: { cnp: "2841203334455", note: "durere" },
                },
              ],
            },
          },
        ],
      },
      message: "0721234567 called",
    };
    const scrubbed = scrubSentryEvent(event);
    expect(scrubbed.exception.values[0].value).toBe(
      "update failed for pacient [cnp], tel [phone]",
    );
    expect(
      scrubbed.exception.values[0].stacktrace.frames[0].vars.cnp,
    ).toBe("[cnp]");
    expect(scrubbed.message).toBe("[phone] called");
  });

  it("drops request payloads even when the exception carries them", () => {
    const event = {
      request: {
        data: { cnp: "1960101223344" },
        query_string: "phone=0721234567",
        headers: { "user-agent": "x" },
      },
      exception: { values: [{ type: "Error", value: "boom" }] },
    };
    const scrubbed = scrubSentryEvent(event) as typeof event;
    expect(scrubbed.request.data).toBeUndefined();
    expect(scrubbed.request.query_string).toBeUndefined();
    expect(scrubbed.request.headers["user-agent"]).toBe("x");
  });
});
