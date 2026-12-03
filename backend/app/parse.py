"""Read a packaging PDF the way a prepress operator would.

Uses the PDF's own structure (optional-content layers, paint order, fonts)
instead of OCR, so every value we report has an exact source on the page.
"""
from __future__ import annotations

import io
import re
from dataclasses import dataclass, field

import pymupdf
from PIL import Image

# Layers that carry the printed design. Everything else (Cut, Crease, Bleed,
# "Dimensions and text", ...) is technical and never prints as artwork.
LIGATURES = {"\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl"}
PRINT_LAYERS = {"DESIGN", "Main Design", "Artwork", None, ""}  # "" = no layer (e.g. text added by the Fix Agent)
TECHNICAL_INKS = {
    "Cut", "Crease", "Glue", "Bleed", "Coating", "Dimensions and text", "Dimensions",
    "Artwork panel", "Inkfree artwork panel", "Other", "Overall Dimensions", "3D Assist",
    "Glue Code", "Outside Coating", "Outside Bleed", "Artwork Panels", "Varnish",
}
PROCESS_INKS = {"Cyan", "Magenta", "Yellow", "Black"}


@dataclass
class Run:
    """One piece of text as painted on the page (deduplicated)."""
    id: str
    text: str
    bbox: tuple  # x0, y0, x1, y1 in PDF points
    size: float
    font: str
    color: tuple
    seqno: int
    dir: tuple
    chars: list  # [(char, bbox)]
    panel: str = "unknown"
    hidden: bool = False
    hidden_by: int | None = None

    @property
    def rect(self) -> pymupdf.Rect:
        return pymupdf.Rect(self.bbox)


@dataclass
class Line:
    text: str
    bbox: tuple
    runs: list
    size: float
    panel: str


@dataclass
class Panel:
    name: str
    rect: pymupdf.Rect
    safe: pymupdf.Rect | None = None


@dataclass
class Artwork:
    path: str
    doc: pymupdf.Document
    page: pymupdf.Page
    runs: list = field(default_factory=list)
    panels: list = field(default_factory=list)
    inks: dict = field(default_factory=dict)
    barcode_rect: pymupdf.Rect | None = None
    pdp: Panel | None = None
    info_panel: Panel | None = None

    # ---------- helpers used by checks ----------
    def visible_runs(self):
        return [r for r in self.runs if not r.hidden]

    def text(self, panel: str | None = None) -> str:
        rs = self.visible_runs()
        if panel:
            rs = [r for r in rs if r.panel == panel]
        return "\n".join(r.text for r in rs)

    def find(self, pattern: str, flags=re.I, panel: str | None = None):
        rx = re.compile(pattern, flags)
        return [r for r in self.visible_runs() if (panel is None or r.panel == panel) and rx.search(r.text)]

    def panel(self, name: str) -> Panel | None:
        return next((p for p in self.panels if p.name == name), None)

    def lines(self, region: pymupdf.Rect | None = None) -> list[Line]:
        return build_lines([r for r in self.visible_runs()
                            if region is None or region.contains(pymupdf.Point((r.bbox[0] + r.bbox[2]) / 2, (r.bbox[1] + r.bbox[3]) / 2))])

    def render_png(self, dpi=110, clip=None) -> bytes:
        pix = self.page.get_pixmap(dpi=dpi, clip=clip)
        return pix.tobytes("png")

    def render_pil(self, dpi=110, clip=None) -> Image.Image:
        return Image.open(io.BytesIO(self.render_png(dpi, clip))).convert("RGB")

    def print_png(self, dpi=110, clip=None) -> bytes:
        """Render only the printing layers (no cut/crease lines, guides or labels)."""
        if not hasattr(self, "_print_doc"):
            self._print_doc = print_doc(self.path)
        return self._print_doc[0].get_pixmap(dpi=dpi, clip=clip).tobytes("png")


