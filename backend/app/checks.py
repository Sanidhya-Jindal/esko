"""Deterministic checks. Each returns a list of findings (dicts).

Only these code checks may return a definite "fail": they rely on facts
read from the PDF (text, geometry, ink) and arithmetic, never on guessing.
"""
from __future__ import annotations

import difflib
import math
import re

import pymupdf

from . import parse

# ---------------------------------------------------------------- finding helpers
def finding(rule, status, message, evidence=None, expected=None, found=None,
            method="code", fix=None, details=None, confidence=None):
    return {
        "rule_id": rule["id"], "title": rule["title"], "category": rule.get("category", "Other"),
        "severity": rule.get("severity", "major"), "status": status, "message": message,
        "why": rule.get("why", ""), "source": rule.get("source", {}), "method": method,
        "evidence": evidence or [], "expected": expected, "found": found, "fix": fix,
        "details": details, "confidence": confidence, "rulebook": rule.get("rulebook"),
    }


def ev(obj, label="", art=None, text=None):
    """Evidence item: a box on the artwork with what we saw there."""
    if isinstance(obj, parse.Run):
        return {"bbox": [round(v, 1) for v in obj.bbox], "panel": obj.panel, "text": text or obj.text.strip(),
                "label": label, "run": obj.id}
    r = pymupdf.Rect(obj)
    panel = ""
    if art:
        c = (r.tl + r.br) / 2
        panel = next((p.name for p in art.panels if p.rect.contains(c)), "")
    return {"bbox": [round(v, 1) for v in r], "panel": panel, "text": text or "", "label": label}


def _panel_name(art, key):
    if key == "pdp":
        return art.pdp.name if art.pdp else None
    if key == "info":
        return art.info_panel.name if art.info_panel else None
    return key


def norm(s: str) -> str:
    s = s.replace("’", "'").replace("“", '"').replace("”", '"').replace("—", "-")
    return re.sub(r"\s+", " ", s).strip().lower()


# ---------------------------------------------------------------- paragraphs
class Para:
    """A text block (all runs painted in one operation) with per-char boxes."""

    def __init__(self, runs):
        self.runs = runs
        self.chars = []
        for r in runs:
            if self.chars and not self.chars[-1][0].isspace() and r.chars and not r.chars[0][0].isspace():
                self.chars.append((" ", self.chars[-1][1]))   # separate text objects: keep words apart
            self.chars += r.chars
        self.text = "".join(c[0] for c in self.chars)
        r = runs[0].rect
        for x in runs[1:]:
            r |= x.rect
        self.rect = r
        self.panel = runs[0].panel

    def span_rect(self, start, end):
        boxes = [pymupdf.Rect(b) for ch, b in self.chars[start:end] if ch.strip()]
        if not boxes:
            return None
        r = boxes[0]
        for b in boxes[1:]:
            r |= b
        return r

    def span_rects(self, start, end):
        """One box per text line (so multi-line spans highlight cleanly)."""
        out, cur = [], None
        for ch, b in self.chars[start:end]:
            if not ch.strip():
                continue
            b = pymupdf.Rect(b)
            if cur is not None and abs(b.y0 - cur.y0) < 1.5 and b.x0 >= cur.x0 - 1:
                cur |= b
            else:
                if cur is not None:
                    out.append(cur)
                cur = b
        if cur is not None:
            out.append(cur)
        return out


def _grow(art, block):
    """Some tools write every line (or word) as its own text object. Add text
    of the same size that continues the block on the same or the next line."""
    hit = block[0]
    vis = [r for r in art.visible_runs() if r.panel == hit.panel and abs(r.size - hit.size) <= 0.6 and abs(r.dir[1]) < 0.05]
    rect = pymupdf.Rect(block[0].rect)
    for r in block[1:]:
        rect |= r.rect
    ids = {r.id for r in block}
    added = True
    while added:
        added = False
        for r in vis:
            if r.id in ids:
                continue
            rr = r.rect
            if rect.x0 - 2 <= rr.x0 <= rect.x1 + 1.5 * hit.size and rect.y0 - 0.5 <= rr.y0 <= rect.y1 + 0.7 * hit.size \
                    and not (HEADER_RX.match(r.text) and rr.y0 > rect.y1 - 1):
                block.append(r)
                ids.add(r.id)
                rect |= rr
                added = True
    return sorted(block, key=lambda r: (round(r.rect.y0), r.rect.x0)) if len({r.seqno for r in block}) > 1 else block


def paragraph(art, anchor: str) -> Para | None:
    hit = next((r for r in art.visible_runs() if re.search(anchor, r.text)), None) \
        or next((r for r in art.visible_runs() if re.search(anchor, r.text, re.I)), None)   # exact case first
    if not hit:
        return None
    same = [r for r in art.visible_runs() if r.seqno == hit.seqno]
    return Para(_grow(art, same))


def best_match(art, target: str) -> tuple[Para | None, float]:
    groups = {}
    for r in art.visible_runs():
        groups.setdefault(r.seqno, []).append(r)
    best, score, done = None, 0.0, set()
    t = norm(target)
    for runs in groups.values():
        if runs[0].id in done:
            continue
        runs = _grow(art, list(runs))
        done |= {r.id for r in runs}
        p = Para(runs)
        s = difflib.SequenceMatcher(None, norm(p.text), t).ratio()
        if s > score:
            best, score = p, s
    return best, score


# ---------------------------------------------------------------- text checks
def text_present(art, spec, rule):
    p = rule["params"]
    panel = _panel_name(art, p.get("panel"))
    hits = art.find(p["pattern"], panel=panel)
    if hits:
        return [finding(rule, "pass", f"Found on {hits[0].panel}: “{hits[0].text.strip()[:60]}”",
                        [ev(h, "found") for h in hits[:3]])]
    elsewhere = art.find(p["pattern"])
    msg = f"Not found on the {panel or 'artwork'}."
    if elsewhere:
        msg += f" It appears only on: {', '.join(sorted({h.panel for h in elsewhere}))}."
    evid = [ev(h, "found elsewhere") for h in elsewhere[:3]]
    if panel and art.panel(panel):
        evid.append(ev(art.panel(panel).rect, "expected here", art))
    return [finding(rule, "fail", msg, evid, expected=p["pattern"])]


