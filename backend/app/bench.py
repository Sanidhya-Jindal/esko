"""Error-injection test bench.

Takes the sample carton, injects one known error at a time into the real PDF
(the text is swapped in place, in the original font where it has the glyphs),
re-runs the code checks and measures:
  - caught:     the target rule flags it (status fail/review, and either it passed
                before or its message now differs)
  - collateral: any OTHER rule whose status changed (false alarms caused by the edit)

Run:  cd backend && python -m app.bench        -> prints a table, writes bench/results.json
"""
import json
import time
from pathlib import Path

import pymupdf

from . import engine, fixer, parse
from . import spec as spec_mod

ROOT = Path(__file__).resolve().parent.parent
PDF = ROOT / "data" / "berry_crunch_us_carton.pdf"
XLSX = ROOT / "data" / "berry_crunch_us_content_sheet.xlsx"
OUT = ROOT / "bench"

# (name, find, replace, target rule ids, panel filter)
MUTATIONS = [
    ("Storage text changed", "cool, dry place", "warm place", ["CO-SPEC-03"], None),
    ("Marketing copy typo", "tail fins", "tail fin", ["CO-SPEC-04"], None),
    ("Allergen swapped", "Brazil Nuts", "Peanuts", ["CO-SPEC-02"], None),
    ("Net quantity changed", "480g", "450g", ["CO-SPEC-06"], None),
    ("Servings changed", "8 servings", "6 servings", ["CO-SPEC-08"], None),
    ("%DV footnote reworded", "Daily Value (DV) tells", "Daily Value shows", ["FDA-NF-07"], None),
    ("Ingredient % out of order", "Honey (1%)", "Honey (97%)", ["FDA-ING-01"], None),
    ("Total Sugars 18g → 81g", "Total Sugars 18g", "Total Sugars 81g", ["FDA-NF-04"], None),
    ("Saturated Fat 5g → 9g", "Saturated Fat 5g", "Saturated Fat 9g", ["FDA-NF-03"], None),
    ("Calories 166 → 266", "166", "266", ["FDA-NF-02"], None),
]

# Other rules that SHOULD react to an injected error (a real knock-on effect, not a false alarm)
RELATED = {"Saturated Fat 5g → 9g": ["FDA-NF-04"]}   # saturated + trans fat now exceed total fat


def _status(findings):
    return {f["rule_id"]: (f["status"], f["message"]) for f in findings}


def inject(src: Path, find: str, repl: str, panel: str | None, out: Path) -> int:
    """Swap `find` for `repl` in every visible run that contains it. Returns runs changed."""
    art = parse.load(str(src))
    doc = pymupdf.open(str(src))
    page = doc[0]
    pname = art.pdp.name if panel == "pdp" and art.pdp else panel
    runs = [r for r in art.visible_runs() if find in r.text and (pname is None or r.panel == pname)]
    for r in runs:
        text = r.text.replace(find, repl).strip()
        if r.rect.height > 1.6 * r.size:   # wrapped paragraph: reflow it whole (header + body) like the Fix Agent
            group = [x for x in art.visible_runs() if x.id.split(".")[0] == r.id.split(".")[0]]
            fixer._apply(doc, art, {"op": "replace_block", "runs": [x.id for x in group],
                                    "text": "".join(x.text for x in group).replace(find, repl).strip()})
            continue
        buf, _ = fixer._font(doc, page, r, text, "body")   # single line: swap in place, left-aligned
        width = pymupdf.Font(fontbuffer=buf).text_length(text, fontsize=r.size)
        fixer._remove_runs(doc, [r])
        arch = pymupdf.Archive()
        arch.add(buf, "body")
        css = ("@font-face{font-family:body;src:url(body);}"
               f"*{{font-family:body;font-size:{r.size:.2f}px;line-height:{r.rect.height:.2f}px;"
               f"color:{fixer._hex(r.color)};margin:0;padding:0;white-space:nowrap;}}")
        box = pymupdf.Rect(r.rect.x0, r.rect.y0 - 0.5, r.rect.x0 + width + 2, r.rect.y1 + 1.5)
        page.insert_htmlbox(box, fixer._esc(text), css=css, archive=arch, scale_low=1, oc=fixer._design_layer(doc))
    doc.save(str(out), garbage=3, deflate=True)
    return len(runs)


def main():
    OUT.mkdir(exist_ok=True)
    books = engine.load_rulebooks()
    spec = spec_mod.load(str(XLSX))
    base = _status(engine.run_code_checks(parse.load(str(PDF)), spec, books)[0])
    rows = []
    for name, find, repl, targets, panel in MUTATIONS:
        t0 = time.time()
        out = OUT / "mutated.pdf"
        try:
            n = inject(PDF, find, repl, panel, out)
        except fixer.FixError as e:
            rows.append({"name": name, "error": str(e), "targets": targets})
            continue
        if not n:
            rows.append({"name": name, "error": f"text “{find}” not found", "targets": targets})
            continue
        now = _status(engine.run_code_checks(parse.load(str(out)), spec, books)[0])
        caught = all(now.get(t, ("pass", ""))[0] in ("fail", "review")
                     and (base.get(t, ("pass", ""))[0] == "pass" or now[t][1] != base[t][1]) for t in targets)
        changed = sorted(rid for rid in now.keys() | base.keys()
                         if rid not in targets and now.get(rid, ("—",))[0] != base.get(rid, ("—",))[0])
        related = [rid for rid in changed if rid in RELATED.get(name, [])]
        collateral = [rid for rid in changed if rid not in related]
        rows.append({"name": name, "change": f"“{find}” → “{repl}”", "targets": targets,
                     "before": [base.get(t, ("—",))[0] for t in targets], "after": [now.get(t, ("—",))[0] for t in targets],
                     "message": now.get(targets[0], ("", ""))[1], "caught": caught, "related": related, "collateral": collateral,
                     "seconds": round(time.time() - t0, 2)})
    (OUT / "mutated.pdf").unlink(missing_ok=True)
    ok = [r for r in rows if "error" not in r]
    summary = {"mutations": len(rows), "injected": len(ok), "caught": sum(r["caught"] for r in ok),
               "false_alarms": sum(len(r["collateral"]) for r in ok), "rows": rows}
    (OUT / "results.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    for r in rows:
        if "error" in r:
            print(f"  SKIP  {r['name']}: {r['error']}")
        else:
            print(f"  {'CAUGHT' if r['caught'] else 'MISSED'}  {r['name']:<28} {r['targets'][0]:<11} "
                  f"{r['before'][0]}→{r['after'][0]:<7} related={r['related']} false_alarms={r['collateral']}")
    print(f"\nCaught {summary['caught']}/{summary['injected']} injected errors, {summary['false_alarms']} false alarms")


if __name__ == "__main__":
    main()
