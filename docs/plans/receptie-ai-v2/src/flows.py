"""Generates the inline SVG flow diagrams for docs/plans/receptie-ai-v2/index.html.

Each flow is a list of nodes on a grid (col, row) plus edges. Labels use explicit
line breaks ("\n") because SVG text does not wrap.
"""
from html import escape

COL_W, ROW_H, NODE_W, LINE_H, PAD_Y = 280, 96, 214, 16, 12
MARGIN = 30
TOP = 56


def node_h(label):
    return PAD_Y * 2 + LINE_H * len(label.split("\n"))


def layout(nodes):
    pos = {}
    for n in nodes:
        x = MARGIN + n["col"] * COL_W + (COL_W - NODE_W) / 2
        y = TOP + n["row"] * ROW_H
        h = node_h(n["label"])
        pos[n["id"]] = dict(x=x, y=y, w=NODE_W, h=h, cx=x + NODE_W / 2, cy=y + h / 2)
    return pos


def overlap_y(a, b):
    top, bot = max(a["y"], b["y"]), min(a["y"] + a["h"], b["y"] + b["h"])
    return (top + bot) / 2 if bot > top else a["cy"]


def edge_path(a, b, mode):
    if mode == "h":  # same row, left to right
        y = overlap_y(a, b)
        return f"M{a['x']+a['w']},{y} L{b['x']},{y}", ((a["x"] + a["w"] + b["x"]) / 2, y - 8)
    if mode in ("back-left", "back-right"):
        if mode == "back-left":
            lane = min(a["x"], b["x"]) - 18
            sx, tx = a["x"], b["x"]
        else:
            lane = max(a["x"] + a["w"], b["x"] + b["w"]) + 18
            sx, tx = a["x"] + a["w"], b["x"] + b["w"]
        d = f"M{sx},{a['cy']} L{lane},{a['cy']} L{lane},{b['cy']} L{tx},{b['cy']}"
        return d, (lane, (a["cy"] + b["cy"]) / 2)
    if mode == "loop-top":  # same row, b left of a: arc above
        top = min(a["y"], b["y"]) - 22
        d = f"M{a['cx']},{a['y']} L{a['cx']},{top} L{b['cx']},{top} L{b['cx']},{b['y']}"
        return d, ((a["cx"] + b["cx"]) / 2, top - 6)
    if mode == "fan":  # source right side -> lane -> target left side
        sx, tx = a["x"] + a["w"], b["x"]
        lane = sx + 30
        d = f"M{sx},{a['cy']} L{lane},{a['cy']} L{lane},{b['cy']} L{tx},{b['cy']}"
        return d, ((lane + tx) / 2, b["cy"] - 9)
    if mode == "side":  # from source side straight across then down/up into target top
        if b["cx"] > a["cx"]:
            sx = a["x"] + a["w"]
        else:
            sx = a["x"]
        if b["y"] < a["y"] + a["h"] and a["y"] < b["y"] + b["h"]:
            y = overlap_y(a, b)
            tx = b["x"] if b["cx"] > a["cx"] else b["x"] + b["w"]
            return f"M{sx},{y} L{tx},{y}", ((sx + tx) / 2, y - 8)
        d = f"M{sx},{a['cy']} L{b['cx']},{a['cy']} L{b['cx']},{b['y']}"
        return d, ((sx + b["cx"]) / 2, a["cy"] - 8)
    # default: down (elbow if columns differ)
    sy, ty = a["y"] + a["h"], b["y"]
    if abs(a["cx"] - b["cx"]) < 2:
        return f"M{a['cx']},{sy} L{b['cx']},{ty}", (a["cx"] + 6, (sy + ty) / 2)
    my = (sy + ty) / 2
    d = f"M{a['cx']},{sy} L{a['cx']},{my} L{b['cx']},{my} L{b['cx']},{ty}"
    return d, ((a["cx"] + b["cx"]) / 2, my - 6)