def text_absent(art, spec, rule):
    p = rule["params"]
    hits = art.find(p["pattern"])
    if not hits:
        return [finding(rule, "pass", "No occurrences found.")]
    status = "review" if p.get("review") else "fail"
    out_ev = []
    for h in hits:
        m = re.search(p["pattern"], h.text, re.I)
        para = Para([h])
        rects = para.span_rects(m.start(), m.end()) if m else [h.rect]
        out_ev += [ev(r, "found", art, h.text[m.start():m.end()] if m else h.text) for r in rects]
    return [finding(rule, status, f"Found “{re.search(p['pattern'], hits[0].text, re.I).group(0)}” on {hits[0].panel}.",
                    out_ev, fix={"suggestion": "Replace with US wording, e.g. “wheat”.", "auto": False})]


HEADER_RX = re.compile(r"^\s*[A-Z][A-Z /&]{3,}:\s*")


def _diff_block(art, want, para, label_new="not in spec"):
    """Word diff of approved text vs one artwork block -> (diffs, evidence, replacement)."""
    got = para.text
    off = 0
    hm = HEADER_RX.match(got)
    if hm and not norm(want).startswith(norm(hm.group(0)).rstrip(":")[:6]):
        off = hm.end()          # artwork has a label ("DIETARY INFORMATION:") the sheet leaves out
    tok = lambda s, o=0: [(m.group(0), m.start() + o, m.end() + o) for m in re.finditer(r"[\w%().'&-]+", s)]
    a_t, b_t = tok(want), tok(got[off:], off)
    sm = difflib.SequenceMatcher(None, [norm(t[0]) for t in a_t], [norm(t[0]) for t in b_t], autojunk=False)
    diffs, evid = [], []
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == "equal":
            continue
        spec_txt = " ".join(t[0] for t in a_t[i1:i2])
        art_txt = " ".join(t[0] for t in b_t[j1:j2])
        diffs.append({"op": op, "spec": spec_txt, "artwork": art_txt})
        if j2 > j1:
            for r in para.span_rects(b_t[j1][1], b_t[j2 - 1][2]):
                evid.append(ev(r, {"replace": "differs", "insert": label_new}[op], art, art_txt))
        else:
            k = min(j1, len(b_t) - 1)
            r = para.span_rect(b_t[k][1], b_t[k][2]) if b_t else para.rect
            evid.append(ev(r, "missing near here", art, f"missing: {spec_txt}"))
    return diffs, evid, (got[:off] + want) if off else want


def _sentences(t):
    return [x.strip() for x in re.split(r"(?<=[.!?])\s+", t.strip()) if x.strip()]


def spec_match(art, spec, rule):
    p = rule["params"]
    field = p["field"]
    want = spec.get(field)
    cell = spec["_cells"].get(field)
    if not want:
        return [finding(rule, "unverified", f"The content sheet has no value for {field}.")]
    para = paragraph(art, p["anchor"]) if p.get("anchor") else None
    score = 1.0
    if para is None:
        para, score = best_match(art, want)
    if para is None or score < 0.45:
        return [finding(rule, "fail", "This approved text was not found on the artwork.", expected=want)]
    # Approved text may be split over two blocks on the pack: give sentences the
    # anchored block does not contain to the best other block.
    pairs = [[[], para]]
    for snt in _sentences(want):
        if pairs[0][0]:
            own = difflib.SequenceMatcher(None, norm(snt), norm(para.text)).ratio()
            other, sc = best_match(art, snt)
            if other and other.runs[0].seqno != para.runs[0].seqno and sc >= 0.6 and sc > own + 0.15:
                pairs.append([[snt], other])
                continue
        pairs[0][0].append(snt)
    got_all = " / ".join(pp.text.strip() for _, pp in pairs)
    diffs, evid, edits = [], [], []
    for snts, pp in pairs:
        d, e, repl = _diff_block(art, " ".join(snts), pp)
        diffs += d
        evid += e
        if d:
            edits.append({"op": "replace_block", "runs": [r.id for r in pp.runs], "text": repl, "current": pp.text.strip(),
                          "bbox": [round(v, 1) for v in pp.rect], "panel": pp.panel, "label": field.replace("_", " ").capitalize()})
    if not diffs:
        return [finding(rule, "pass", "Matches the approved content sheet word for word.",
                        [ev(pp.rect, "matches", art, pp.text.strip()[:80]) for _, pp in pairs], details={"spec_cell": cell})]
    summary = "; ".join(
        (f"“{d['spec']}” → “{d['artwork']}”" if d["op"] == "replace"
         else f"extra “{d['artwork']}”" if d["op"] == "insert" else f"missing “{d['spec']}”")
        for d in diffs[:6])
    fix = {"suggestion": f"Replace the artwork text with the approved text from the content sheet ({cell}).",
           "auto": True, "edits": edits}
    return [finding(rule, "fail", f"{len(diffs)} difference(s) from the approved text: {summary}", evid,
                    expected=want, found=got_all, fix=fix, details={"diffs": diffs, "spec_cell": cell})]


# ---------------------------------------------------------------- net quantity
NQ_RX = re.compile(r"(?i)(net\s*w(?:eigh)?t\.?\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|oz|lbs?|ml|l)\b")
US_UNITS, SI_UNITS = {"oz", "lb", "lbs"}, {"g", "kg", "ml", "l"}


def _nq_candidates(art):
    out = []
    for r in art.visible_runs():
        t = r.text.strip()
        if len(t) > 40 or "%" in t or (art.info_panel and r.panel == art.info_panel.name):
            continue
        if re.search(r"(?i)ingredient|fat|sugar|protein|salt|fibre|fiber|carb|sodium|serving", t):
            continue
        for m in NQ_RX.finditer(t):
            out.append((r, m))
    return out


def _pdp_area_sqin(art):
    r = art.pdp.rect
    return (r.width / 72) * (r.height / 72)


def _min_height_in(area):
    if area <= 5:
        return 1 / 16
    if area <= 25:
        return 1 / 8
    if area <= 100:
        return 3 / 16
    return 1 / 4 if area <= 400 else 1 / 2


