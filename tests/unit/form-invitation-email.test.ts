import { describe, expect, it } from "vitest";

import { formInvitationEmail } from "@/features/onboarding/email";

// The forms e-mail (docs/plans/formulare-pacient-e2e.md, Pas 2): one per
// appointment, it lists what is owed, one button to the link, the QR for the
// cabinet's tablet, signed by the cabinet; nothing a person typed breaks it.

const base = {
  practiceName: "Cabinet Cardio Vita",
  patientName: "Maria Popescu",
  forms: [
    { title: "Consimțământ contact", about: "cum vă putem contacta pentru programări și reamintiri" },
    { title: "Consimțământ prelucrare date", about: "acordul pentru prelucrarea datelor de sănătate, cerut de lege" },
    { title: "Chestionar de pre-consultație", about: "date de identificare, asigurare, alergii și antecedente" },
  ],
  inOffice: [{ title: "Consimțământul pentru înregistrarea audio a consultației" }],
  link: "https://neuralmed.io/f/p1.abc",
  appointmentAt: new Date("2026-10-23T11:00:00Z"),
  expiresAt: new Date("2026-11-05T10:00:00Z"),
  qrSrc: "cid:formulare-qr",
  assetBase: "https://neuralmed.io",
};

describe("formInvitationEmail", () => {
  it("names the cabinet and the appointment day in the subject", () => {
    expect(formInvitationEmail(base).subject).toBe(
      "Cabinet Cardio Vita: formulare de completat înainte de programarea din 23 octombrie",
    );
  });

  it("lists the forms, puts the link on one button and signs as the cabinet", () => {
    const m = formInvitationEmail(base);
    expect(m.html).toContain("Bună ziua, Maria Popescu");
    expect(m.html).toContain("vineri, 23 octombrie, ora 14:00");
    for (const f of base.forms) expect(m.html).toContain(f.title);
    expect(m.html).toMatch(/<a href="https:\/\/neuralmed\.io\/f\/p1\.abc"[^>]*>Completează formularele/);
    expect(m.html).toContain("Cu stimă,<br>");
    expect(m.html).toContain("Mesaj trimis prin NeuralMed în numele cabinetului");
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/wordmark-black@2x.png"');
  });

  it("says the recording consent is signed at the cabinet, and shows the QR for the tablet", () => {
    const m = formInvitationEmail(base);
    expect(m.html).toContain("se semnează la cabinet, înainte de consultație");
    expect(m.html).toContain('src="cid:formulare-qr"');
    expect(m.html).toContain("tableta cabinetului îl scanează");
    const plain = formInvitationEmail({ ...base, inOffice: [], qrSrc: undefined });
    expect(plain.html).not.toContain("se semnează la cabinet");
    expect(plain.html).not.toContain("cid:");
  });

  it("has a plain-text twin with the same content and the raw link", () => {
    const m = formInvitationEmail(base);
    expect(m.text).toContain("Bună ziua, Maria Popescu,");
    expect(m.text).toContain("01. Consimțământ contact — cum vă putem contacta");
    expect(m.text).toContain(base.link);
    expect(m.text).toContain("Cu stimă,\nCabinet Cardio Vita");
  });

  it("works without a name or an appointment time", () => {
    const m = formInvitationEmail({ ...base, patientName: null, appointmentAt: null });
    expect(m.subject).toBe("Cabinet Cardio Vita: formulare de completat înainte de consultație");
    expect(m.html).toContain(">Bună ziua<");
  });

  it("on the demo, says so in the subject and the footer (plan Pas 7)", () => {
    const m = formInvitationEmail({ ...base, demo: true });
    expect(m.subject.startsWith("[Demo] ")).toBe(true);
    expect(m.text).toContain("Mesaj din cabinetul demo NeuralMed — date fictive.");
    expect(m.html).toContain("Mesaj din cabinetul demo NeuralMed — date fictive.");
    expect(formInvitationEmail(base).subject.startsWith("[Demo]")).toBe(false);
  });

  it("escapes every name a person typed", () => {
    const m = formInvitationEmail({
      ...base,
      practiceName: 'Cabinet "X" & <b>Y</b>',
      patientName: "Ion <script>alert(1)</script>",
    });
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<b>Y</b>");
    expect(m.html).toContain("Ion &lt;script&gt;");
    expect(m.html).toContain("Cabinet &quot;X&quot; &amp; &lt;b&gt;Y&lt;/b&gt;");
  });
});

