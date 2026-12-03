"""FastAPI backend. Run:  uvicorn app.main:app --reload --port 8000  (from backend/)"""
from __future__ import annotations

import gc
import json
import shutil
import threading
import time
import traceback
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pymupdf
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import checks, engine, fixer, llm, parse
from . import spec as spec_mod

ROOT = Path(__file__).resolve().parent.parent
RUNS = ROOT / "runs"
RUNS.mkdir(exist_ok=True)
DATA = ROOT / "data"
SAMPLE = {"pdf": DATA / "berry_crunch_us_carton.pdf", "xlsx": DATA / "berry_crunch_us_content_sheet.xlsx"}

app = FastAPI(title="Greenlit: packaging artwork checker")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

_state: dict[str, dict] = {}       # run id -> live status while running
_arts: dict[str, parse.Artwork] = {}
_render_lock = threading.Lock()
_MAX_PX = 12_000_000
_lock = threading.Lock()


def _dir(rid: str) -> Path:
    d = RUNS / rid
    if not d.exists() or "/" in rid or ".." in rid:
        raise HTTPException(404, "Run not found")
    return d


def _art(rid: str, which="original") -> parse.Artwork:
    key = f"{rid}:{which}"
    if key not in _arts:
        f = _dir(rid) / ("artwork.pdf" if which == "original" else "fixed.pdf")
        if not f.exists():
            raise HTTPException(404, "No such artwork")
        while len(_arts) >= 3:  # keep only the last few artworks in memory (free host has 512 MB)
            _arts.pop(next(iter(_arts)))
        _arts[key] = parse.load(str(f))
    return _arts[key]


def _save(rid: str, report: dict):
    f = _dir(rid) / "report.json"
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(report, default=str), encoding="utf-8")
    tmp.replace(f)  # atomic: a reader never sees a half-written report


def _load(rid: str) -> dict:
    f = _dir(rid) / "report.json"
    if not f.exists():
        raise HTTPException(404, "Report not ready")
    return json.loads(f.read_text(encoding="utf-8"))


def _audit(rid: str, entry: dict):
    entry = {"at": datetime.now(timezone.utc).isoformat(timespec="seconds")} | entry
    with open(_dir(rid) / "audit.jsonl", "a", encoding="utf-8") as fh:
        fh.write(json.dumps(entry) + "\n")
    return entry


# ---------------------------------------------------------------- runs
MARKETS = {"US": ("us_fda.yaml", "company.yaml"), "IN": ("in_fssai.yaml", "company.yaml")}


def _market(rid: str) -> str:
    return json.loads((RUNS / rid / "meta.json").read_text(encoding="utf-8")).get("market", "US")


def _books(rid: str) -> list[dict]:
    return engine.load_rulebooks(MARKETS.get(_market(rid), MARKETS["US"]))


def _worker(rid: str, use_ai: bool):
    st = _state[rid]
    d = RUNS / rid
    try:
        t0 = time.time()
        st.update(stage="parsing", message="Reading the PDF: text, layers, dieline panels, inks")
        art = parse.load(str(d / "artwork.pdf"))
        _arts[f"{rid}:original"] = art
        spec = spec_mod.load(str(d / "content_sheet.xlsx"))
        books = _books(rid)
        st.update(stage="code", message="Running code checks (text, geometry, arithmetic, barcode)")
        findings, ai_rules = engine.run_code_checks(art, spec, books)
        report = _report(rid, art, spec, books, findings, ai_rules, t0, ai_pending=use_ai)
        _save(rid, report)
        st.update(stage="ai" if use_ai else "done", message="AI visual checks: two independent passes", report_ready=True)
        if use_ai and ai_rules:
            ai = llm.judge_rules(art, spec, ai_rules)
        else:
            ai = [checks.finding(r, "unverified", "AI checks were switched off for this run.", method="ai") for r in ai_rules]
        report = _report(rid, art, spec, books, findings + ai, ai_rules, t0, ai_pending=False)
        _save(rid, report)
        _audit(rid, {"event": "run_complete", "verdict": report["summary"]["verdict"], "counts": report["summary"]["counts"]})
        st.update(stage="done", message="Done")
    except Exception as e:
        traceback.print_exc()
        st.update(stage="error", message=f"{type(e).__name__}: {e}")


