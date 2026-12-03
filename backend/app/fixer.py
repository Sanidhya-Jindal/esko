"""Fix Agent: apply approved text edits to the PDF in place, then prove that
nothing else changed.

Every edit is applied on its own and checked:
  1. the new text must fit its box at the original size (no silent shrinking),
  2. the original embedded font is used when it has every glyph needed,
     otherwise a metric-compatible substitute is used and flagged,
  3. a print-layer render before/after must show changes ONLY inside the
     edited box; any pixel changed elsewhere rolls the edit back.
Then the whole checker runs again on the fixed file.
"""
from __future__ import annotations

import base64
import io
import os
import re

import gc

import numpy as np
import pymupdf
from PIL import Image

from . import checks, parse

FALLBACK = {  # metric-compatible free fonts for common faces
    "arial-black": "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "arial-bold": "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "arial": "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "helvetica": "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "bold": "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "": "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
}
DIFF_DPI = 72


class FixError(Exception):
    pass


def _font(doc, page, run, text, tag):
    """CSS @font-face + archive entry for this run's font, and a note if substituted."""
    xref = next((f[0] for f in page.get_fonts(full=True) if f[3].split("+")[-1] == run.font), None)
    need = {c for c in text if not c.isspace()}
    if xref:
        buf = doc.extract_font(xref)[-1]
        if buf:
            f = pymupdf.Font(fontbuffer=buf)
            missing = sorted(c for c in need if not f.has_glyph(ord(c)))
            if not missing:
                return buf, None
            note = f"{run.font} is embedded as a subset without {''.join(missing[:8])!r}"
        else:
            note = f"{run.font} could not be extracted"
    else:
        note = f"{run.font} not found"
    low = run.font.lower()
    key = next(k for k in FALLBACK if k in low.replace("mt", "")) if any(k and k in low for k in FALLBACK) else ("bold" if "bold" in low else "")
    path = FALLBACK[key]
    if not os.path.exists(path):   # e.g. Windows: use MuPDF's built-in Helvetica clone
        f = pymupdf.Font("hebo" if "bold" in key else "helv")
        return f.buffer, f"{note}; set in {f.name} instead. Re-set it in the native file before release."
    return open(path, "rb").read(), f"{note}; set in {os.path.splitext(os.path.basename(path))[0]} instead. Re-set it in the native file before release."


def _hex(color):
    return "#%02x%02x%02x" % tuple(int(max(0, min(1, c)) * 255) for c in (list(color) + [0, 0, 0])[:3])


def _render(doc):
    d = parse.print_doc(doc.tobytes())
    pm = d[0].get_pixmap(dpi=DIFF_DPI)
    arr = np.frombuffer(pm.samples, np.uint8).reshape(pm.h, pm.w, pm.n)[..., :3].astype(np.int16)
    d.close()
    gc.collect()
    pymupdf.TOOLS.store_shrink(100)  # free MuPDF's cache; the free host has 512 MB
    return arr


_SHOW = re.compile(rb"\[(?:[^\]\\]|\\.)*\]\s*TJ|\((?:[^)\\]|\\.)*\)\s*(?:Tj|'|\")|<[0-9A-Fa-f\s]*>\s*(?:Tj|'|\")", re.S)
_BT = re.compile(rb"(?<![\w/])BT(?![\w]).*?(?<![\w/])ET(?![\w])", re.S)


def _chars(doc):
    """Every painted character on the page (all layers) as a multiset."""
    from collections import Counter
    return Counter((chr(c[0]), round(c[3][0], 1), round(c[3][1], 1))
                   for t in doc[0].get_texttrace() for c in t["chars"] if chr(c[0]).strip())


def _blank(op: bytes) -> bytes:
    """Same operator, nothing painted."""
    if op.rstrip().endswith(b"TJ"):
        return b"[] TJ"
    return re.sub(rb"^(\(.*\)|<[^>]*>)", b"()", op, flags=re.S)


