"""Gemini calls: model fallback chain, retries, on-disk cache, JSON output.

AI findings are never a definite "fail". Two independent passes (whole
carton, then close-up panel crops) must agree; if they do not, the
finding is "unverified" and a person decides.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import time
from pathlib import Path

from dotenv import load_dotenv

from . import checks

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
CACHE = ROOT / "cache"
CACHE.mkdir(exist_ok=True)
MODELS = [m.strip() for m in os.getenv(
    "GEMINI_MODELS", "gemini-3-flash-preview,gemini-3.5-flash-lite,gemini-3.1-flash-lite").split(",") if m.strip()]
_client = None


class AIUnavailable(Exception):
    pass


def _get_client():
    global _client
    if _client is None:
        key = os.getenv("GEMINI_API_KEY")
        if not key:
            raise AIUnavailable("GEMINI_API_KEY is not set (add it to backend/.env).")
        from google import genai
        from google.genai import types
        _client = genai.Client(api_key=key, http_options=types.HttpOptions(api_version="v1beta", timeout=90_000))
    return _client


def ask(task: str, prompt: str, images: list[tuple[str, bytes]] = (), as_json=True, use_cache=True):
    """images: list of (caption, png bytes). Returns (data, model)."""
    h = hashlib.sha256((task + "\n" + prompt + str(as_json)).encode())
    for cap, img in images:
        h.update(cap.encode())
        h.update(hashlib.sha256(img).digest())
    path = CACHE / f"{task}-{h.hexdigest()[:20]}.json"
    if use_cache and path.exists():
        c = json.loads(path.read_text(encoding="utf-8"))
        return c["data"], c["model"] + " (cached)"
    from google.genai import types
    parts = []
    for cap, img in images:
        parts += [types.Part.from_text(text=cap), types.Part.from_bytes(data=img, mime_type="image/png")]
    parts.append(types.Part.from_text(text=prompt))
    cfg = types.GenerateContentConfig(response_mime_type="application/json" if as_json else "text/plain")
    last = None
    for model in MODELS:
        for attempt in range(2):
            try:
                resp = _get_client().models.generate_content(model=model, contents=parts, config=cfg)
                text = resp.text or ""
                data = _parse_json(text) if as_json else text.strip()
                path.write_text(json.dumps({"model": model, "task": task, "at": time.time(), "data": data}, indent=1), encoding="utf-8")
                return data, model
            except AIUnavailable:
                raise
            except Exception as e:  # busy / rate-limited / bad JSON: retry, then next model
                last = e
                msg = str(e)
                if any(c in msg for c in ("429", "503", "500", "UNAVAILABLE", "RESOURCE_EXHAUSTED", "JSON")):
                    time.sleep(1.5 * (attempt + 1))
                    continue
                break
    raise AIUnavailable(f"All Gemini models failed ({type(last).__name__}: {str(last)[:160]})")


def _parse_json(text: str):
    text = text.strip()
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if m:
        text = m.group(1)
    try:
        return json.loads(text)
    except json.JSONDecodeError as e:
        raise ValueError(f"JSON parse error: {e}") from e


# ---------------------------------------------------------------- 2-pass judge
JUDGE_PROMPT = """You are a packaging prepress and regulatory reviewer looking at {what}.
Answer every question independently, using only what is visibly printed. Do not guess:
if you cannot see it clearly, answer "unclear".
{text_block}
Questions:
{questions}