def render(flow_id, title, nodes, edges, extra=""):
    pos = layout(nodes)
    max_x = max(p["x"] + p["w"] for p in pos.values()) + MARGIN + 30
    max_y = max(p["y"] + p["h"] for p in pos.values()) + MARGIN
    out = [
        f'<svg class="flow" id="{flow_id}" viewBox="0 0 {max_x:.0f} {max_y:.0f}" role="img" '
        f'aria-labelledby="{flow_id}-t"><title id="{flow_id}-t">{escape(title)}</title>',
        '<defs><marker id="arr-' + flow_id + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" '
        'markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="arrowhead"/></marker></defs>',
        extra,
    ]
    labels = []
    for e in edges:
        a, b = pos[e["from"]], pos[e["to"]]
        d, (lx, ly) = edge_path(a, b, e.get("mode", "down"))
        eid = f"{flow_id}-e-{e['from']}-{e['to']}"
        cls = "edge" + (" edge-alt" if e.get("alt") else "")
        out.append(
            f'<path id="{eid}" class="{cls}" d="{d}" marker-end="url(#arr-{flow_id})">'
            f'<title>{escape(e.get("label") or (e["from"] + " → " + e["to"]))}</title></path>'
        )
        if e.get("label"):
            w = 7.2 * len(e["label"]) + 12
            labels.append(
                f'<g class="elabel" id="{eid}-l"><rect x="{lx - w/2:.0f}" y="{ly - 11:.0f}" width="{w:.0f}" height="18"/>'
                f'<text x="{lx:.0f}" y="{ly + 2:.0f}" text-anchor="middle">{escape(e["label"])}</text></g>'
            )
    for n in nodes:
        p = pos[n["id"]]
        kind = n.get("kind", "step")
        nid = f"{flow_id}-{n['id']}"
        lines = n["label"].split("\n")
        tspans = "".join(
            f'<tspan x="{p["cx"]:.0f}" dy="{0 if i == 0 else LINE_H}">{escape(l)}</tspan>' for i, l in enumerate(lines)
        )
        ty = p["y"] + PAD_Y + 12
        out.append(
            f'<g class="node {kind}" id="{nid}"><title>{escape(n.get("title") or n["label"].replace(chr(10), " "))}</title>'
            f'<rect x="{p["x"]:.0f}" y="{p["y"]:.0f}" width="{p["w"]:.0f}" height="{p["h"]:.0f}"/>'
            f'<text x="{p["cx"]:.0f}" y="{ty:.0f}" text-anchor="middle">{tspans}</text></g>'
        )
    out.extend(labels)
    out.append("</svg>")
    return "\n".join(out)


def N(id, col, row, label, kind="step", title=None):
    return dict(id=id, col=col, row=row, label=label, kind=kind, title=title)


def E(a, b, label=None, mode="down", alt=False):
    return {"from": a, "to": b, "label": label, "mode": mode, "alt": alt}


FLOWS = {}

# 1. Lifecycle -----------------------------------------------------------------
FLOWS["lifecycle"] = render(
    "f-ciclu",
    "Ciclul unui apel",
    [
        N("salut", 0, 0, "1 · Salut (fix, din cod)\nO singură prezentare\n+ mențiunea AI", "code"),
        N("intentie", 1, 0, "2 · Ce dorește?\nrouter de intenție"),
        N("ident", 2, 0, "3 · Identificare\ndoar dacă scenariul\no cere (—, C, V)"),
        N("flux", 3, 0, "4 · Fluxul scenariului\nprogramare, anulare,\ninfo, mesaj…"),
        N("mai", 4, 0, "5 · „Vă mai pot\najuta cu ceva?”", "decision"),
        N("end", 5, 0, "6 · Rămas-bun scurt\nend_call", "end"),
        N("guard", 2, 1.5, "Verificat în cod la FIECARE replică:\nurgență → 112 · „vreau un om” → transfer\ntăcere → reformulează · injection → frază fixă", "code"),
    ],
    [
        E("salut", "intentie", mode="h"),
        E("intentie", "ident", mode="h"),
        E("ident", "flux", mode="h"),
        E("flux", "mai", mode="h"),
        E("mai", "end", "nu", mode="h"),
        E("mai", "intentie", "da, mai vreau ceva (identitatea rămâne)", mode="loop-top", alt=True),
    ],
)