def _remove_runs(doc, runs):
    """Delete exactly the text-showing operators that paint these runs.

    No content-stream rewriting: we find the operators by switching them off
    one block at a time in a scratch copy and watching which characters
    disappear, then blank only those. Anything else (other text, dieline
    labels, outlines) stays byte-for-byte the same."""
    from collections import Counter
    page = doc[0]
    xrefs = page.get_contents()
    src = b"\n".join(doc.xref_stream(x) for x in xrefs)
    target = Counter((ch, round(bb[0], 1), round(bb[1], 1)) for r in runs for ch, bb in r.chars if ch.strip())
    base = _chars(doc)
    pdf = doc.tobytes()

    def lost_if(spans):
        d = pymupdf.open("pdf", pdf)
        out, last = [], 0
        for a, b in sorted(spans):
            out += [src[last:a], _blank(src[a:b])]
            last = b
        out.append(src[last:])
        xs = d[0].get_contents()
        d.update_stream(xs[0], b"".join(out))
        for x in xs[1:]:
            d.update_stream(x, b"")
        lost = base - _chars(d)
        d.close()  # free each scratch copy right away (512 MB host)
        return lost

    blocks = [(m.start(), m.end()) for m in _BT.finditer(src)]
    ops_in = lambda a, b: [(a + m.start(), a + m.end()) for m in _SHOW.finditer(src[a:b])]

    def find_blocks(bl):  # bisect over text blocks
        if not bl:
            return []
        spans = [o for a, b in bl for o in ops_in(a, b)]
        if not spans or not (lost_if(spans) & target):
            return []
        if len(bl) == 1:
            return bl
        mid = len(bl) // 2
        return find_blocks(bl[:mid]) + find_blocks(bl[mid:])

    chosen = []
    for a, b in find_blocks(blocks):
        for op in ops_in(a, b):
            lost = lost_if([op])
            if lost & target:
                if lost - target:
                    raise FixError("this text shares a text object with other text; a designer must edit it")
                chosen.append(op)
    if not chosen or lost_if(chosen) != target:
        raise FixError("could not isolate the original text objects safely")
    out, last = [], 0
    for a, b in sorted(chosen):
        out += [src[last:a], _blank(src[a:b])]
        last = b
    out.append(src[last:])
    doc.update_stream(xrefs[0], b"".join(out))
    for x in xrefs[1:]:
        doc.update_stream(x, b"")
    return len(chosen)


def _design_layer(doc):
    """The OCG that holds printing artwork, so new text lands on it."""
    for x, o in doc.get_ocgs().items():
        if o["name"] in ("DESIGN", "Main Design", "Artwork"):
            return x
    return 0


def _room_below(art, rect, exclude_ids):
    """How far a text box may grow downwards before it meets other artwork
    (text, rules, shapes) - never over anything."""
    below = [r.rect.y0 for r in art.visible_runs()
             if r.id not in exclude_ids and r.rect.y0 >= rect.y1 - 0.5 and r.rect.x0 < rect.x1 and r.rect.x1 > rect.x0]
    if not hasattr(art, "_design_drawings"):
        art._design_drawings = [pymupdf.Rect(d["rect"]) for d in art.page.get_drawings() if d.get("layer") in parse.PRINT_LAYERS]
    below += [d.y0 for d in art._design_drawings
              if d.y0 >= rect.y1 - 0.5 and d.x0 < rect.x1 and d.x1 > rect.x0 and not d.contains(rect)]
    panel = next((p for p in art.panels if p.rect.contains((rect.tl + rect.br) / 2)), None)
    limit = min(below + ([panel.safe.y1] if panel and panel.safe else [rect.y1 + 20]))
    return max(rect.y1, limit - 1.0)