def net_quantity(art, spec, rule):
    aspect = rule["params"]["aspect"]
    cands = _nq_candidates(art)
    pdp = art.pdp
    on_pdp = [(r, m) for r, m in cands if pdp and r.panel == pdp.name]
    where = ", ".join(sorted({r.panel for r, _ in cands})) or "nowhere"
    spec_nq = spec.get("net_quantity", "")
    grams = None
    mm = NQ_RX.search(spec_nq or "")
    if mm:
        grams = float(mm.group(2).replace(",", ".")) * (1000 if mm.group(3).lower() == "kg" else 1)
    oz = math.floor((grams or 0) / 28.349523125 * 10) / 10 if grams else None
    proposal = f"NET WT {oz} OZ ({int(grams)} g)" if grams else None
    pdp_ev = [ev(pdp.rect, "front panel (PDP)", art)] if pdp else []
    cand_ev = [ev(r, f"found on {r.panel}") for r, _ in cands]

    if aspect == "on_pdp":
        if on_pdp:
            return [finding(rule, "pass", f"Net quantity “{on_pdp[0][0].text.strip()}” is on the front panel.", [ev(on_pdp[0][0], "found")])]
        return [finding(rule, "fail", f"No net quantity on the front panel. It is only printed on: {where}.",
                        cand_ev + pdp_ev, expected=proposal,
                        fix={"suggestion": f"Add “{proposal}” to the bottom 30% of the front panel.", "auto": False,
                             "brief": {"element": "Net quantity statement", "location": "Front panel, bottom 30%, parallel to base",
                                       "new_value": proposal}})]
    if aspect == "bottom_30":
        if not on_pdp:
            return [finding(rule, "fail", "Cannot be met: there is no net quantity on the front panel (see FDA-NQ-01).",
                            pdp_ev, details={"depends_on": "FDA-NQ-01"})]
        limit = pdp.rect.y0 + 0.7 * pdp.rect.height
        bad = [(r, m) for r, m in on_pdp if r.bbox[1] < limit]
        if not bad:
            return [finding(rule, "pass", "Net quantity sits in the bottom 30% of the front panel.", [ev(on_pdp[0][0], "found")])]
        return [finding(rule, "fail", "Net quantity is above the bottom 30% of the front panel.",
                        [ev(r, "too high") for r, _ in bad] + [ev(pymupdf.Rect(pdp.rect.x0, limit, pdp.rect.x1, pdp.rect.y1), "bottom 30% zone", art)])]
    if aspect == "dual_units":
        units = {m.group(3).lower() for _, m in cands}
        if units & US_UNITS and units & SI_UNITS:
            return [finding(rule, "pass", "Both metric and US units are declared.", cand_ev)]
        missing = "US units (oz)" if not units & US_UNITS else "metric units (g)"
        edits = [{"op": "replace_run", "run": r.id, "find": m.group(0), "text": proposal} for r, m in cands[:1]] if proposal else []
        return [finding(rule, "fail", f"Quantity is declared only as “{cands[0][1].group(0) if cands else '-'}”; {missing} missing.",
                        cand_ev, expected=proposal, found=", ".join(m.group(0) for _, m in cands),
                        fix={"suggestion": f"Use “{proposal}” ({grams:g} g ÷ 28.35 = {grams / 28.349523125:.2f} oz, rounded down).",
                             "auto": False, "edits": edits, "why_not_auto": "The statement must move to the front panel at a larger size; that is a layout change for the designer."})]
    if aspect == "net_wt_term":
        if any(m.group(1) for _, m in cands):
            return [finding(rule, "pass", "“Net Wt” term used.", cand_ev)]
        return [finding(rule, "fail", f"Quantity “{cands[0][1].group(0) if cands else '-'}” is not introduced by “Net Wt”.",
                        cand_ev, expected=proposal, fix={"suggestion": f"Write it as “{proposal}”.", "auto": False,
                                                          "covered_by": "FDA-NQ-03"})]
    if aspect == "min_height":
        if not pdp or not cands:
            return [finding(rule, "unverified", "No net quantity statement to measure.")]
        area = _pdp_area_sqin(art)
        need_mm = _min_height_in(area) * 25.4
        r, m = (on_pdp or cands)[0]
        digit = next((c for c in m.group(2) if c.isdigit()), "0")
        rect = parse.char_rect(r, digit)
        h = parse.ink_height_mm(art, rect) if rect else None
        if h is None:
            return [finding(rule, "unverified", "Could not measure the type height.")]
        det = {"pdp_area_sq_in": round(area, 1), "required_mm": round(need_mm, 2), "measured_mm": h,
               "method": "rendered at 1200 dpi, height of the ink of the first numeral"}
        if h + 0.05 >= need_mm:
            return [finding(rule, "pass", f"Numerals measure {h} mm (minimum {need_mm:.2f} mm for a {area:.1f} sq in front panel).",
                            [ev(rect, f"{h} mm", art)], details=det)]
        return [finding(rule, "fail", f"Numerals measure {h} mm but a {area:.1f} sq in front panel needs at least {need_mm:.2f} mm (3/16 in).",
                        [ev(rect, f"measured {h} mm", art)], expected=f"≥ {need_mm:.2f} mm", found=f"{h} mm", details=det,
                        fix={"suggestion": f"Set the quantity numerals to at least {need_mm:.1f} mm tall (about {need_mm / 25.4 * 72 / 0.72:.0f} pt in this font).", "auto": False})]
    if aspect == "matches_spec":
        if not grams:
            return [finding(rule, "unverified", "The content sheet has no package size.")]
        vals = []
        for r, m in cands:
            u = m.group(3).lower()
            v = float(m.group(2).replace(",", "."))
            vals.append((r, m, v * (1000 if u == "kg" else 28.349523125 if u == "oz" else 1)))
        bad = [x for x in vals if abs(x[2] - grams) > max(1.0, 0.01 * grams)]
        if vals and not bad:
            return [finding(rule, "pass", f"Matches the content sheet ({spec_nq}).", cand_ev, details={"spec_cell": spec["_cells"].get("net_quantity")})]
        return [finding(rule, "fail", f"Artwork says {', '.join(m.group(0) for _, m, _ in bad) or 'nothing'}, content sheet says {spec_nq}.",
                        [ev(r, "differs") for r, _, _ in bad], expected=spec_nq)]
    return []