# ---------------------------------------------------------------- loading
def print_doc(path_or_bytes) -> pymupdf.Document:
    """Open a copy with every non-printing layer switched off."""
    d = pymupdf.open(path_or_bytes) if isinstance(path_or_bytes, str) else pymupdf.open("pdf", path_or_bytes)
    for c in d.layer_ui_configs():
        if c.get("type") == "checkbox" and c["text"].strip() not in PRINT_LAYERS:
            d.set_layer_ui_config(c["number"], action=2)
    return d


def load(path: str) -> Artwork:
    doc = pymupdf.open(path)
    page = doc[0]
    art = Artwork(path=path, doc=doc, page=page)
    drawings = page.get_drawings()
    art.runs = _extract_runs(page)
    _mark_hidden(art.runs, drawings)
    art.panels = _find_panels(page, drawings)
    for r in art.runs:
        c = pymupdf.Point((r.bbox[0] + r.bbox[2]) / 2, (r.bbox[1] + r.bbox[3]) / 2)
        r.panel = next((p.name for p in art.panels if p.rect.contains(c)), "outside panels")
    art.pdp = next((p for p in art.panels if p.name == "Front panel (PDP)"), None)
    art.info_panel = _info_panel(art)
    art.inks = _inks(doc)
    bars = [d["rect"] for d in drawings if d.get("layer") == "UPC A"]
    if bars:
        r = pymupdf.Rect(bars[0])
        for b in bars[1:]:
            r |= b
        art.barcode_rect = r
    return art