def _apply(doc, art, edit):
    page = doc[0]
    runs = {r.id: r for r in art.runs}
    if edit["op"] == "replace_block":
        rs = [runs[i] for i in edit["runs"] if i in runs]
        if not rs:
            raise FixError("text block not found")
        para = checks.Para(rs)
        box = pymupdf.Rect(para.rect)
        line_rects = para.span_rects(0, len(para.text))
        base = max(rs, key=lambda r: len(r.text))         # body run: font/size/colour
        head = rs[0] if rs[0] is not base else None        # e.g. bold "INGREDIENTS:"
        text = edit["text"]
        head_txt = ""
        if head and text.startswith(head.text.strip()):
            head_txt, text = head.text.strip(), text[len(head.text.strip()):]
        fb, note1 = _font(doc, page, base, text, "body")
        files, faces, notes = {"body": fb}, "@font-face{font-family:body;src:url(body);}", [n for n in [note1] if n]
        html = _esc(text)
        if head_txt:
            hb, note2 = _font(doc, page, head, head_txt, "head")
            files["head"] = hb
            faces += "@font-face{font-family:head;src:url(head);}"
            html = f'<span style="font-family:head">{_esc(head_txt)}</span>{html}'
            notes += [n for n in [note2] if n]
        target = pymupdf.Rect(box.x0, box.y0, box.x1 + 0.5, _room_below(art, box, set(edit["runs"])))
        tops = sorted({round(r.y0, 1) for r in line_rects})
        gaps = sorted(b - a for a, b in zip(tops, tops[1:]) if b - a > 0.5 * base.size)
        lh = gaps[len(gaps) // 2] if gaps else base.size * 1.25
        rights = [r.x1 for r in line_rects[:-1]]
        justify = len(rights) >= 2 and sum(abs(x - max(rights)) < 1.5 for x in rights) >= 0.7 * len(rights)
        css = (faces + f"*{{font-family:body;font-size:{base.size:.2f}px;line-height:{lh:.2f}px;"
               f"color:{_hex(base.color)};margin:0;padding:0;text-align:{'justify' if justify else 'left'};}}")
        nops = _remove_runs(doc, rs)
        arch = pymupdf.Archive()
        for name, buf in files.items():
            arch.add(buf, name)
        # dry run on a copy to measure where the first line lands, then align it to the original
        trial = pymupdf.open("pdf", doc.tobytes())
        old_chars = _chars(trial)
        trial[0].insert_htmlbox(target, html, css=css, archive=arch, scale_low=1)
        new = [k for k in (_chars(trial) - old_chars)]
        if new:
            dx = box.x0 - min(k[1] for k in new)
            dy = min(bb[1] for r in rs for ch, bb in r.chars if ch.strip()) - min(k[2] for k in new)
            if abs(dx) < 3 and abs(dy) < 3:
                target = target + (dx, dy, dx, dy)
        spare, scale = page.insert_htmlbox(target, html, css=css, archive=arch, scale_low=1, oc=_design_layer(doc))
        if spare < 0:
            raise FixError("the new text does not fit the space at the original size; a designer must reflow it")
        used = pymupdf.Rect(target.x0, target.y0, target.x1, target.y1 - spare)
        return used | box, notes, {"font": base.font, "size": base.size, "objects_removed": nops}
    if edit["op"] == "replace_run":
        r = runs.get(edit["run"])
        if not r:
            raise FixError("text not found")
        old = r.rect
        buf, note = _font(doc, page, r, edit["text"], "body")
        width = pymupdf.Font(fontbuffer=buf).text_length(edit["text"], fontsize=r.size)
        # right-aligned column (%DV): grow to the left, but never over other text
        x0 = old.x1 - width - 1.5
        clash = [o.rect.x1 for o in art.visible_runs() if o.id != r.id and o.rect.y1 > old.y0 + 1 and o.rect.y0 < old.y1 - 1
                 and o.rect.x1 <= old.x0 + 0.5 and o.rect.x1 > x0]
        if clash:
            raise FixError("the new value would overlap the text beside it")
        target = pymupdf.Rect(x0, r.rect.y0 - 0.5, old.x1 + 0.6, r.rect.y1 + 1.5)
        nops = _remove_runs(doc, [r])
        arch = pymupdf.Archive()
        arch.add(buf, "body")
        css = ("@font-face{font-family:body;src:url(body);}"
               f"*{{font-family:body;font-size:{r.size:.2f}px;line-height:{r.rect.height:.2f}px;color:{_hex(r.color)};"
               "margin:0;padding:0;text-align:right;}")
        spare, _ = page.insert_htmlbox(target, _esc(edit["text"]), css=css, archive=arch, scale_low=1, oc=_design_layer(doc))
        if spare < 0:
            raise FixError("the new value does not fit")
        return target | old, [note] if note else [], {"font": r.font, "size": r.size, "objects_removed": nops}
    raise FixError(f"unsupported edit “{edit['op']}”")


def _esc(t):
    return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _png_b64(arr):
    b = io.BytesIO()
    Image.fromarray(arr.astype(np.uint8)).save(b, "PNG")
    return "data:image/png;base64," + base64.b64encode(b.getvalue()).decode()


def apply_fixes(src_path: str, edits: list[dict], out_path: str) -> dict:
    """edits: [{finding_id, rule_id, op, ...}]. Returns a per-edit log + proof images."""
    art = parse.load(src_path)
    doc = pymupdf.open(src_path)
    before = _render(doc)
    s = DIFF_DPI / 72
    log = []
    prev = before
    for e in edits:
        snap = doc.tobytes()
        entry = {"finding_id": e.get("finding_id"), "rule_id": e.get("rule_id"), "op": e["op"], "text": e.get("text"),
                 "label": e.get("label")}
        try:
            rect, notes, meta = _apply(doc, art, e)
        except FixError as x:
            doc = pymupdf.open("pdf", snap)
            log.append(entry | {"status": "skipped", "reason": str(x)})
            continue
        after = _render(doc)
        changed = np.abs(after - prev).sum(-1) > 40
        allowed = np.zeros_like(changed)
        pad = 2.0
        y0, y1 = int((rect.y0 - pad) * s), int((rect.y1 + pad) * s) + 1
        x0, x1 = int((rect.x0 - pad) * s), int((rect.x1 + pad) * s) + 1
        allowed[max(0, y0):y1, max(0, x0):x1] = True
        outside = int((changed & ~allowed).sum())
        if outside > 3:
            doc = pymupdf.open("pdf", snap)
            log.append(entry | {"status": "rolled_back", "reason": f"{outside} pixels changed outside the edited box",
                                "bbox": [round(v, 1) for v in rect]})
            continue
        prev = after
        log.append(entry | {"status": "applied", "bbox": [round(v, 1) for v in rect], "notes": notes, **meta,
                            "pixels_changed_inside": int((changed & allowed).sum()), "pixels_changed_outside": outside})
    doc.save(out_path, garbage=3, deflate=True)
    after = _render(doc)
    diff = np.abs(after - before).sum(-1) > 40
    heat = (before.astype(np.float32) * 0.35 + 165).clip(0, 255)
    heat[diff] = [230, 40, 90]
    return {"edits": log, "applied": sum(x["status"] == "applied" for x in log),
            "pixels_changed": int(diff.sum()), "diff_png": _png_b64(heat), "dpi": DIFF_DPI}


def compare(before: list[dict], after: list[dict]) -> dict:
    """Which findings the fix resolved, which remain, and what is new."""
    key = lambda f: f["rule_id"]
    b = {key(f): f for f in before}
    a = {key(f): f for f in after}
    bad = ("fail", "review")
    resolved = [k for k, f in b.items() if f["status"] in bad and a.get(k, {}).get("status") == "pass"]
    new = [k for k, f in a.items() if f["status"] in bad and b.get(k, {}).get("status") not in bad]
    still = [k for k, f in a.items() if f["status"] in bad and b.get(k, {}).get("status") in bad]
    return {"resolved": resolved, "new": new, "remaining": still,
            "new_details": [{"rule_id": k, "message": a[k]["message"]} for k in new]}


def designer_brief(findings: list[dict], fixed_rule_ids: set) -> list[dict]:
    """Problem-1 style revision table for everything the agent did not fix."""
    rows = []
    for f in findings:
        if f["status"] not in ("fail", "review") or f["rule_id"] in fixed_rule_ids:
            continue
        panels = sorted({e["panel"] for e in f.get("evidence", []) if e.get("panel")})
        src = f.get("source") or {}
        rows.append({
            "finding_id": f.get("id"), "rule_id": f["rule_id"], "severity": f["severity"], "status": f["status"],
            "element": f["title"], "current": f.get("found") or f["message"],
            "required": (f.get("fix") or {}).get("suggestion") or f.get("expected") or "",
            "location": ", ".join(panels) or "Whole artwork", "reason": f.get("why", ""),
            "source": " ".join(x for x in (src.get("doc"), src.get("clause")) if x),
            "needs_input": (f.get("fix") or {}).get("needs_input"),
        })
    return rows