# ---------------------------------------------------------------- sizes
def min_text_height(art, spec, rule):
    p = rule["params"]
    para = paragraph(art, p["anchor"])
    if not para:
        return [finding(rule, "unverified", "Reference text block not found.")]
    run = next((r for r in para.runs if parse.char_rect(r, p.get("char", "o"))), None)
    rect = parse.char_rect(run, p.get("char", "o")) if run else None
    h = parse.ink_height_mm(art, rect) if rect else None
    if h is None:
        return [finding(rule, "unverified", "Could not measure the reference letter.")]
    need, basis = p.get("min_mm"), "1/16 in"
    if p.get("area_table") and art.pdp:   # minimum set by the display panel area in cm², e.g. FSSAI 6(3)
        area = art.pdp.rect.width * art.pdp.rect.height / (72 / 2.54) ** 2 * p.get("pdp_factor", 1)
        need = next(mm for limit, mm in p["area_table"] if limit is None or area <= limit)
        basis = f"display panel {area:.0f} cm²"
    det = {"measured_mm": h, "required_mm": need, "font": run.font, "font_size_pt": run.size, "basis": basis,
           "method": f"rendered at 1200 dpi, ink height of lowercase “{p.get('char', 'o')}”"}
    if h >= need - 0.02:
        return [finding(rule, "pass", f"Lowercase “o” measures {h} mm (minimum {need:.2f} mm).", [ev(rect, f"{h} mm", art)], details=det)]
    scale = need / h
    return [finding(rule, "fail",
                    f"Lowercase “o” in the {para.text.split(':')[0].strip().title()} text measures {h} mm; the minimum is {need:.2f} mm ({basis}).",
                    [ev(rect, f"measured {h} mm", art), ev(para.rect, f"{run.font} {run.size:g} pt", art)],
                    expected=f"≥ {need:.2f} mm", found=f"{h} mm", details=det,
                    fix={"suggestion": f"Increase this text from {run.size:g} pt to at least {math.ceil(run.size * scale * 2) / 2:g} pt.", "auto": False})]


def min_font_pt(art, spec, rule):
    lim = rule["params"]["min_pt"]
    small = [r for r in art.visible_runs() if r.size + 0.05 < lim and len(r.text.strip()) > 2]
    if not small:
        return [finding(rule, "pass", f"No text below {lim:g} pt.")]
    return [finding(rule, "fail", f"{len(small)} text element(s) below {lim:g} pt: " +
                    ", ".join(f"“{r.text.strip()[:24]}” {r.size:g} pt" for r in small[:6]),
                    [ev(r, f"{r.size:g} pt") for r in small])]


def info_panel_placement(art, spec, rule):
    allowed = {n for n in (art.pdp and art.pdp.name, art.info_panel and art.info_panel.name) if n}
    out_ev, msgs = [], []
    for label, rx in rule["params"]["fields"].items():
        para = paragraph(art, rx)
        if para and para.panel not in allowed:
            msgs.append(f"{label} is on the {para.panel}")
            out_ev.append(ev(para.rect, f"{label} on {para.panel}", art))
    if not msgs:
        return [finding(rule, "pass", "Required information sits on the front or information panel.")]
    if art.info_panel:
        out_ev.append(ev(art.info_panel.rect, "information panel", art))
    return [finding(rule, "review",
                    "; ".join(msgs) + f", not on the information panel ({art.info_panel.name if art.info_panel else '?'}). "
                    "Alternate placement is allowed only in specific cases, so a regulatory reviewer should confirm.",
                    out_ev)]


# ---------------------------------------------------------------- business / ingredients / allergens
def address(art, spec, rule):
    hits = art.find(r"produced by|manufactured (for|by)|distributed by|packed (for|by)")
    if not hits:
        return [finding(rule, "fail", "No “Manufactured by / Distributed by” statement found.",
                        fix={"suggestion": "Add the company name, city, state and ZIP.", "auto": False,
                             "needs_input": "What is the company's street address, city, state and ZIP code?"})]
    txt = " ".join(h.text for h in hits)
    if re.search(r"\b[A-Z]{2}\s*\d{5}(-\d{4})?\b", txt):
        return [finding(rule, "pass", "Name and address found.", [ev(h, "found") for h in hits])]
    return [finding(rule, "fail", f"“{hits[0].text.strip()}” has no city, state or ZIP code.",
                    [ev(h, "no address") for h in hits], expected="Company name + city, state ZIP",
                    fix={"suggestion": "Add the place of business, e.g. “DANCING FISH GRANOLA CO., <city>, <ST> <ZIP>”.",
                         "auto": False, "needs_input": "What is the company's city, state and ZIP code?"})]


def ingredient_order(art, spec, rule):
    para = paragraph(art, r"^\s*INGREDIENTS")
    if not para:
        return [finding(rule, "unverified", "Ingredient list not found.")]
    pcts = [(float(m.group(1)), m.start(), m.end()) for m in re.finditer(r"\((\d+(?:\.\d+)?)\s*%\)", para.text)]
    bad = [(a, b) for a, b in zip(pcts, pcts[1:]) if b[0] > a[0]]
    if not bad:
        return [finding(rule, "pass", f"Declared percentages are in descending order ({', '.join(f'{p[0]:g}%' for p in pcts)}).",
                        [ev(para.span_rect(p[1], p[2]), f"{p[0]:g}%", art) for p in pcts])]
    return [finding(rule, "fail", "Percentages go up: " + ", ".join(f"{a[0]:g}% then {b[0]:g}%" for a, b in bad),
                    [ev(para.span_rect(b[1], b[2]), "out of order", art) for _, b in bad])]


ALLERGENS = {
    "almond": "tree nut", "pecan": "tree nut", "walnut": "tree nut", "cashew": "tree nut", "hazelnut": "tree nut",
    "brazil nut": "tree nut", "pistachio": "tree nut", "macadamia": "tree nut", "peanut": "peanut", "milk": "milk",
    "egg": "egg", "wheat": "wheat", "soy": "soy", "sesame": "sesame", "fish": "fish", "shrimp": "shellfish",
}


