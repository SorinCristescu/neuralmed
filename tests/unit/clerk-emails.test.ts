import { describe, expect, it } from "vitest";

import { clerkEmail, ro, zile } from "@/lib/email/clerk";

// The Clerk e-mails we deliver ourselves: Romanian, on the NeuralMed frame,
// rendered from email.created's template variables (nested, as Clerk sends
// them: org.name arrives as { org: { name } }).

const BASE = { assetBase: "https://neuralmed.io", appUrl: "https://neuralmed.io" };
const brand = 'src="https://neuralmed.io/assets/email/mark@2x.png"';

describe("organization_invitation", () => {
  const payload = (over: Record<string, unknown> = {}) => ({
    slug: "organization_invitation",
    data: {
      action_url: "https://accounts.example/sign-up?__clerk_ticket=abc&x=1",
      org: { name: "Cardio <Plus>" },
      invitation: { expires_in_days: 30, public_metadata: { clinicalRole: "physician", specialty: "cardiologie" } },
      ...over,
    },
  });

  it("names the cabinet first, links the button to the invitation and shows the role", () => {
    const m = clerkEmail(payload(), BASE)!;
    expect(m.subject).toBe("Cardio <Plus> vă invită în echipă pe NeuralMed");
    expect(m.html).toContain("Bine ați venit în echipa Cardio &lt;Plus&gt;");
    expect(m.html).toContain('href="https://accounts.example/sign-up?__clerk_ticket=abc&amp;x=1"');
    expect(m.html).toContain("Acceptă invitația");
    expect(m.html).toContain("Medic · Cardiologie");
    expect(m.html).toContain("valabilă 30 de zile");
    expect(m.html).toContain(brand);
    expect(m.html).not.toContain("<Plus>");
    expect(m.text).toContain("https://accounts.example/sign-up?__clerk_ticket=abc&x=1");
    expect(m.text).toContain("Rolul dumneavoastră: Medic · Cardiologie");
  });

  it("drops the role row for an admin invite without a specialty, and needs the link", () => {
    const m = clerkEmail(payload({ invitation: { expires_in_days: 7, public_metadata: { clinicalRole: "none" } } }), BASE)!;
    expect(m.html).toContain("Administrator");
    expect(m.html).toContain("7 zile");
    expect(clerkEmail(payload({ action_url: "" }), BASE)).toBeNull();
  });
});

describe("invitation (platform team)", () => {
  it("shows the platform role in Romanian", () => {
    const m = clerkEmail(
      {
        slug: "invitation",
        data: { action_url: "https://x.test/accept", invitation: { expires_in_days: 1, public_metadata: { platformRole: "sales" } } },
      },
      BASE,
    )!;
    expect(m.subject).toBe("Invitație în echipa NeuralMed");
    expect(m.html).toContain("Vânzări");
    expect(m.html).toContain("valabilă 1 zi");
    expect(m.html).toContain('href="https://x.test/accept"');
    expect(m.html).toContain(brand);
  });
});

describe("organization_invitation_accepted", () => {
  it("tells the admins who joined and links to the members page", () => {
    const m = clerkEmail(
      { slug: "organization_invitation_accepted", data: { email_address: "ana@x.ro", org: { name: "Cardio Plus" } } },
      BASE,
    )!;
    expect(m.subject).toBe("ana@x.ro s-a alăturat cabinetului Cardio Plus");
    expect(m.html).toContain("Un coleg nou în Cardio Plus");
    expect(m.html).toContain('href="https://neuralmed.io/account"');
    expect(m.html).toContain(brand);
  });
});

describe("new_device_sign_in", () => {
  it("lists the sign-in in Romanian and offers to close the session", () => {
    const m = clerkEmail(
      {
        slug: "new_device_sign_in",
        data: {
          session_created_at: "21 October 2026, 12:31 EEST",
          browser_name: "Chrome",
          operating_system: "macOS",
          location: "Bucharest, Romania",
          ip_address: "1.2.3.4",
          sign_in_method: "email_code",
          revoke_session_url: "https://x.test/revoke?s=1",
        },
      },
      BASE,
    )!;
    expect(m.subject).toBe("Conectare nouă în contul dumneavoastră NeuralMed");
    expect(m.html).toContain("21 octombrie 2026, 12:31 EEST");
    expect(m.html).toContain("Chrome · macOS");
    expect(m.html).toContain("Cod pe e-mail");
    expect(m.html).toContain('href="https://x.test/revoke?s=1"');
    expect(m.html).toContain("Nu am fost eu — închide sesiunea");
    expect(m.html).toContain("#FBEFD2");
  });

  it("skips the details it does not get and the button without a revoke link", () => {
    const m = clerkEmail({ slug: "new_device_sign_in", data: {} }, BASE)!;
    expect(m.html).not.toContain("Adresa IP");
    expect(m.html).not.toContain("închide sesiunea");
  });
});

describe("account_locked", () => {
  it("says until when, in Romanian", () => {
    const m = clerkEmail(
      {
        slug: "account_locked",
        data: { unlock_time: "21 October 2026, 13:31 EEST", failed_attempts: 100, lockout_duration: "1 hour" },
      },
      BASE,
    )!;
    expect(m.subject).toBe("Contul dumneavoastră NeuralMed este blocat temporar");
    expect(m.html).toContain("Contul este blocat până la 21 octombrie 2026, 13:31 EEST");
    expect(m.html).toContain("După 100 încercări nereușite de conectare am blocat contul pentru 1 oră");
  });
});

describe("primary_email_address_changed", () => {
  it("names the new address, escaped", () => {
    const m = clerkEmail({ slug: "primary_email_address_changed", data: { new_email_address: "a<b>@x.ro" } }, BASE)!;
    expect(m.subject).toBe("Adresa de e-mail a contului NeuralMed a fost schimbată");
    expect(m.html).toContain("a&lt;b&gt;@x.ro");
    expect(m.html).not.toContain("a<b>@x.ro");
  });
});

describe("clerkEmail", () => {
  it("leaves the templates we do not render to Clerk", () => {
    expect(clerkEmail({ slug: "billing_receipt", data: {} }, BASE)).toBeNull();
  });

  it("still renders the verification code", () => {
    expect(clerkEmail({ slug: "verification_code", data: { otp_code: "123456" } }, BASE)?.subject).toBe(
      "123456 este codul dumneavoastră NeuralMed",
    );
  });
});

describe("ro and zile", () => {
  it("translates Clerk's English words and keeps the numbers", () => {
    expect(ro("Monday, 2 March 2026, 09:05 EET")).toBe("luni, 2 martie 2026, 09:05 EET");
    expect(ro("30 minutes")).toBe("30 minute");
  });

  it("puts 'de' from 20 up", () => {
    expect([1, 2, 19, 20, 30, 101, 120].map(zile)).toEqual([
      "1 zi",
      "2 zile",
      "19 zile",
      "20 de zile",
      "30 de zile",
      "101 zile",
      "120 de zile",
    ]);
  });
});