def _extract_runs(page) -> list[Run]:
    groups: dict[int, list] = {}
    for t in page.get_texttrace():
        if t.get("layer") not in PRINT_LAYERS:
            continue
        groups.setdefault(t["seqno"], []).append(t)
    seen, runs = set(), []
    for seq, ts in groups.items():
        # text on a curve arrives as one-glyph pieces: keep it as one run.
        curved = len(ts) > 2 and all(len(t["chars"]) == 1 for t in ts)
        parts = [ts] if curved else [[t] for t in ts]
        for i, part in enumerate(parts):
            chars = []
            for t in part:
                for c in t["chars"]:
                    ch = " " if chr(c[0]) in "\xa0\u2009\u202f" else chr(c[0])
                    if ch in LIGATURES:   # one glyph, several letters: split its box
                        lig, bb = LIGATURES[ch], c[3]
                        w = (bb[2] - bb[0]) / len(lig)
                        chars += [(l, (bb[0] + i * w, bb[1], bb[0] + (i + 1) * w, bb[3]), c[2][1]) for i, l in enumerate(lig)]
                        continue
                    if chars and not ch.isspace() and not chars[-1][0].isspace() and c[2][1] > chars[-1][2] + 0.5 * t["size"]:
                        chars.append((" ", chars[-1][1], chars[-1][2]))   # wrapped line without a space
                    chars.append((ch, tuple(c[3]), c[2][1]))
            chars = [(ch, bb) for ch, bb, _ in chars]
            text = "".join(c[0] for c in chars)
            if not text.strip():
                continue
            r = pymupdf.Rect(part[0]["bbox"])
            for t in part[1:]:
                r |= pymupdf.Rect(t["bbox"])
            key = (text, tuple(round(v) for v in r))
            if key in seen:  # text-on-path effects are painted several times
                continue
            seen.add(key)
            sizes = sorted(t["size"] for t in part)
            runs.append(Run(
                id=f"t{seq}" + (f".{i}" if i else ""), text=re.sub(r"\s+", " ", text),
                bbox=tuple(round(v, 2) for v in r), size=round(sizes[len(sizes) // 2], 2),
                font=part[0]["font"], color=tuple(part[0]["color"]), seqno=seq,
                dir=tuple(round(v, 2) for v in part[0]["dir"]), chars=chars))
    return runs


def _mark_hidden(runs, drawings):
    """Text that a later, opaque, filled shape completely covers is invisible
    on screen but still sits in the file (and in any text extraction)."""
    fills = [d for d in drawings if d.get("fill") is not None and d.get("layer") in PRINT_LAYERS
             and (d.get("fill_opacity") is None or d.get("fill_opacity", 1) >= 0.99)
             and d.get("type") in ("f", "fs")]
    for r in runs:
        rr = r.rect
        for d in fills:
            if d["seqno"] > r.seqno and pymupdf.Rect(d["rect"]).contains(rr) and _is_rect_like(d):
                r.hidden, r.hidden_by = True, d["seqno"]
                break


def _is_rect_like(d) -> bool:
    items = d.get("items", [])
    return any(it[0] in ("re", "qu") for it in items) or len(items) >= 4


def _find_panels(page, drawings) -> list[Panel]:
    V, H = [], []
    for d in drawings:
        if d.get("layer") not in ("Crease", "Cut"):
            continue
        for it in d["items"]:
            if it[0] != "l":
                continue
            a, b = it[1], it[2]
            if abs(a.x - b.x) < 0.6 and abs(a.y - b.y) > 30:
                V.append((a.x, min(a.y, b.y), max(a.y, b.y)))
            elif abs(a.y - b.y) < 0.6 and abs(a.x - b.x) > 30:
                H.append((a.y, min(a.x, b.x), max(a.x, b.x)))
    safes = []
    for d in drawings:
        if d.get("layer") == "Artwork panel":
            safes.append(pymupdf.Rect(d["rect"]))
    safe_boxes = _merge_safe(safes)
    labels = []
    for t in page.get_texttrace():
        if t.get("layer") == "Dimensions and text":
            s = "".join(chr(c[0]) for c in t["chars"]).strip()
            if re.search(r"panel$", s, re.I) or s == "Principal Display Panel":
                labels.append((s, pymupdf.Rect(t["bbox"])))
    def enclose(r):
        """Smallest crease/cut cell around rect r (a label box or a safe-area box)."""
        c = (r.tl + r.br) / 2
        try:
            return pymupdf.Rect(max(x for x, a, b in V if x < r.x0 + 1 and a - 1 <= c.y <= b + 1),
                                max(y for y, a, b in H if y < r.y0 + 1 and a - 1 <= c.x <= b + 1),
                                min(x for x, a, b in V if x > r.x1 - 1 and a - 1 <= c.y <= b + 1),
                                min(y for y, a, b in H if y > r.y1 - 1 and a - 1 <= c.x <= b + 1))
        except ValueError:
            return None

    panels, pdp_points = [], [lab[1] for lab in labels if lab[0] == "Principal Display Panel"]
    found = [(name, enclose(pymupdf.Rect((box.tl + box.br) / 2, (box.tl + box.br) / 2))) for name, box in labels
             if name != "Principal Display Panel"]
    # artwork areas (safe boxes) that carry no label are panels too
    found += [("", enclose(sb)) for sb in safe_boxes]
    for name, rect in found:
        if rect is None or any(p.rect == rect for p in panels):
            continue
        is_pdp = any(rect.contains(pp) for pp in pdp_points)
        safe = next((s for s in safe_boxes if rect.contains(s)), None)
        panels.append(Panel("Front panel (PDP)" if is_pdp else name, rect, safe))
    # short panels directly above/below a main panel are closure flaps
    main = [p for p in panels if p.rect.height >= 0.8 * max(q.rect.height for q in panels)]
    for p in panels:
        if p in main:
            continue
        for m in main:
            if abs(p.rect.x0 - m.rect.x0) < 12 and abs(p.rect.x1 - m.rect.x1) < 12:
                side = "Top" if p.rect.y1 <= m.rect.y0 + 1 else "Bottom"
                base = "front" if m.name.endswith("(PDP)") else m.name.replace(" panel", "").lower()
                p.name = f"{side} flap ({base})"
                break
        else:
            p.name = p.name or "Unlabelled panel"
    return panels


def _merge_safe(rects):
    """The safe-area boxes are drawn as 4 separate dashed lines; join them."""
    boxes = []
    for r in rects:
        for i, b in enumerate(boxes):
            if b.intersects(r + (-1, -1, 1, 1)):
                boxes[i] = b | r
                break
        else:
            boxes.append(pymupdf.Rect(r))
    return [b for b in boxes if b.width > 40 and b.height > 40]


def _info_panel(art: Artwork):
    if not art.pdp:
        return None
    cands = [p for p in art.panels if abs(p.rect.x0 - art.pdp.rect.x1) < 2
             and abs(p.rect.y0 - art.pdp.rect.y0) < 2]
    return cands[0] if cands else None


def _inks(doc) -> dict:
    names = set()
    for x in range(1, doc.xref_length()):
        try:
            obj = doc.xref_object(x)
        except Exception:
            continue
        for m in re.findall(r"/Separation\s*/([^\s/\[\]<>()]+)", obj):
            names.add(re.sub(r"#20", " ", m))
        for m in re.findall(r"/DeviceN\s*\[([^\]]*)\]", obj):
            for n in re.findall(r"/([^\s/\[\]]+)", m):
                names.add(re.sub(r"#20", " ", n))
    printing = sorted(n for n in names if n not in TECHNICAL_INKS and n not in ("All", "None"))
    return {"printing": printing, "technical": sorted(n for n in names if n in TECHNICAL_INKS)}


# ---------------------------------------------------------------- lines
def build_lines(runs: list[Run]) -> list[Line]:
    """Rebuild reading lines from horizontal runs (kerned text is split
    into many small runs by the design tool)."""
    hz = [r for r in runs if abs(r.dir[1]) < 0.05 and r.dir[0] > 0]
    hz.sort(key=lambda r: ((r.bbox[1] + r.bbox[3]) / 2, r.bbox[0]))
    rows: list[list[Run]] = []
    for r in hz:
        cy = (r.bbox[1] + r.bbox[3]) / 2
        for row in rows:
            ry = (row[0].bbox[1] + row[0].bbox[3]) / 2
            if abs(ry - cy) < max(1.5, 0.35 * row[0].size) and _overlap_x(row, r):
                row.append(r)
                break
        else:
            rows.append([r])
    out = []
    for row in rows:
        row.sort(key=lambda r: r.bbox[0])
        txt, prev = "", None
        for r in row:
            if prev is not None:
                gap = r.bbox[0] - prev.bbox[2]
                if gap > 3 * r.size:
                    txt = txt.rstrip() + " | "
                elif gap > 0.15 * r.size and not txt.endswith(" "):
                    txt += " "
            txt += r.text.lstrip() if txt.endswith(" ") else r.text
            prev = r
        bb = pymupdf.Rect(row[0].bbox)
        for r in row[1:]:
            bb |= r.rect
        out.append(Line(re.sub(r"\s+", " ", txt).strip(), tuple(bb), row, row[0].size, row[0].panel))
    return out


def _overlap_x(row, r):
    x0 = min(x.bbox[0] for x in row) - 200
    x1 = max(x.bbox[2] for x in row) + 200
    return x0 <= r.bbox[0] <= x1


# ---------------------------------------------------------------- measuring
def ink_height_mm(art: Artwork, rect, dpi=1200) -> float | None:
    """Measure the printed height of the dark ink inside rect (in mm) by
    rendering it at high resolution: works for any font."""
    pix = art.page.get_pixmap(dpi=dpi, clip=pymupdf.Rect(rect), colorspace=pymupdf.csGRAY)
    if pix.width < 2 or pix.height < 2:
        return None
    w, h, s = pix.width, pix.height, pix.samples
    border = [s[i] for i in range(w)] + [s[(h - 1) * w + i] for i in range(w)]
    bg = sorted(border)[len(border) // 2]
    rows = [y for y in range(h) if any(abs(s[y * w + x] - bg) > 80 for x in range(w))]
    if not rows:
        return None
    px = rows[-1] - rows[0] + 1
    return round(px / dpi * 25.4, 2)


def char_rect(run: Run, ch: str):
    for c, bb in run.chars:
        if c == ch:
            return pymupdf.Rect(bb)
    return None


def pt_to_mm(v: float) -> float:
    return round(v / 72 * 25.4, 2)


# ---------------------------------------------------------------- ink coverage
_WHITE_BLACK = {"DeviceCMYK": ([0, 0, 0, 0], [0, 0, 0, 1]), "DeviceRGB": ([1, 1, 1], [0, 0, 0]),
                "DeviceGray": ([1], [0]), "Lab": ([100, 0, 0], [0, 0, 0])}


def _tint_funcs(doc, ink: str) -> list[tuple[int, str]]:
    """(function xref, alternate space) of every Separation/DeviceN that uses `ink`."""
    key = ink.replace(" ", "#20")
    out = []
    for x in range(1, doc.xref_length()):
        try:
            obj = doc.xref_object(x)
        except Exception:
            continue
        m = re.match(r"\[\s*/(Separation|DeviceN)\s*(.*)", obj, re.S)
        if not m:
            continue
        tokens = re.findall(r"\d+ 0 R|/[^\s/\[\]<>()]+|\[[^\]]*\]", m.group(2).split("<<")[0])
        if len(tokens) < 3:
            continue
        names, alt, func = tokens[:3]       # [/Separation name alt func] or [/DeviceN names alt func attrs]
        if names.endswith(" 0 R"):
            names = doc.xref_object(int(names.split()[0]))
        if key not in names or not func.endswith(" 0 R"):
            continue
        if alt.endswith(" 0 R"):
            alt = "Lab" if "/Lab" in doc.xref_object(int(alt.split()[0])) else "DeviceCMYK"
        alt = alt.lstrip("/")
        func = int(func.split()[0])
        if func and "FunctionType" in doc.xref_object(func):
            out.append((func, alt))
    return out


def ink_coverage(path: str, ink: str, dpi: int = 40) -> list[list[float]]:
    """Where an ink prints: swap its tint transform to white vs black in two
    copies of the file and diff the renders. Returns region boxes in points."""
    import numpy as np
    probe = pymupdf.open(path)
    funcs = _tint_funcs(probe, ink)
    if not funcs:
        return []

    def render(idx):
        d = pymupdf.open(path)
        for x, alt in funcs:
            w, b = _WHITE_BLACK.get(alt, _WHITE_BLACK["DeviceCMYK"])
            c1 = (w, b)[idx]
            rng = "/Range [0 100 -128 127 -128 127]" if alt == "Lab" else ""
            d.update_object(x, f"<< /FunctionType 2 /Domain [0 1] {rng} /C0 [{' '.join(map(str, w))}] "
                               f"/C1 [{' '.join(map(str, c1))}] /N 1 >>")
        pm = d[0].get_pixmap(dpi=dpi, colorspace=pymupdf.csRGB)
        return np.frombuffer(pm.samples, np.uint8).reshape(pm.h, pm.w, pm.n)[..., :3].astype(int)

    mask = np.abs(render(0) - render(1)).sum(-1) > 30
    return _regions(mask, 72 / dpi)


def _regions(mask, scale, cell=6):
    """Bounding boxes of connected blobs on a coarse grid (no scipy needed)."""
    import numpy as np
    h, w = mask.shape
    gh, gw = -(-h // cell), -(-w // cell)
    grid = np.zeros((gh, gw), bool)
    ys, xs = np.nonzero(mask)
    grid[ys // cell, xs // cell] = True
    seen, boxes = np.zeros_like(grid), []
    for sy, sx in zip(*np.nonzero(grid)):
        if seen[sy, sx]:
            continue
        stack, cells = [(sy, sx)], []
        seen[sy, sx] = True
        while stack:
            y, x = stack.pop()
            cells.append((y, x))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < gh and 0 <= nx < gw and grid[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        stack.append((ny, nx))
        cy, cx = zip(*cells)
        boxes.append([round(float(v), 1) for v in (min(cx) * cell * scale, min(cy) * cell * scale,
                                                    (max(cx) + 1) * cell * scale, (max(cy) + 1) * cell * scale)])
    return sorted(boxes, key=lambda b: -(b[2] - b[0]) * (b[3] - b[1]))