def _report(rid, art, spec, books, findings, ai_rules, t0, ai_pending):
    if ai_pending:
        findings = findings + [checks.finding(r, "pending", "AI check running…", method="ai") for r in ai_rules]
    findings = sorted(findings, key=lambda f: (engine.STATUS_ORDER.get(f["status"], 2.5), engine.SEV_ORDER.get(f["severity"], 3), f["rule_id"]))
    for i, f in enumerate(findings):
        f["id"] = f"F{i + 1:02d}"
    done = [f for f in findings if f["status"] != "pending"]
    meta = json.loads((RUNS / rid / "meta.json").read_text(encoding="utf-8"))
    return {
        "id": rid, "created": meta["created"], "files": meta["files"], "ai_pending": ai_pending,
        "market": meta.get("market", "US"),
        "artwork": {"width": art.page.rect.width, "height": art.page.rect.height,
                    "panels": [{"name": p.name, "rect": [round(v, 1) for v in p.rect],
                                "safe": [round(v, 1) for v in p.safe] if p.safe else None} for p in art.panels],
                    "pdp": art.pdp.name if art.pdp else None, "info_panel": art.info_panel.name if art.info_panel else None,
                    "inks": art.inks, "barcode_rect": [round(v, 1) for v in art.barcode_rect] if art.barcode_rect else None,
                    "hidden": [{"bbox": list(r.bbox), "text": r.text} for r in art.runs if r.hidden],
                    "text_runs": len(art.runs)},
        "spec": {k: v for k, v in spec.items() if k not in ("_cells",)},
        "spec_cells": spec.get("_cells", {}),
        "rulebooks": [{"name": b["name"], "file": b["file"], "rules": len(b["rules"])} for b in books],
        "findings": findings,
        "summary": engine.summarize(done) | {"pending": len(findings) - len(done)},
        "seconds": round(time.time() - t0, 1),
    }


@app.post("/api/runs")
async def create_run(pdf: UploadFile | None = File(None), xlsx: UploadFile | None = File(None),
                     sample: bool = Form(False), use_ai: bool = Form(True), market: str = Form("US")):
    rid = datetime.now().strftime("%m%d-%H%M%S-") + uuid.uuid4().hex[:4]
    d = RUNS / rid
    d.mkdir(parents=True)
    if sample or not pdf:
        shutil.copy(SAMPLE["pdf"], d / "artwork.pdf")
        shutil.copy(SAMPLE["xlsx"], d / "content_sheet.xlsx")
        names = {"pdf": SAMPLE["pdf"].name, "xlsx": SAMPLE["xlsx"].name}
    else:
        if not xlsx:
            raise HTTPException(400, "Upload the content sheet (.xlsx) with the artwork.")
        (d / "artwork.pdf").write_bytes(await pdf.read())
        (d / "content_sheet.xlsx").write_bytes(await xlsx.read())
        names = {"pdf": pdf.filename, "xlsx": xlsx.filename}
        try:
            pymupdf.open(str(d / "artwork.pdf"))
        except Exception:
            shutil.rmtree(d)
            raise HTTPException(400, "That file is not a readable PDF.")
    market = market if market in MARKETS else "US"
    (d / "meta.json").write_text(json.dumps({"created": datetime.now(timezone.utc).isoformat(timespec="seconds"), "files": names,
                                             "market": market}), encoding="utf-8")
    _state[rid] = {"stage": "queued", "message": "Queued", "report_ready": False}
    _audit(rid, {"event": "run_started", "files": names, "ai": use_ai})
    threading.Thread(target=_worker, args=(rid, use_ai), daemon=True).start()
    return {"id": rid}