def allergen_advisory(art, spec, rule):
    ing = paragraph(art, r"^\s*INGREDIENTS")
    alg = paragraph(art, r"^\s*ALLERGEN")
    if not ing or not alg:
        return [finding(rule, "unverified", "Ingredient list or allergen statement not found.")]
    ing_t = ing.text.lower()
    present = {k for k in ALLERGENS if re.search(rf"\b{k}s?\b", ing_t)}
    bad, evid = [], []
    for m in re.finditer(r"may\s+contain\s+([a-z ]+?)(?=,|\.| or |$)", alg.text, re.I):
        item = m.group(1).strip().lower()
        key = next((k for k in present if item.startswith(k)), None)
        if key:
            bad.append(item)
            evid += [ev(r, "says “may contain”", art, alg.text[m.start():m.end()]) for r in alg.span_rects(m.start(), m.end())]
            im = re.search(rf"\b{key}s?\b", ing.text, re.I)
            evid += [ev(r, "but it is an ingredient", art, im.group(0)) for r in ing.span_rects(im.start(), im.end())]
    if not bad:
        return [finding(rule, "pass", "No intentional ingredient is labelled as “may contain”.", [ev(alg.rect, "allergen statement", art)])]
    approved = (spec.get("ingredients") or ing.text).lower()   # the approved recipe decides what is "contained"
    contains = sorted({k + "s" for k in ALLERGENS if ALLERGENS[k] == "tree nut" and re.search(rf"\b{k}s?\b", approved)})
    others = [x for x in re.findall(r"may\s+contain\s+([a-z ]+?)(?=,|\.| or |$)", alg.text, re.I)
              if not any(x.strip().lower().startswith(k) for k in present) and x.strip().lower() not in ("nuts",)]
    proposal = f"ALLERGEN INFORMATION: Contains tree nuts ({', '.join(c.title() for c in contains)})." + \
               (f" May contain {', '.join(o.strip() for o in others)}." if others else "")
    return [finding(rule, "fail",
                    f"{', '.join(b.title() for b in bad)} are listed as “may contain”, but they are intentional ingredients.",
                    evid, expected="A “Contains” statement for allergens that are ingredients", found=alg.text.strip(),
                    fix={"suggestion": proposal, "auto": True,
                         "edits": [{"op": "replace_block", "runs": [r.id for r in alg.runs], "text": proposal, "current": alg.text.strip(),
                                    "bbox": [round(v, 1) for v in alg.rect], "panel": alg.panel, "label": "Allergen statement"}],
                         "spec_update": ({"field": "allergen", "cell": spec["_cells"].get("allergen"), "text": proposal,
                                          "reason": "The content sheet has the same non-compliant wording."}
                                         if spec.get("allergen") and difflib.SequenceMatcher(None, norm(spec["allergen"]), norm(alg.text)).ratio() > 0.8 else None)})]


def claim_conflict(art, spec, rule):
    p = rule["params"]
    claims = art.find(p["claim"])
    if not claims:
        return [finding(rule, "pass", "Claim not used on this artwork.")]
    ing = paragraph(art, r"^\s*INGREDIENTS")
    if not ing:
        return [finding(rule, "unverified", "Ingredient list not found.")]
    evid, hits = [], []
    for c in claims:
        m = re.search(p["claim"], c.text, re.I)
        evid += [ev(r, "claim", art, m.group(0)) for r in Para([c]).span_rects(m.start(), m.end())] if m else [ev(c, "claim")]
    for term in p["conflicts"]:
        for m in re.finditer(rf"\b{re.escape(term)}\b", ing.text, re.I):
            if any(m.start() >= h[1] and m.end() <= h[2] for h in hits):
                continue
            hits.append((m.group(0), m.start(), m.end()))
            evid += [ev(r, "conflicting ingredient", art, m.group(0)) for r in ing.span_rects(m.start(), m.end())]
    if not hits:
        return [finding(rule, "pass", "No conflicting ingredient found.", evid)]
    claim_txt = re.search(p["claim"], claims[0].text, re.I).group(0)
    return [finding(rule, "fail",
                    f"“{claim_txt.upper()}” appears on {', '.join(sorted({c.panel for c in claims}))}, "
                    f"but the ingredients include {', '.join(sorted({h[0].lower() for h in hits}))}.",
                    evid, found=", ".join(sorted({h[0] for h in hits})),
                    fix={"suggestion": f"Remove the “{claim_txt}” claim, or reformulate without {', '.join(sorted({h[0].lower() for h in hits}))}.",
                         "auto": False, "brief": {"element": f"“{claim_txt}” claim", "location": ", ".join(sorted({c.panel for c in claims})),
                                                  "new_value": "Remove"}})]


# ---------------------------------------------------------------- nutrition
DV = {"Total Fat": (78, "g"), "Saturated Fat": (20, "g"), "Cholesterol": (300, "mg"), "Sodium": (2300, "mg"),
      "Total Carbohydrate": (275, "g"), "Dietary Fiber": (28, "g"), "Added Sugars": (50, "g"), "Protein": (50, "g"),
      "Vitamin D": (20, "mcg"), "Calcium": (1300, "mg"), "Iron": (18, "mg"), "Potassium": (4700, "mg")}
NUTRIENTS = ["Total Fat", "Saturated Fat", "Trans Fat", "Cholesterol", "Sodium", "Total Carbohydrate", "Dietary Fiber",
             "Total Sugars", "Added Sugars", "Protein", "Vitamin D", "Calcium", "Iron", "Potassium"]


def parse_nf(art):
    if not art.info_panel:
        return None
    lines = art.lines(art.info_panel.rect)
    nf = {"lines": lines, "nutrients": {}}
    for ln in lines:
        t = ln.text.replace("|", " ")
        if m := re.search(r"(\d+)\s+servings? per container", t, re.I):
            nf["servings"] = (int(m.group(1)), ln)
        if m := re.search(r"Serving size\s+([\d.]+)\s*([a-z]*)", t, re.I):
            nf["serving_size"] = (float(m.group(1)), m.group(2), ln)
        if m := re.search(r"^Calories\s+(\d+)", t, re.I):
            nf["calories"] = (int(m.group(1)), ln)
        if re.search(r"Nutrition Facts", t):
            nf["header"] = ln
        if re.search(r"Daily Value \(DV\) tells you", t):
            nf["footnote"] = ln
        for n in NUTRIENTS:
            rx = rf"Incl\.?\s*([\d.]+)\s*(g)\s*Added Sugars" if n == "Added Sugars" else rf"^{n}\s+([\d.]+)\s*(mcg|mg|g)"
            if m := re.search(rx, t, re.I):
                dv = re.search(r"([\d.]+)\s*%\s*$", t)
                nf["nutrients"][n] = {"amount": float(m.group(1)), "unit": m.group(2), "dv": float(dv.group(1)) if dv else None,
                                      "dv_text": dv.group(0) if dv else None, "line": ln}
    return nf


def _line_ev(ln, label, text=None):
    return {"bbox": [round(v, 1) for v in ln.bbox], "panel": ln.panel, "text": text or ln.text, "label": label}


def _dv_run(ln):
    for r in reversed(ln.runs):
        if "%" in r.text:
            return r
    return None