# 2. Router --------------------------------------------------------------------
_r = [
    ("urg", "Urgență → linia 112\n(cod, fără LLM) · S10", "danger", "urgență"),
    ("info", "Informații · §4.2\nfără identificare", "step", "informații"),
    ("prog", "Programare nouă · §4.3\nidentificare nivel C", "step", "programare"),
    ("modif", "Anulare / mutare / „când am?”\nidentificare nivel V", "step", "modificare"),
    ("mesaj", "Rețetă, rezultate, întârziere,\nreclamație → mesaj · §4.7", "step", "cerere pt. cabinet"),
    ("om", "„Vreau un om” → transfer\nsau mesaj · §4.7", "step", "cere un om"),
    ("neclar", "„Doriți o programare, o\nmodificare sau o informație?”", "say", "neclar"),
    ("off", "„Vă pot ajuta doar cu programări\nși informații.” (3× → end_call)", "danger", "în afara ariei"),
]
FLOWS["router"] = render(
    "f-router",
    "Routerul de intenție",
    [N("q", 0, 3, "Ce dorește apelantul?\n(prima frază)", "decision")]
    + [N(k, 2, i, lab, kind) for i, (k, lab, kind, _) in enumerate(_r)],
    [E("q", k, cond, mode="fan") for k, _, _, cond in _r],
)

# 3. Identification -------------------------------------------------------------
FLOWS["ident"] = render(
    "f-ident",
    "Identificarea apelantului",
    [
        N("lookup", 1, 0, "Serverul caută telefonul în\npacienți (înainte de salut)", "code"),
        N("known", 1, 1, "Telefonul e cunoscut?", "decision"),
        N("askname", 0, 2, "„Pe ce nume…?”\nconfirm_identity(nume)", "tool"),
        N("newname", 2, 2, "Pacient nou:\n„Pe ce nume fac programarea?”", "say"),
        N("match", 0, 3, "Numele se potrivește\ncu o fișă de pe telefon?", "decision"),
        N("clear", 2, 3, "Nume neclar? → recitește\n(a 2-a oară: pe litere)", "say"),
        N("ok", 0, 4.4, "✓ Verificat\nfolosește numele; programări\ndezvăluite doar acum", "end"),
        N("who", 1, 4.4, "„Este pentru dumneavoastră\nsau pentru altcineva?”", "say"),
        N("phone", 2, 4.4, "Telefon WhatsApp: confirmă\nnumărul din apel (…456)\nsau cere-l dacă e ascuns", "say"),
        N("proxy", 1, 5.8, "Altcineva → S3: pacient =\nnumele spus; contact =\napelantul; nu dezvălui nimic"),
        N("email", 2, 5.8, "Email: o singură dată,\nopțional; refuz → „Nu e\nnicio problemă.”", "say"),
        N("pre", 2, 7.1, "Pre-pacient: fișă stub +\nformular pre-consultație\npe WhatsApp după programare", "end"),
        N("old", 3, 3, "„Am mai fost, de pe alt\nnumăr” → nr. vechi + an\nnaștere (verifică serverul)", "tool"),
    ],
    [
        E("lookup", "known"),
        E("known", "askname", "da"),
        E("known", "newname", "nu"),
        E("askname", "match"),
        E("newname", "clear"),
        E("match", "ok", "da"),
        E("match", "who", "nu"),
        E("clear", "phone"),
        E("who", "proxy", "altcineva"),
        E("who", "phone", "eu", mode="side"),
        E("phone", "email"),
        E("email", "pre"),
        E("newname", "old", "a mai fost", mode="side", alt=True),
    ],
)

