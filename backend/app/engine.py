"""Run every rule in the rulebooks against one artwork + content sheet."""
from __future__ import annotations

import time
import traceback
from pathlib import Path

import yaml

from . import checks, parse, spec as spec_mod

RULES_DIR = Path(__file__).resolve().parent.parent / "rules"
SEV_ORDER = {"critical": 0, "major": 1, "minor": 2}
STATUS_ORDER = {"fail": 0, "review": 1, "unverified": 2, "pending": 2.5, "pass": 3}


def load_rulebooks(names=("us_fda.yaml", "company.yaml")) -> list[dict]:
    books = []
    for n in names:
        p = RULES_DIR / n
        if p.exists():
            b = yaml.safe_load(p.read_text(encoding="utf-8"))
            b["file"] = n
            books.append(b)
    return books


def run_code_checks(art, spec, books) -> tuple[list[dict], list[dict]]:
    """Returns (findings, ai_rules). AI rules are run later by llm.judge."""
    out, ai_rules = [], []
    for book in books:
        for rule in book["rules"]:
            rule = {**rule, "rulebook": book["name"]}
            if rule["check"] in checks.AI_CHECKS:
                ai_rules.append(rule)
                continue
            fn = checks.CHECKS.get(rule["check"])
            if not fn:
                out.append(checks.finding(rule, "unverified", f"No check named '{rule['check']}'."))
                continue
            try:
                res = fn(art, spec, rule)
                out.extend(res if isinstance(res, list) else [res])
            except Exception as e:  # one broken rule must not kill the run
                traceback.print_exc()
                out.append(checks.finding(rule, "unverified", f"Check crashed: {e}"))
    return out, ai_rules


def summarize(findings: list[dict]) -> dict:
    counts = {s: 0 for s in ("fail", "review", "unverified", "pass")}
    for f in findings:
        if f["status"] in counts:
            counts[f["status"]] += 1
    crit = [f for f in findings if f["status"] == "fail" and f["severity"] == "critical"]
    if crit:
        verdict = "NOT_READY"
    elif counts["fail"]:
        verdict = "NOT_READY"
    elif counts["review"] or counts["unverified"]:
        verdict = "NEEDS_REVIEW"
    else:
        verdict = "READY"
    total = len(findings) or 1
    return {"verdict": verdict, "counts": counts, "critical_fails": len(crit),
            "score": round(100 * counts["pass"] / total)}


def sort_findings(findings):
    return sorted(findings, key=lambda f: (STATUS_ORDER[f["status"]], SEV_ORDER.get(f["severity"], 3), f["rule_id"]))


def run(pdf_path: str, xlsx_path: str, use_ai: bool = True, books=None) -> dict:
    t0 = time.time()
    art = parse.load(pdf_path)
    spec = spec_mod.load(xlsx_path)
    books = books or load_rulebooks()
    findings, ai_rules = run_code_checks(art, spec, books)
    if ai_rules:
        if use_ai:
            from . import llm
            findings += llm.judge_rules(art, spec, ai_rules)
        else:
            findings += [checks.finding(r, "unverified", "AI checks were switched off for this run.", method="ai")
                         for r in ai_rules]
    findings = sort_findings(findings)
    for i, f in enumerate(findings):
        f["id"] = f"F{i + 1:02d}"
    return {
        "artwork": {"file": Path(pdf_path).name, "width": art.page.rect.width, "height": art.page.rect.height,
                    "panels": [{"name": p.name, "rect": list(p.rect), "safe": list(p.safe) if p.safe else None}
                               for p in art.panels],
                    "pdp": art.pdp.name if art.pdp else None,
                    "info_panel": art.info_panel.name if art.info_panel else None,
                    "inks": art.inks},
        "spec": {k: v for k, v in spec.items() if not k.startswith("_")} | {"_source": spec["_source"]},
        "rulebooks": [{"name": b["name"], "file": b["file"], "rules": len(b["rules"])} for b in books],
        "findings": findings,
        "summary": summarize(findings),
        "seconds": round(time.time() - t0, 1),
    }, art