@app.get("/api/runs")
def list_runs():
    out = []
    for d in sorted(RUNS.iterdir(), reverse=True):
        f = d / "report.json"
        if d.is_dir() and f.exists():
            r = json.loads(f.read_text(encoding="utf-8"))
            out.append({"id": r["id"], "created": r["created"], "files": r["files"], "summary": r["summary"],
                        "fixed": (d / "fix.json").exists(), "market": r.get("market", "US")})
    return out[:30]


@app.get("/api/runs/{rid}/status")
def run_status(rid: str):
    _dir(rid)
    st = _state.get(rid) or {"stage": "done" if (_dir(rid) / "report.json").exists() else "error", "message": ""}
    return st


@app.get("/api/runs/{rid}")
def get_run(rid: str):
    r = _load(rid)
    reviews = {}
    f = _dir(rid) / "audit.jsonl"
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            e = json.loads(line)
            if e.get("event") == "review":
                reviews[e["rule_id"]] = e
    for x in r["findings"]:
        if x["rule_id"] in reviews:
            x["review"] = reviews[x["rule_id"]]
    fx = _dir(rid) / "fix.json"
    r["fix"] = json.loads(fx.read_text(encoding="utf-8")) if fx.exists() else None
    return r


@app.get("/api/runs/{rid}/image")
def image(rid: str, dpi: int = 110, layers: str = "print", which: str = "original",
          x0: float | None = None, y0: float | None = None, x1: float | None = None, y1: float | None = None):
    dpi = max(20, min(dpi, 600))
    clip = pymupdf.Rect(x0, y0, x1, y1) if None not in (x0, y0, x1, y1) else None
    key = f"img-{which}-{layers}-{dpi}" + (f"-{x0:.0f}-{y0:.0f}-{x1:.0f}-{y1:.0f}" if clip else "") + ".png"
    cache = _dir(rid) / key
    if not cache.exists():
        with _render_lock:  # one render at a time keeps peak memory low
            if not cache.exists():
                art = _art(rid, which)
                r = clip or art.page.rect
                px = r.width * r.height * (dpi / 72) ** 2
                if px > _MAX_PX:  # cap pixel count; the browser scales the image anyway
                    dpi = int(dpi * (_MAX_PX / px) ** 0.5)
                png = art.print_png(dpi, clip) if layers == "print" else art.render_png(dpi, clip)
                cache.write_bytes(png)
                pymupdf.TOOLS.store_shrink(100)
    return FileResponse(cache, media_type="image/png", headers={"Cache-Control": "max-age=3600"})