# 4. Booking --------------------------------------------------------------------
FLOWS["booking"] = render(
    "f-prog",
    "Programare",
    [
        N("spec", 1, 0, "Specialitate și tip de vizită\n(implicite dacă există unul)"),
        N("doc", 1, 1, "Medic: numit / unic /\n„aveți o preferință?”"),
        N("day", 1, 2, "„Ce zi v-ar conveni?”\n(mâine, joi viitoare…)", "say"),
        N("avail", 1, 3, "check_availability(zi, în jurul\norei) → cel mult 3 ore", "tool"),
        N("free", 1, 4, "Ora cerută e liberă?", "decision"),
        N("near", 2, 4, "„La zece nu mai e liber.\nPot la nouă și jumătate\nsau la unsprezece.”", "say"),
        N("full", 0, 4, "Ziua e plină →\n„Cea mai apropiată zi\nliberă e vineri.”", "say"),
        N("idc", 1, 5.2, "Identificare nivel C\n(dacă nu s-a făcut)"),
        N("stage", 1, 6.2, "stage_booking\nserverul reverifică slotul", "tool"),
        N("taken", 2, 6.2, "Ocupat între timp (S21)\n→ alternative", "say"),
        N("read", 1, 7.3, "O SINGURĂ citire:\n„Deci, Ion Popescu, consultație\ncu dr. Rădulescu, joi la zece.\nConfirmați?”", "say"),
        N("ans", 1, 8.8, "Răspunsul apelantului", "decision"),
        N("change", 0, 8.8, "„nu, altă zi/oră”\nsau „da, dar…” →\nînapoi la zi", "say"),
        N("no", 2, 8.8, "„nu” → „Nu am făcut\nprogramarea. Vă mai\npot ajuta cu ceva?”", "say"),
        N("commit", 1, 9.9, "commit_action →\n„Gata, v-am programat.”", "end"),
        N("after", 1, 10.9, "După apel: WhatsApp cu confirmarea\n+ linkul formularului de pre-consult", "code"),
    ],
    [
        E("spec", "doc"),
        E("doc", "day"),
        E("day", "avail"),
        E("avail", "free"),
        E("free", "idc", "da → „La zece e liber.”"),
        E("free", "near", "nu", mode="side"),
        E("free", "full", "zi plină", mode="side"),
        E("near", "idc", "alege"),
        E("full", "day", "altă zi", mode="back-left", alt=True),
        E("idc", "stage"),
        E("stage", "read", "ok"),
        E("stage", "taken", "CONFLICT", mode="side"),
        E("taken", "free", "", mode="back-right", alt=True),
        E("read", "ans"),
        E("ans", "commit", "„da” clar"),
        E("ans", "change", mode="side"),
        E("ans", "no", mode="side"),
        E("change", "day", "", mode="back-left", alt=True),
        E("commit", "after"),
    ],
)

# 5. Cancel ---------------------------------------------------------------------
FLOWS["cancel"] = render(
    "f-anulare",
    "Anulare",
    [
        N("id", 1, 0, "Identificare nivel V\n(confirm_identity)", "tool"),
        N("list", 1, 1, "list_my_appointments\n(refuzat fără verificare)", "tool"),
        N("count", 1, 2, "Câte programări viitoare?", "decision"),
        N("zero", 0, 2, "0 → „Nu găsesc programări\npe numele dumneavoastră.”\n→ S18 sau mesaj", "say"),
        N("many", 2, 2, "mai multe → enumeră\n(cel mult 3) → „Pe care?”", "say"),
        N("limit", 1, 3.3, "Mai puțin de minHoursBefore\npână la programare?", "decision"),
        N("msg", 2, 3.3, "„Nu o pot anula eu.\nVă las un mesaj pentru\ncabinet?” → §4.7", "say"),
        N("offer", 1, 4.5, "O singură ofertă:\n„O mutăm în altă zi\nîn loc să o anulăm?”", "say"),
        N("resch", 2, 4.5, "da → Reprogramare §4.5"),
        N("stage", 1, 5.8, "stage_cancellation\n(fără întrebare despre motiv)", "tool"),
        N("read", 1, 6.8, "„Anulez programarea de joi,\nde la ora zece. Confirmați?”", "say"),
        N("commit", 1, 7.9, "da → commit_action →\n„Gata, am anulat-o.”", "end"),
    ],
    [
        E("id", "list"),
        E("list", "count"),
        E("count", "zero", "0", mode="side"),
        E("count", "many", "≥2", mode="side"),
        E("count", "limit", "1"),
        E("many", "limit", "alege"),
        E("limit", "msg", "da", mode="side"),
        E("limit", "offer", "nu"),
        E("offer", "resch", "da", mode="side"),
        E("offer", "stage", "nu"),
        E("stage", "read"),
        E("read", "commit"),
    ],
)