def nutrition(art, spec, rule):
    aspect = rule["params"]["aspect"]
    nf = parse_nf(art)
    if not nf or "header" not in nf:
        return [finding(rule, "unverified", "Nutrition Facts panel not found.")]
    N = nf["nutrients"]
    if aspect == "us_format":
        probs, evid = [], []
        for ln in nf["lines"]:
            if re.search(r"\bkJ\b|\bsalt\b|of which|per 100\s*g|fibre", ln.text, re.I):
                probs.append(f"EU term in “{ln.text}”")
                evid.append(_line_ev(ln, "EU term"))
        for n, v in N.items():
            if v["dv"] is not None and v["dv"] != int(v["dv"]):
                probs.append(f"{n} %DV “{v['dv_text']}” is not a whole number")
                evid.append(_line_ev(v["line"], "decimal %DV", v["dv_text"]))
        if "serving_size" in nf and not nf["serving_size"][1]:
            probs.append(f"Serving size “{nf['serving_size'][0]:g}” has no unit")
            evid.append(_line_ev(nf["serving_size"][2], "no unit"))
        if not probs:
            return [finding(rule, "pass", "Nutrition Facts follow the US format.", [_line_ev(nf["header"], "Nutrition Facts")])]
        return [finding(rule, "fail", "; ".join(probs) + ".", evid)]

    if aspect == "calories":
        need = [k for k in ("Total Fat", "Total Carbohydrate", "Protein") if k not in N]
        if need or "calories" not in nf:
            return [finding(rule, "unverified", "Calories or macronutrients not readable.")]
        f, c, p = N["Total Fat"]["amount"], N["Total Carbohydrate"]["amount"], N["Protein"]["amount"]
        fib = N.get("Dietary Fiber", {}).get("amount", 0)
        hi = 9 * f + 4 * c + 4 * p
        lo = 9 * f + 4 * (c - fib) + 4 * p
        cal, ln = nf["calories"]
        det = {"formula": f"9×{f:g} + 4×{c:g} + 4×{p:g} = {hi:g} kcal", "declared": cal, "accepted_range": [round(lo * 0.8), round(hi * 1.2)]}
        if lo * 0.8 <= cal <= hi * 1.2:
            return [finding(rule, "pass", f"Calories {cal} are consistent with {det['formula']}.", [_line_ev(ln, "calories")], details=det)]
        return [finding(rule, "fail", f"Declared {cal} kcal, but fat, carbohydrate and protein give {lo:g}–{hi:g} kcal ({det['formula']}).",
                        [_line_ev(ln, f"declared {cal}")] + [_line_ev(N[k]["line"], "used in formula") for k in ("Total Fat", "Total Carbohydrate", "Protein")],
                        expected=f"≈ {hi:g} kcal", found=f"{cal} kcal", details=det,
                        fix={"suggestion": "Re-check the lab values: either the calories or one of fat/carbohydrate/protein is wrong.", "auto": False,
                             "needs_input": "Which value is correct: the calories, or the fat/carbohydrate/protein amounts?"})]

    if aspect == "dv_math":
        rows, evid, edits = [], [], []
        for n, v in N.items():
            if n not in DV or v["dv"] is None:
                continue
            ref, unit = DV[n]
            amt = v["amount"] * (1000 if (v["unit"], unit) == ("g", "mg") else 1)
            calc = amt / ref * 100
            ok = abs(calc - v["dv"]) <= max(2.0, 0.1 * calc) or (calc < 1 and v["dv"] <= 1)
            rows.append({"nutrient": n, "amount": f"{v['amount']:g}{v['unit']}", "declared": v["dv"], "calculated": round(calc), "ok": ok, "daily_value": f"{ref}{unit}"})
            if not ok:
                evid.append(_line_ev(v["line"], f"says {v['dv_text']}, should be {round(calc)}%"))
                r = _dv_run(v["line"])
                if r and calc <= 100:   # >100% means the amount itself is suspect
                    edits.append({"op": "replace_run", "run": r.id, "find": v["dv_text"].strip(), "text": f"{round(calc)}%"})
        bad = [r for r in rows if not r["ok"]]
        if not bad:
            return [finding(rule, "pass", f"All {len(rows)} %DV values match their amounts.", details={"rows": rows})]
        return [finding(rule, "fail",
                        f"{len(bad)} of {len(rows)} %DV values are wrong: " + ", ".join(f"{b['nutrient']} {b['declared']:g}% (should be {b['calculated']}%)" for b in bad[:5]) + ("…" if len(bad) > 5 else ""),
                        evid, details={"rows": rows},
                        fix={"suggestion": "Recalculate each %DV from its amount (or correct the amount if the %DV is right).",
                             "auto": False, "edits": edits, "why_not_auto": "Nutrition values need confirmation from lab data; the calories and serving size are also inconsistent.",
                             "needs_input": "For each wrong line, is the amount or the %DV correct? (Default: keep the amounts, fix the %DV.)"})]

    if aspect == "consistency":
        g = lambda k: N.get(k, {}).get("amount")
        probs, evid = [], []
        def chk(cond, msg, keys):
            if cond:
                probs.append(msg)
                evid.extend(_line_ev(N[k]["line"], "inconsistent") for k in keys if k in N)
        if None not in (g("Total Fat"), g("Saturated Fat"), g("Trans Fat")):
            chk(g("Saturated Fat") + g("Trans Fat") > g("Total Fat"), "saturated + trans fat exceed total fat", ["Total Fat", "Saturated Fat", "Trans Fat"])
        if None not in (g("Total Sugars"), g("Total Carbohydrate")):
            chk(g("Total Sugars") > g("Total Carbohydrate"), "sugars exceed total carbohydrate", ["Total Sugars", "Total Carbohydrate"])
        if None not in (g("Added Sugars"), g("Total Sugars")):
            chk(g("Added Sugars") > g("Total Sugars"), "added sugars exceed total sugars", ["Added Sugars", "Total Sugars"])
        ss = nf.get("serving_size")
        macro = sum(x for x in (g("Total Fat"), g("Total Carbohydrate"), g("Protein")) if x)
        review = []
        if ss and macro > ss[0]:
            unit_known = ss[1].lower() == "g"
            (probs if unit_known else review).append(
                f"fat + carbohydrate + protein = {macro:g} g, more than the {ss[0]:g}{ss[1] or ' (unit missing, read as g)'} serving")
            evid += [_line_ev(ss[2], "serving size"), _line_ev(N["Protein"]["line"], "macros total " + f"{macro:g} g")]
        if g("Trans Fat") and g("Trans Fat") > 2 and not re.search(r"hydrogenated", art.text(), re.I):
            review.append(f"trans fat {g('Trans Fat'):g} g is implausible without hydrogenated oils")
            evid.append(_line_ev(N["Trans Fat"]["line"], "implausible"))
        if probs:
            return [finding(rule, "fail", "; ".join(probs + review).capitalize() + ".", evid)]
        if review:
            return [finding(rule, "review", "; ".join(review).capitalize() + ". A nutrition specialist should check the lab report.", evid)]
        return [finding(rule, "pass", "Sub-amounts are within their totals.")]

    if aspect == "added_sugars":
        ing = paragraph(art, r"^\s*INGREDIENTS")
        add = N.get("Added Sugars")
        if not ing or not add:
            return [finding(rule, "unverified", "Added sugars line or ingredient list not found.")]
        sweet = [m for m in re.finditer(r"\b(honey|coconut sugar|cane sugar|date syrup|\w+ syrup|molasses|agave|dextrose|sucrose)\b", ing.text, re.I)]
        if add["amount"] == 0 and sweet:
            evid = [_line_ev(add["line"], "declares 0 g")]
            for m in sweet:
                evid += [ev(r, "added sugar", art, m.group(0)) for r in ing.span_rects(m.start(), m.end())]
            return [finding(rule, "fail", f"“Incl. 0g Added Sugars”, but the ingredients include {', '.join(sorted({m.group(0).lower() for m in sweet}))}.",
                            evid, found="0 g added sugars",
                            fix={"suggestion": "Declare the added sugars from honey, coconut sugar and cane sugar (from the recipe/lab data).",
                                 "auto": False, "needs_input": "How many grams of added sugars per serving does the recipe contain?"})]
        return [finding(rule, "pass", "Added sugars declaration is consistent with the ingredients.")]

    if aspect == "servings":
        ss, sv = nf.get("serving_size"), nf.get("servings")
        nq = NQ_RX.search(spec.get("net_quantity", "") or "")
        if not ss or not sv:
            return [finding(rule, "unverified", "Serving size or servings per container not readable.")]
        probs, evid = [], [_line_ev(ss[2], "serving size"), _line_ev(sv[1], "servings")]
        if not ss[1]:
            probs.append(f"serving size “{ss[0]:g}” has no unit")
        if nq:
            total = float(nq.group(2))
            implied = total / sv[0]
            if abs(ss[0] * sv[0] - total) > 0.1 * total:
                probs.append(f"{sv[0]} servings × {ss[0]:g} = {ss[0] * sv[0]:g}, but the pack holds {nq.group(0)} (that is {implied:g} g per serving)")
        if not probs:
            return [finding(rule, "pass", "Serving size and servings match the pack size.", evid)]
        return [finding(rule, "fail", "; ".join(probs).capitalize() + ".", evid,
                        fix={"suggestion": "Set the serving size with its unit (e.g. “2/3 cup (60g)”) so that servings × size = net quantity.",
                             "auto": False, "needs_input": "What is the approved serving size, in household measure and grams?"})]

    if aspect == "servings_spec":
        sv = nf.get("servings")
        want = spec.get("servings")
        if not sv or not want:
            return [finding(rule, "unverified", "Servings not available on artwork or content sheet.")]
        if str(sv[0]) == str(want).strip():
            return [finding(rule, "pass", f"{sv[0]} servings matches the content sheet.", [_line_ev(sv[1], "servings")])]
        return [finding(rule, "fail", f"Artwork says {sv[0]} servings, content sheet says {want}.", [_line_ev(sv[1], "differs")], expected=str(want))]
    return []