Return JSON: {{"answers": [{{"id": "<question id>", "answer": "<one of the allowed answers>",
"confidence": <0..1>, "reason": "<one short sentence saying what you saw and where>",
"image": <number of the image holding the evidence, or 1>,
"box_2d": [ymin, xmin, ymax, xmax] of the evidence in that image, normalised 0-1000, or null}}]}}"""


def _allowed(rule):
    p = rule["params"]
    if rule["check"] == "ai_symbol":
        return {"ok": ["present"], "bad": ["absent"]}
    return p.get("answers", {"ok": ["yes"], "bad": ["no"]})


def _question(rule):
    p = rule["params"]
    a = _allowed(rule)
    q = p["question"] if rule["check"] == "ai_judge" else f"Is the {p['symbol']} printed anywhere on the artwork?"
    return f'- id "{rule["id"]}": {q} Allowed answers: {", ".join(a["ok"] + a["bad"] + ["unclear"])}.'


def _box_to_page(box, rect):
    if not box or len(box) != 4:
        return None
    y0, x0, y1, x1 = [max(0, min(1000, float(v))) / 1000 for v in box]
    return [rect.x0 + x0 * rect.width, rect.y0 + y0 * rect.height, rect.x0 + x1 * rect.width, rect.y0 + y1 * rect.height]


def judge_rules(art, spec, rules):
    if not rules:
        return []
    questions = "\n".join(_question(r) for r in rules)
    text_block = ""
    if any(r["params"].get("use_text") for r in rules):
        text_block = ("\nText extracted from the PDF (exact, use it to read small print):\n"
                      + "\n".join(f"[{p.name}] {art.text(p.name)}" for p in art.panels if art.text(p.name).strip())[:6000] + "\n")
    page = art.page.rect
    big = max(p.rect.width * p.rect.height for p in art.panels) if art.panels else 1
    crops = [p for p in art.panels if p.rect.width * p.rect.height > 0.15 * big]
    from concurrent.futures import ThreadPoolExecutor
    full = [("Image 1: whole carton", art.print_png(dpi=110))]
    imgs = [(f"Image {i + 1}: {p.name}", art.print_png(dpi=200, clip=p.rect)) for i, p in enumerate(crops)]
    try:
        with ThreadPoolExecutor(2) as ex:   # the two passes are independent: run them side by side
            f1 = ex.submit(ask, "judge-full", JUDGE_PROMPT.format(what="a flat (unfolded) carton, printing layers only",
                                                                text_block=text_block, questions=questions), full)
            f2 = ex.submit(ask, "judge-crops", JUDGE_PROMPT.format(what="close-up crops of each panel of a carton (captioned)",
                                                                 text_block=text_block, questions=questions), imgs)
            (a1, m1), (a2, m2) = f1.result(), f2.result()
    except AIUnavailable as e:
        return [checks.finding(r, "unverified", f"AI check could not run: {e}", method="ai") for r in rules]
    by1 = {x.get("id"): x for x in (a1 or {}).get("answers", [])}
    by2 = {x.get("id"): x for x in (a2 or {}).get("answers", [])}
    out = []
    for r in rules:
        allowed = _allowed(r)
        x1, x2 = by1.get(r["id"], {}), by2.get(r["id"], {})
        ans1, ans2 = str(x1.get("answer", "unclear")).lower(), str(x2.get("answer", "unclear")).lower()
        evid = []
        b1 = _box_to_page(x1.get("box_2d"), page)
        if b1:
            evid.append(checks.ev(b1, "AI pass 1 (whole carton)", art, x1.get("reason", "")))
        idx = int(x2.get("image") or 1) - 1
        crop = crops[idx] if 0 <= idx < len(crops) else None
        b2 = _box_to_page(x2.get("box_2d"), crop.rect) if crop else None
        if b2:
            evid.append(checks.ev(b2, "AI pass 2 (close-up)", art, x2.get("reason", "")))
        conf = round((float(x1.get("confidence") or 0) + float(x2.get("confidence") or 0)) / 2, 2)
        details = {"pass1": {"answer": ans1, "reason": x1.get("reason"), "model": m1},
                   "pass2": {"answer": ans2, "reason": x2.get("reason"), "model": m2, "image": crop.name if crop else None}}
        want_panel = checks._panel_name(art, r["params"].get("panel"))
        if ans1 != ans2:
            out.append(checks.finding(r, "unverified", f"The two AI passes disagree (whole carton: {ans1}; close-up: {ans2}). A person needs to check.",
                                      evid, method="ai", details=details, confidence=conf))
        elif ans1 in allowed["ok"]:
            if want_panel and crop and b2 and crop.name != want_panel:
                out.append(checks.finding(r, "review", f"Found, but on the {crop.name}, not the {want_panel}. {x2.get('reason', '')}",
                                          evid, method="ai", details=details, confidence=conf))
            else:
                out.append(checks.finding(r, "pass", f"AI check, both passes agree: {ans1.replace('_', ' ')}. {x1.get('reason', '')}",
                                          evid, method="ai", details=details, confidence=conf))
        elif ans1 in allowed["bad"]:
            out.append(checks.finding(r, "review", f"AI check, both passes agree: {ans1.replace('_', ' ')}. {x1.get('reason', '')} Please confirm.",
                                      evid, method="ai", details=details, confidence=conf,
                                      fix={"suggestion": r.get("why", ""), "auto": False}))
        else:
            out.append(checks.finding(r, "unverified", f"The AI could not tell ({ans1}). {x1.get('reason', '')}",
                                      evid, method="ai", details=details, confidence=conf))
    return out


# ---------------------------------------------------------------- rulebook compiler
PRIMITIVES = """Available checks (use ONLY these; params exactly as shown):
- text_present {pattern: regex, panel: pdp|info|null}   text must appear (optionally on a panel)
- text_absent {pattern: regex, review: true|false}       text must not appear
- spec_match {field: ingredients|allergen|storage|marketing_copy|dietary|statement_of_identity, anchor: regex of the first words or null}  artwork text equals the approved content sheet
- net_quantity {aspect: on_pdp|bottom_30|dual_units|net_wt_term|min_height|matches_spec}
- min_text_height {anchor: regex, char: "o", min_mm: number}   physical letter height
- min_font_pt {min_pt: number}
- info_panel_placement {}  address {}  ingredient_order {}  allergen_advisory {}
- claim_conflict {claim: regex of the claim, conflicts: [ingredient words that contradict it]}
- nutrition {aspect: us_format|calories|dv_math|consistency|added_sugars|servings|servings_spec}
- front_of_pack_eu {}  hidden_content {}  safe_area {}
- allowed_inks {inks: [ink names]}
- barcode {aspect: decode|matches_spec|magnification}
- ai_symbol {symbol: description, panel: pdp|null}     AI looks for a logo/symbol (result is at most "needs review")
- ai_judge {question: text, answers: {ok: [snake_case answers], bad: [snake_case answers]}}   AI visual judgement (at most "needs review")"""

COMPILE_PROMPT = """Turn this packaging rulebook into executable rules.