@app.get("/api/runs/{rid}/file/{name}")
def get_file(rid: str, name: str):
    allowed = {"artwork.pdf": "application/pdf", "fixed.pdf": "application/pdf", "content_sheet.xlsx":
               "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "audit.jsonl": "text/plain"}
    if name not in allowed or not (_dir(rid) / name).exists():
        raise HTTPException(404)
    return FileResponse(_dir(rid) / name, media_type=allowed[name], filename=name)


# ---------------------------------------------------------------- reviewer loop
class Review(BaseModel):
    verdict: str            # confirmed | false_alarm | accepted_risk | reopen
    note: str = ""
    reviewer: str = "Reviewer"


@app.post("/api/runs/{rid}/findings/{rule_id}/review")
def review(rid: str, rule_id: str, body: Review):
    r = _load(rid)
    f = next((x for x in r["findings"] if x["rule_id"] == rule_id), None)
    if not f:
        raise HTTPException(404, "Finding not found")
    return _audit(rid, {"event": "review", "rule_id": rule_id, "finding_status": f["status"], "verdict": body.verdict,
                        "note": body.note, "reviewer": body.reviewer})


@app.get("/api/runs/{rid}/audit")
def audit(rid: str):
    f = _dir(rid) / "audit.jsonl"
    return [json.loads(x) for x in f.read_text(encoding="utf-8").splitlines()] if f.exists() else []


class Ask(BaseModel):
    question: str
    history: list[dict] = []


@app.post("/api/runs/{rid}/findings/{rule_id}/ask")
def ask(rid: str, rule_id: str, body: Ask):
    r = _load(rid)
    f = next((x for x in r["findings"] if x["rule_id"] == rule_id), None)
    if not f:
        raise HTTPException(404, "Finding not found")
    img = None
    if f.get("evidence"):
        b = pymupdf.Rect(f["evidence"][0]["bbox"])
        for e in f["evidence"][1:4]:
            b |= pymupdf.Rect(e["bbox"])
        b = (b + (-30, -30, 30, 30)) & _art(rid).page.rect
        img = _art(rid).print_png(200, b)
    spec = {k: v for k, v in r["spec"].items() if not k.startswith("_")}
    ans = llm.ask_finding(f, spec, body.question, body.history, img)
    _audit(rid, {"event": "question", "rule_id": rule_id, "question": body.question, "model": ans["model"]})
    return ans


# ---------------------------------------------------------------- Fix Agent
class FixReq(BaseModel):
    edits: list[dict]


def _apply_and_recheck(rid: str, edits: list[dict]) -> dict:
    """Apply edits to the ORIGINAL artwork, re-run every code check, compare with the first report."""
    d = _dir(rid)
    before = _load(rid)
    t0 = time.time()
    _arts.clear()  # free cached artworks first; the free host has 512 MB
    gc.collect()
    pymupdf.TOOLS.store_shrink(100)
    res = fixer.apply_fixes(str(d / "artwork.pdf"), edits, str(d / "fixed.pdf"))
    _arts.pop(f"{rid}:fixed", None)
    for k in list(d.glob("img-fixed-*")):
        k.unlink()
    # re-run every code check on the fixed file; AI findings are carried over (text-only edits)
    art2 = parse.load(str(d / "fixed.pdf"))
    spec = spec_mod.load(str(d / "content_sheet.xlsx"))
    after, _ = engine.run_code_checks(art2, spec, _books(rid))
    after += [f for f in before["findings"] if f["method"] == "ai"]
    cmp = fixer.compare(before["findings"], after)
    fixed_ids = {e["rule_id"] for e in res["edits"] if e["status"] == "applied"} & set(cmp["resolved"])
    brief = fixer.designer_brief([f for f in before["findings"] if f["rule_id"] not in cmp["resolved"]], fixed_ids)
    after_sorted = engine.sort_findings(after)
    out = res | {"compare": cmp, "summary_before": before["summary"], "summary_after": engine.summarize(after_sorted),
                 "findings_after": after_sorted, "brief": brief, "seconds": round(time.time() - t0, 1),
                 "spec_updates": [e for e in edits if e.get("spec_update")], "requested": edits}
    (d / "fix.json").write_text(json.dumps(out, default=str), encoding="utf-8")
    return out


@app.post("/api/runs/{rid}/fix")
def fix(rid: str, body: FixReq):
    out = _apply_and_recheck(rid, body.edits)
    cmp = out["compare"]
    _audit(rid, {"event": "fix_applied", "applied": out["applied"], "skipped": len(out["edits"]) - out["applied"],
                 "resolved": cmp["resolved"], "new": cmp["new"]})
    return out


def _blocks(rid: str) -> list[dict]:
    """Every horizontal text block of the original artwork, grouped the way the checks read it."""
    art = _art(rid)
    groups, out, done = {}, [], set()
    for r in art.visible_runs():
        groups.setdefault(r.seqno, []).append(r)
    for runs in groups.values():
        if runs[0].id in done or abs(runs[0].dir[1]) > 0.05:
            continue
        runs = checks._grow(art, list(runs))
        done |= {r.id for r in runs}
        p = checks.Para(runs)
        if not p.text.strip():
            continue
        body = max(runs, key=lambda r: len(r.text))
        table = any(a is not b and min(a.rect.y1, b.rect.y1) - max(a.rect.y0, b.rect.y0) > 0.5 * a.size
                    and b.rect.x0 - a.rect.x1 > 1.5 * a.size for a in runs for b in runs)   # columns on one line
        out.append({"runs": [r.id for r in runs], "text": p.text.strip(), "bbox": [round(v, 1) for v in p.rect],
                    "font": body.font, "size": round(body.size, 1), "panel": body.panel,
                    "editable": not table, "why_not": "Tables keep their column layout: edit them in the native file." if table else None})
    return out


def _applied(rid: str) -> list[dict]:
    """Edits from the last fix that actually applied (the per-edit log is 1:1 with the requested edits)."""
    fx = _dir(rid) / "fix.json"
    if not fx.exists():
        return []
    j = json.loads(fx.read_text(encoding="utf-8"))
    return [e for e, log in zip(j.get("requested", []), j.get("edits", [])) if log["status"] == "applied"]


@app.get("/api/runs/{rid}/blocks")
def blocks(rid: str):
    edited = {tuple(e["runs"]): e["text"] for e in _applied(rid) if e.get("op") == "replace_block"}
    return [b | ({"edited_text": edited[tuple(b["runs"])]} if tuple(b["runs"]) in edited else {}) for b in _blocks(rid)]


class EditReq(BaseModel):
    runs: list[str]
    text: str
    label: str | None = None


@app.post("/api/runs/{rid}/edit")
def manual_edit(rid: str, body: EditReq):
    """A reviewer's own text correction typed on the canvas. Earlier edits that applied are kept and re-applied."""
    mine = set(body.runs)
    keep = [e for e in _applied(rid) if not mine & set(e.get("runs") or [e.get("run")])]
    edit = {"op": "replace_block", "runs": body.runs, "text": body.text.strip(), "rule_id": "manual",
            "finding_id": None, "label": body.label or "Edit on canvas"}
    out = _apply_and_recheck(rid, keep + [edit])
    mine_log = out["edits"][-1]
    _audit(rid, {"event": "canvas_edit", "text": body.text.strip()[:200], "status": mine_log["status"],
                 "resolved": out["compare"]["resolved"], "new": out["compare"]["new"]})
    return out


@app.get("/api/runs/{rid}/brief")
def brief(rid: str):
    r = _load(rid)
    fx = _dir(rid) / "fix.json"
    if fx.exists():
        return json.loads(fx.read_text(encoding="utf-8"))["brief"]
    return fixer.designer_brief(r["findings"], set())


# ---------------------------------------------------------------- rulebooks
@app.get("/api/rulebooks")
def rulebooks():
    files = dict.fromkeys(f for fs in MARKETS.values() for f in fs)
    return [{"name": b["name"], "file": b["file"], "market": b.get("market"), "rules": b["rules"]} for b in engine.load_rulebooks(tuple(files))]


@app.get("/api/bench")
def bench_results():
    p = ROOT / "bench" / "results.json"   # written by `python -m app.bench`
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


@app.get("/api/rulebooks/source")
def rulebook_source():
    return {"markdown": (engine.RULES_DIR / "company_rulebook.md").read_text(encoding="utf-8")}


class Compile(BaseModel):
    markdown: str


@app.post("/api/rulebooks/compile")
def compile_rulebook(body: Compile):
    try:
        return llm.compile_rules(body.markdown)
    except llm.AIUnavailable as e:
        raise HTTPException(503, str(e))


@app.get("/api/health")
def health():
    import os
    return {"ok": True, "ai_configured": bool(os.getenv("GEMINI_API_KEY")), "models": llm.MODELS}


# serve the built frontend (frontend/dist) when present
DIST = ROOT.parent / "frontend" / "dist"
if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="ui")