def front_of_pack_eu(art, spec, rule):
    hits = art.find(r"\bkJ\b|^\s*salt\s*$|^\s*saturates\s*$")
    if not hits:
        return [finding(rule, "pass", "No EU-style front-of-pack icons.")]
    kcal = art.find(r"^\s*\d+\s*$")
    nf = parse_nf(art) or {}
    msg = f"EU-style Reference Intake icons (kJ, “Saturates”, “Salt”) on the {hits[0].panel}."
    cal_ic = next((r for r in art.visible_runs() if r.text.strip() == "kcal"), None)
    if cal_ic and "calories" in nf:
        num = next((r for r in art.visible_runs() if r.panel == cal_ic.panel and re.fullmatch(r"\s*\d+\s*", r.text)
                    and abs(r.bbox[1] - cal_ic.bbox[1]) < 6), None)
        if num:
            msg += f" They also contradict the Nutrition Facts: {num.text.strip()} kcal vs {nf['calories'][0]} kcal per serving."
    group = hits[0].rect
    for r in art.visible_runs():
        if r.panel == hits[0].panel and r.rect.intersects(group + (-40, -40, 40, 60)) and r.size <= 10.5 and r.rect.x1 < group.x1 + 40:
            group |= r.rect
    return [finding(rule, "fail", msg, [ev(group, "EU front-of-pack icons", art)] + [ev(h, "EU term") for h in hits[:4]],
                    fix={"suggestion": "Remove the EU icons, or replace them with a US “Facts Up Front” style (calories, sat fat, sodium, added sugars) using the Nutrition Facts values.",
                         "auto": False, "brief": {"element": "Front-of-pack nutrition icons", "location": hits[0].panel, "new_value": "Remove / replace with US format"}})]


# ---------------------------------------------------------------- prepress
def hidden_content(art, spec, rule):
    hid = [r for r in art.runs if r.hidden]
    if not hid:
        return [finding(rule, "pass", "No hidden text objects.")]
    box = hid[0].rect
    for r in hid[1:]:
        box |= r.rect
    sample = " / ".join(r.text.strip() for r in hid[:4])
    return [finding(rule, "fail",
                    f"{len(hid)} text objects are hidden under a white box on the {hid[0].panel}: “{sample} …”. "
                    "You cannot see them, but they are in the print file.",
                    [ev(box, "hidden objects", art, sample)], found=sample,
                    details={"hidden_text": [r.text.strip() for r in hid]},
                    fix={"suggestion": "Delete the hidden EU nutrition table from the native artwork file.", "auto": False,
                         "brief": {"element": "Hidden EU nutrition table", "location": hid[0].panel, "new_value": "Delete"}})]


def allowed_inks(art, spec, rule):
    ok = set(rule["params"]["inks"])
    extra = [i for i in art.inks["printing"] if i not in ok]
    det = {"inks_in_file": art.inks["printing"], "approved": sorted(ok), "technical_layers_ignored": art.inks["technical"]}
    if not extra:
        return [finding(rule, "pass", f"All printing inks are approved: {', '.join(art.inks['printing'])}.", details=det)]
    evid = []
    for ink in extra:
        boxes = parse.ink_coverage(art.path, ink)
        evid += [ev(b, f"printed in {ink}", art) for b in boxes[:12]]
        det.setdefault("coverage", {})[ink] = len(boxes)
    used = [i for i in extra if det.get("coverage", {}).get(i)]
    where = sorted({e["panel"] for e in evid if e["panel"]})
    msg = (f"Unapproved ink {', '.join(used)} prints in {len(evid)} area(s)" + (f" on {', '.join(where)}" if where else "") + "."
           if used else f"Unapproved ink defined in the file but not printed: {', '.join(extra)}.")
    return [finding(rule, "fail" if used else "review", msg, evid, details=det, found=", ".join(extra),
                    fix={"suggestion": f"Convert {', '.join(extra)} areas to an approved ink, or get Brand approval for the extra print station.", "auto": False})]