{primitives}

Rulebook (markdown):
<<<
{markdown}
>>>

For EVERY requirement sentence in the rulebook make one rule (split a sentence into several rules if it lists several checkable things).
Return JSON: {{"name": "<rulebook name>", "rules": [{{"id": "<PREFIX-AREA-NN>", "title": "<short>", "category": "<section name>",
"severity": "critical|major|minor", "check": "<check name>", "params": {{...}}, "why": "<one sentence>",
"source": {{"doc": "<rulebook name>", "clause": "<number>", "quote": "<the exact sentence copied from the rulebook>"}}}}],
"unmapped": [{{"clause": "<number>", "quote": "<sentence>", "reason": "<why no check fits>"}}]}}
Rules on safety (allergens, false claims, wrong product data) are critical; legal format issues are major; print quality is minor."""


def compile_rules(markdown: str, prefix="CO") -> dict:
    data, model = ask("compile", COMPILE_PROMPT.format(primitives=PRIMITIVES, markdown=markdown))
    flat = re.sub(r"\s+", " ", markdown)
    ok, problems = [], []
    for r in data.get("rules", []):
        issues = []
        if r.get("check") not in checks.CHECKS and r.get("check") not in checks.AI_CHECKS:
            issues.append(f"unknown check “{r.get('check')}”")
        quote = re.sub(r"\s+", " ", (r.get("source") or {}).get("quote", "")).strip(' "')
        if not quote or quote.replace("...", "").split("…")[0][:40] not in flat:
            issues.append("source quote not found word-for-word in the rulebook")
        r["validation"] = {"ok": not issues, "issues": issues}
        (ok if not issues else problems).append(r)
    return {"name": data.get("name", "Compiled rulebook"), "model": model, "rules": ok + problems,
            "valid": len(ok), "invalid": len(problems), "unmapped": data.get("unmapped", [])}


# ---------------------------------------------------------------- Q&A on a finding
QA_PROMPT = """You are the assistant inside a packaging artwork compliance checker. A reviewer asks about one finding.
Answer in at most 120 words, plain language, using ONLY the finding data, the rule source and the content-sheet values below.
If the data does not answer the question, say so and say what a person should check. Never invent regulations or numbers.

Finding (JSON):
{finding}

Content sheet values:
{spec}

Previous conversation:
{history}

Question: {question}"""


def ask_finding(finding: dict, spec: dict, question: str, history: list[dict] = (), image: bytes | None = None) -> dict:
    slim = {k: finding.get(k) for k in ("rule_id", "title", "status", "severity", "message", "why", "source", "expected", "found", "fix", "details", "method")}
    spec_txt = "\n".join(f"{k}: {v}" for k, v in spec.items() if not k.startswith("_") and k != "nutrition")[:3000]
    hist = "\n".join(f"{m['role']}: {m['text']}" for m in history[-6:]) or "(none)"
    imgs = [("Crop of the artwork around the evidence", image)] if image else []
    try:
        text, model = ask("qa", QA_PROMPT.format(finding=json.dumps(slim, ensure_ascii=False, default=str)[:6000],
                                                 spec=spec_txt, history=hist, question=question), imgs, as_json=False)
        return {"answer": text, "model": model}
    except AIUnavailable as e:
        return {"answer": f"The AI assistant is unavailable right now ({e}). The finding above still holds: it came from a code check.", "model": None}