# 6. Reschedule -----------------------------------------------------------------
FLOWS["resched"] = render(
    "f-mutare",
    "Reprogramare",
    [
        N("id", 0, 0, "Identificare V\n+ list_my_appointments\n+ alege programarea", "tool"),
        N("limit", 1, 0, "Sub limita de ore?\nda → mesaj pentru cabinet", "decision"),
        N("new", 2, 0, "Noua zi și oră: ca la\nprogramare (păstrează\nmedicul și tipul)"),
        N("stage", 3, 0, "stage_reschedule\n(reverifică slotul)", "tool"),
        N("read", 2, 1.4, "„Mut programarea de joi de\nla zece pe vineri la ora\nunsprezece. Confirmați?”", "say"),
        N("commit", 3, 1.4, "da → commit_action →\n„Gata, am mutat-o.”", "end"),
    ],
    [
        E("id", "limit", mode="h"),
        E("limit", "new", "nu", mode="h"),
        E("new", "stage", mode="h"),
        E("stage", "read"),
        E("read", "commit", "da", mode="h"),
    ],
)

# 7. Message / transfer ---------------------------------------------------------
FLOWS["handoff"] = render(
    "f-mesaj",
    "Mesaj și transfer",
    [
        N("ask", 1, 0, "Cere un om / rețetă / rezultate /\nîntârziere / reclamație / eroare"),
        N("can", 1, 1, "Transfer posibil? (în program,\ncabinetul are telefon, nu e demo,\napelantul vrea un om)", "decision"),
        N("tr", 0, 2.3, "„Vă fac legătura cu\nrecepția.” transfer_to_human\n(rezumat pentru staff)", "tool"),
        N("ans", 0, 3.6, "A răspuns cineva\nîn ~20 de secunde?", "decision"),
        N("done", 0, 4.7, "✓ Conectat cu recepția", "end"),
        N("take", 1, 4.7, "take_message(motiv, detalii,\ntelefon confirmat, urgent?)", "tool"),
        N("say", 1, 5.8, "„Am transmis mesajul. Cabinetul\nvă sună {astăzi | mâine}.”", "say"),
        N("close", 1, 6.8, "„Vă mai pot ajuta?” → end_call", "end"),
    ],
    [
        E("ask", "can"),
        E("can", "tr", "da"),
        E("can", "take", "nu"),
        E("tr", "ans"),
        E("ans", "done", "da"),
        E("ans", "take", "nu", mode="side"),
        E("take", "say"),
        E("say", "close"),
    ],
)

# 8. Guardrails -----------------------------------------------------------------
FLOWS["guard"] = render(
    "f-guard",
    "Cele patru niveluri de guardrails",
    [
        N("in", 0, 0, "Apelantul vorbește\n(transcriere STT)"),
        N("l1", 1, 0, "Nivel 1 · înainte de model\nurgență · cere om ·\ninjection · abuz", "code"),
        N("l2", 2, 0, "Nivel 2 · promptul\npolitică + frază de\nrezervă pentru fiecare „nu”", "step"),
        N("l3", 3, 0, "Nivel 3 · după model\nacțiune fără commit · sfat\nmedical · date · ore inventate", "code"),
        N("out", 4, 0, "TTS → apelantul aude", "end"),
        N("l4", 2, 1.5, "Nivel 4 · tool-urile se verifică singure\nidentitate verificată · proprietar · stagedId\nvalid · limite de scrieri și apeluri", "code"),
        N("short", 1, 1.5, "Răspuns fix\n(fără LLM)", "danger"),
        N("block", 3, 1.5, "Replică blocată →\nrefăcută / frază de\nrezervă + log", "danger"),
    ],
    [
        E("in", "l1", mode="h"),
        E("l1", "l2", "trece", mode="h"),
        E("l2", "l3", mode="h"),
        E("l3", "out", "trece", mode="h"),
        E("l1", "short", "prins"),
        E("l2", "l4", "tool call"),
        E("l3", "block", "prins"),
    ],
)

if __name__ == "__main__":
    import json, sys
    json.dump(FLOWS, sys.stdout)