def safe_area(art, spec, rule):
    bad = []
    for r in art.visible_runs():
        p = art.panel(r.panel)
        if not p or not p.safe or r.size > 30:
            continue
        if not (p.safe + (-0.5, -0.5, 0.5, 0.5)).contains(r.rect):
            bad.append(r)
    if not bad:
        return [finding(rule, "pass", "All live text sits inside the safe area.")]
    return [finding(rule, "fail", f"{len(bad)} text element(s) cross the safe-area line: " + ", ".join(f"“{r.text.strip()[:20]}”" for r in bad[:5]),
                    [ev(r, "outside safe area") for r in bad])]


# ---------------------------------------------------------------- barcode
def _upc_valid(d: str) -> bool:
    d = re.sub(r"\D", "", d)
    if len(d) == 13 and d[0] == "0":
        d = d[1:]
    if len(d) != 12:
        return False
    s = 3 * sum(int(x) for x in d[0:11:2]) + sum(int(x) for x in d[1:11:2])
    return (10 - s % 10) % 10 == int(d[-1])


def _decode(art):
    import zxingcpp
    if not art.barcode_rect:
        return None, None
    clip = art.barcode_rect + (-18, -6, 18, 6)
    res = zxingcpp.read_barcodes(art.render_pil(dpi=600, clip=clip))
    return (res[0] if res else None), clip


def _bars(art):
    if not art.barcode_rect:
        return []
    R = art.barcode_rect + (-4, -8, 4, 4)
    return [it[1] for d in art.page.get_drawings() if d.get("layer") in parse.PRINT_LAYERS and d.get("fill")
            and d["fill"] != (1.0, 1.0, 1.0) for it in d["items"]
            if it[0] == "re" and R.contains(it[1]) and it[1].width < 4 and it[1].height > 12]


def barcode(art, spec, rule):
    aspect = rule["params"]["aspect"]
    res, clip = _decode(art)
    if aspect == "decode":
        if not art.barcode_rect:
            return [finding(rule, "fail", "No barcode found on the artwork.")]
        if not res:
            return [finding(rule, "fail", "The barcode could not be decoded from a 600 dpi render.", [ev(clip, "barcode", art)])]
        valid = _upc_valid(res.text)
        upc = res.text[1:] if len(res.text) == 13 and res.text[0] == "0" else res.text
        st = "pass" if valid else "fail"
        return [finding(rule, st, f"Decoded UPC-A {upc}; check digit {'valid' if valid else 'INVALID'}.", [ev(clip, f"UPC {upc}", art)],
                        found=upc, details={"symbology": str(res.format).split('.')[-1], "decoded": res.text})]
    if aspect == "matches_spec":
        want = re.sub(r"\D", "", spec.get("upc", ""))
        if not res or not want:
            return [finding(rule, "unverified", "Barcode or approved UPC not available.")]
        got = res.text[1:] if len(res.text) == 13 and res.text[0] == "0" else res.text
        if got == want:
            return [finding(rule, "pass", f"Barcode encodes {got}, the approved UPC.", [ev(clip, got, art)], details={"spec_cell": spec["_cells"].get("upc")})]
        return [finding(rule, "fail", f"Barcode encodes {got}, the content sheet says {want}.", [ev(clip, got, art)], expected=want, found=got)]
    if aspect == "magnification":
        bars = _bars(art)
        if len(bars) < 20:
            return [finding(rule, "unverified", "Could not isolate the barcode bars to measure them.")]
        x0, x1 = min(b.x0 for b in bars), max(b.x1 for b in bars)
        x_mm = (x1 - x0) / 95 / 72 * 25.4
        mag = x_mm / 0.33
        h_mm = parse.pt_to_mm(max(b.height for b in bars))
        nominal_h = 22.85 * mag
        det = {"module_mm": round(x_mm, 3), "magnification_pct": round(mag * 100), "bar_height_mm": h_mm,
               "nominal_bar_height_mm": round(nominal_h, 1), "symbol_width_mm": round(parse.pt_to_mm(x1 - x0), 1)}
        bbox = pymupdf.Rect(x0, min(b.y0 for b in bars), x1, max(b.y1 for b in bars))
        out = []
        if 0.8 <= mag <= 2.0:
            out.append(finding(rule, "pass", f"Module {x_mm:.3f} mm = {mag * 100:.0f}% magnification (allowed 80–200%).", [ev(bbox, f"{mag * 100:.0f}%", art)], details=det))
        else:
            out.append(finding(rule, "fail", f"Module {x_mm:.3f} mm = {mag * 100:.0f}% magnification (allowed 80–200%).", [ev(bbox, f"{mag * 100:.0f}%", art)], details=det))
        if h_mm < 0.8 * nominal_h:
            trunc = dict(rule, id=rule["id"] + "-H", title="Barcode bars not truncated", severity="major")
            out.append(finding(trunc, "review",
                               f"Bars are {h_mm} mm tall; at {mag * 100:.0f}% they should be about {nominal_h:.1f} mm. "
                               f"The symbol is truncated by {100 - h_mm / nominal_h * 100:.0f}%, which can stop omnidirectional retail scanners reading it.",
                               [ev(bbox, f"{h_mm} mm tall", art)], details=det,
                               fix={"suggestion": f"Restore full bar height (≈{nominal_h:.1f} mm) or check with the retailer's scanner spec.", "auto": False}))
        return out
    return []


CHECKS = {
    "text_present": text_present, "text_absent": text_absent, "spec_match": spec_match, "net_quantity": net_quantity,
    "min_text_height": min_text_height, "min_font_pt": min_font_pt, "info_panel_placement": info_panel_placement,
    "address": address, "ingredient_order": ingredient_order, "allergen_advisory": allergen_advisory,
    "claim_conflict": claim_conflict, "nutrition": nutrition, "front_of_pack_eu": front_of_pack_eu,
    "hidden_content": hidden_content, "allowed_inks": allowed_inks, "safe_area": safe_area, "barcode": barcode,
}
AI_CHECKS = {"ai_judge", "ai_symbol"}
