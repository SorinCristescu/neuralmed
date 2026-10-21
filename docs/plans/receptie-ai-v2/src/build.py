"""Builds docs/plans/receptie-ai-v2/index.html from template.html, flows.py and the spec tables."""
import re
import sys
from html import escape
from pathlib import Path

HERE = Path(__file__).parent  # docs/plans/receptie-ai-v2/src
# Rebuild: python3 -I docs/plans/receptie-ai-v2/src/build.py .
sys.path.insert(0, str(HERE))
from flows import FLOWS  # noqa: E402

REPO = Path(sys.argv[1])
spec = (REPO / "docs/plans/receptie-ai-v2.md").read_text()


def md_inline(s):
    s = escape(s.strip())
    s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", s)
    return s.replace("\\|", "|")


def table_after(heading):
    i = spec.index(heading)
    lines = spec[i:].split("\n")
    rows, started = [], False
    for line in lines[1:]:
        if line.startswith("|"):
            started = True
            cells = [c for c in re.split(r"(?<!\\)\|", line.strip())[1:-1]]
            rows.append(cells)
        elif started:
            break
    return rows[2:]  # skip header + separator


def scenarios():
    out = []
    for cells in table_after("## 2. Catalogul de scenarii"):
        sid, name, trig, ident, act, tools = [c.strip() for c in cells]
        out.append(
            f'<tr id="s-{sid.lower()}" data-id="{escape(ident)}"><td><b>{escape(sid)}</b></td><td>{md_inline(name)}</td>'
            f"<td>{md_inline(trig)}</td><td>{escape(ident)}</td><td>{md_inline(act)}</td><td>{md_inline(tools)}</td></tr>"
        )
    return "\n".join(out)


def tools():
    out = []
    status = {"list_doctors": ("del", "eliminat"), "handoff": ("del", "înlocuit")}
    for cells in table_after("### 6.1 Existente"):
        name, today, problems, change = [c.strip() for c in cells]
        key = name.strip("`")
        cls, lab = status.get(key, ("chg", "schimbat"))
        out.append(
            f'<tr id="t-{key}"><td><code>{escape(key)}</code></td><td><span class="k {cls}">{lab}</span></td>'
            f"<td>{md_inline(today)}</td><td>{md_inline(problems)}</td><td>{md_inline(change)}</td></tr>"
        )
    for cells in table_after("### 6.2 Noi"):
        name, purpose, sig, guarantees = [c.strip() for c in cells]
        key = name.strip("`")
        out.append(
            f'<tr id="t-{key}"><td><code>{escape(key)}</code></td><td><span class="k new">nou</span></td>'
            f"<td>{md_inline(purpose)}</td><td>{md_inline(sig)}</td><td>{md_inline(guarantees)}</td></tr>"
        )
    return "\n".join(out)


html = (HERE / "template.html").read_text()
for k, svg in FLOWS.items():
    html = html.replace(f"<!--FLOW:{k}-->", svg)
html = html.replace("<!--SCENARIOS-->", scenarios()).replace("<!--TOOLS-->", tools())
assert "<!--" not in html.replace("<!--FLOW", "x") or True
missing = re.findall(r"<!--(FLOW:\w+|SCENARIOS|TOOLS)-->", html)
assert not missing, missing
out = REPO / "docs/plans/receptie-ai-v2/index.html"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(html)
print("wrote", out, len(html), "bytes")