// Minori și Aparținător (spec #1, D10): the e-mail greets the Aparținător,
// names the child, and says why the Aparținător receives it.
describe("formInvitationEmail for a minor", () => {
  const minor = {
    ...base,
    practiceName: "Clinica Sănătatea",
    patientName: "Elena Pop",
    forChild: "Andrei",
    appointmentAt: new Date("2026-10-28T08:30:00Z"),
  };

  it("names the child in the subject and the intro", () => {
    const m = formInvitationEmail(minor);
    expect(m.subject).toBe(
      "Clinica Sănătatea: formulare pentru Andrei de completat înainte de programarea din 28 octombrie",
    );
    expect(m.html).toContain("Bună ziua, Elena Pop");
    expect(m.html).toContain(
      "Clinica Sănătatea vă roagă să completați câteva formulare pentru Andrei înainte de programarea de miercuri, 28 octombrie, ora 10:30.",
    );
  });

  it("tells the Aparținător why they receive it, in the footer and the plain text", () => {
    const why = "Primiți acest e-mail ca aparținător pentru Andrei, care are o programare la Clinica Sănătatea.";
    const m = formInvitationEmail(minor);
    expect(m.html).toContain(why);
    expect(m.text).toContain(why);
    expect(m.html).not.toContain("pentru că aveți o programare");
    expect(m.text).not.toContain("pentru că aveți o programare");
    expect(formInvitationEmail(base).text).toContain("Primiți acest e-mail pentru că aveți o programare la Cabinet Cardio Vita.");
  });

  it("keeps the link and the brand images", () => {
    const m = formInvitationEmail(minor);
    expect(m.html).toMatch(/<a href="https:\/\/neuralmed\.io\/f\/p1\.abc"[^>]*>Completează formularele/);
    expect(m.text).toContain(base.link);
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/wordmark-black@2x.png"');
  });

  it("escapes the child's and the Aparținător's names", () => {
    const m = formInvitationEmail({ ...minor, forChild: "<b>Andrei</b>", patientName: 'Elena "Pop" & <i>' });
    expect(m.html).not.toContain("<b>Andrei</b>");
    expect(m.html).toContain("pentru &lt;b&gt;Andrei&lt;/b&gt;");
    expect(m.html).toContain("aparținător pentru &lt;b&gt;Andrei&lt;/b&gt;");
    expect(m.html).toContain("Elena &quot;Pop&quot; &amp; &lt;i&gt;");
  });
});

describe("formInvitationEmail in the patient portal (#88)", () => {
  const portal = { ...base, link: "https://neuralmed.io/portal/programari/a1#formulare", via: "portal" as const };

  it("leads the button into the portal and says how to sign in, without a password", () => {
    const m = formInvitationEmail(portal);
    expect(m.subject).toBe(formInvitationEmail(base).subject);
    expect(m.html).toMatch(/<a href="https:\/\/neuralmed\.io\/portal\/programari\/a1#formulare"[^>]*>Completează în portal/);
    expect(m.html).toContain("Portalul pacientului · intrați cu un cod pe email");
    expect(m.html).toContain("Nu aveți nevoie de parolă.");
    expect(m.html).toContain("Deschideți portalul de aici");
    // No key in this link: nothing «personal» to warn about.
    expect(m.html).not.toContain("Link personal");
    expect(m.html).not.toContain("nu îl redirecționați");
    expect(m.text).toContain("Completați formularele în portalul pacientului:\nhttps://neuralmed.io/portal/programari/a1#formulare");
    expect(m.text).not.toContain("Link personal");
  });

  it("keeps the QR for the cabinet's tablet", () => {
    const m = formInvitationEmail(portal);
    expect(m.html).toContain('src="cid:formulare-qr"');
    expect(m.text).toContain("tableta cabinetului");
  });

  it("escapes what a person typed", () => {
    const m = formInvitationEmail({ ...portal, practiceName: "Cabinet <b>X</b>", patientName: "Ana <script>" });
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("Cabinet &lt;b&gt;X&lt;/b&gt;");
  });
});
