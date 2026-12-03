<div align="center">

# ✅ Greenlit

### Is this packaging artwork ready to print? Greenlit answers in about a minute, and shows its proof.

**Esko AIForge 3 · Problem 2: Packaging Artwork Compliance Checker**

[**Live demo**](https://frontend-three-mu-30.vercel.app) · [Architecture](#architecture) · [Results](#results-on-the-hackathon-sample) · [Run it locally](#run-it)

![Python](https://img.shields.io/badge/Python-3.11+-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Gemini](https://img.shields.io/badge/Google_Gemini-8E75B2?logo=googlegemini&logoColor=white)
![Test bench](https://img.shields.io/badge/test_bench-10%2F10_caught%2C_0_false_alarms-2F6B3A)

![Greenlit home](docs/screenshots/home.png)

</div>

## The problem in one paragraph

A food carton carries dozens of legal and brand rules. The net weight must sit on the front panel and be tall enough. The nutrition panel has to add up. Every allergen must be declared, and "No added sugar" is not allowed next to honey. Today a person checks this by hand against a printed proof. One missed line means a reprint of the whole run, or a recall.

## Our answer: code measures, AI looks, a person decides

Most "AI compliance" tools ask a model to read the label and guess. We did the opposite.

- **Anything measurable is checked by code** on the vector PDF itself: text, font size in mm, position on the dieline, colour and ink, nutrition maths, the barcode, and a word-by-word diff against the approved content sheet. These results are exact and repeatable, and only they can fail an artwork.
- **Gemini only looks at what code cannot judge**, such as logos, seals and visual claims. It looks twice. If both passes agree, the finding goes to **Review** for a person. If they disagree, it is marked **Can't verify** instead of guessing. AI never fails an artwork on its own.
- **Every finding shows its proof**: a box on the artwork, the measured value, the rule ID and the exact sentence of the regulation (FDA 21 CFR 101, FSSAI 2020 or the brand guide) that it comes from.

![Results](docs/screenshots/results.png)

## Results on the hackathon sample

| | |
|---|---|
| **Verdict** | **Not ready to launch.** 21 must fix (8 critical), 7 review, 0 can't verify, 13 passed, out of 41 rules |
| **Speed** | Code checks take about 1 second. AI checks take 40 to 80 seconds the first time and are cached after |
| **Fix Agent** | 3 of 4 proposed edits applied in the original font, **0 pixels changed** outside the edited boxes. The 4th needs more room, so it goes to the designer brief |
| **India launch, same carton** | 19 must fix, 4 review, 12 passed. The US pack has no veg mark, FSSAI licence, importer, origin, MRP, batch or per-100 g nutrition |
| **Error-injection test bench** | 10 real errors written into the PDF (storage text, marketing copy, allergen, net quantity, servings, %DV footnote, ingredient order, sugars, saturated fat, calories). **10/10 caught, 0 false alarms.** Reproduce with `python -m app.bench` |

Planted errors it finds on the sample include: "VEGANS" on a pack with honey, "No added sugar" with cane and coconut sugar, almonds listed as "may contain" although they are an ingredient, honey at 1% on the pack vs 9% on the sheet, wrong %DV maths, and net weight missing from the front panel.

## Features

| | |
|---|---|
| **Reads the real PDF** | Every text run with font, size, colour and layer. Dieline panels (front, back, sides, flaps). Non-printing layers like cut, crease and dimensions are filtered out. Hidden text under other artwork and unapproved spot inks are found. |
| **Content sheet diff** | Ingredients, allergens, storage, marketing and dietary text are diffed word by word against the approved Excel sheet, with the source cell (e.g. `Content Sheet - US!B26`). |
| **Nutrition maths** | Calories recomputed from fat, carbs and protein (4/4/9). Every %DV recalculated from FDA Daily Values. Serving size × servings vs pack size. Sugars ≤ carbs, saturated + trans ≤ total fat. |
| **Type size in mm** | Glyph ink measured at 1200 dpi: the 1/16 inch minimum, and net-quantity height by front-panel area. |
| **Barcode and prepress** | Bars decoded from the vector drawing, check digit and magnification checked. Safe area and hidden objects. |
| **AI visual checks** | Logos, seals and visual claims. Gemini looks at the whole carton and at 200 dpi panel crops, and can only answer from a fixed list per rule. |
| **Two launch markets** | United States (FDA, 23 rules) or India (FSSAI, 18 rules), plus the brand rulebook (17 rules). Every rule quotes its source word for word. |
| **Rulebook compiler** | Write a brand rule in plain English and Gemini turns it into an executable rule. The server rejects it unless every quoted source sentence appears word for word, and a person approves it. |
| **Fix Agent** | Proposes text fixes, and nothing changes until a person approves. It removes exactly the old text objects, writes the new text in the original font, size and leading, pixel-compares the page, rolls back any edit that touches pixels outside its box, then re-runs every check. The rest goes to a downloadable designer brief. |
| **Edit on the canvas** | Click any text on the artwork, type the correction, and every rule is re-checked in about 4 seconds. |
| **3D carton** | The flat dieline folds into the real carton in the browser, with each open issue pinned where it prints. |
| **Review and audit** | Confirm, mark as false alarm or accept the risk on each finding. Ask the AI a follow-up question. Every decision goes to an audit log, and the whole run prints as a report. |

<table>
<tr><td><img src="docs/screenshots/finding.png" alt="Finding with evidence"/><br/><sub><b>Evidence:</b> the box on the artwork, the measured value and the cited rule</sub></td>
<td><img src="docs/screenshots/carton-3d.png" alt="3D carton"/><br/><sub><b>3D carton:</b> every issue pinned where it prints</sub></td></tr>
<tr><td><img src="docs/screenshots/fix-agent.png" alt="Fix Agent plan"/><br/><sub><b>Fix Agent:</b> a person approves the plan first</sub></td>
<td><img src="docs/screenshots/fix-result.png" alt="Fix Agent result"/><br/><sub><b>Verified:</b> 0 pixels moved outside the edits, all checks re-run</sub></td></tr>
<tr><td><img src="docs/screenshots/rulebooks.png" alt="Rulebooks"/><br/><sub><b>Rulebooks:</b> FDA, FSSAI, brand, and the plain-English compiler</sub></td>
<td><img src="docs/screenshots/history.png" alt="History"/><br/><sub><b>History:</b> every run kept with its verdict</sub></td></tr>
</table>

## Architecture

```mermaid
flowchart LR
  PDF[Artwork PDF] --> P[Parse · PyMuPDF]
  XLSX[Content sheet .xlsx] --> S[Spec · openpyxl]
  RB[Rulebooks YAML<br/>FDA · FSSAI · Brand] --> E
  MD[Plain-English rulebook] --> C[AI compiler + quote check] --> RB
  P --> E[Code checks · deterministic]
  S --> E
  P --> A[AI judge · Gemini, 2 passes]
  E --> V[Verdict + findings with evidence]
  A --> V
  V --> UI[React workspace · review · audit · report]
  UI --> F[Fix Agent: approve → edit → pixel guard → re-check]
  F --> O[Fixed PDF + designer brief]
```

![Architecture](docs/architecture.png)

## How AI is used, and where it is not

| Task | Done by | Why |
|---|---|---|
| Text, numbers, sizes, maths, barcode, inks | Code | Measurable, so it must be exact and repeatable |
| Logos, seals, visual claims | Gemini, two passes | Needs eyes. Agreement → Review, disagreement → Can't verify |
| Plain-English rule → executable rule | Gemini | Validated: known check types only, quotes verified word for word, approved by a person |
| Follow-up questions on a finding | Gemini | Gets the finding, the content sheet and an artwork crop as context |
| Editing the PDF | Code | The AI never writes to the artwork |

Models: `gemini-3-flash-preview`, falling back to `gemini-3.5-flash-lite` and `gemini-3.1-flash-lite` with retries. Responses are cached by a hash of the prompt and images, so the sample demo gives the same answer every time.

## Tech stack

**Backend:** Python, FastAPI, PyMuPDF (PDF parsing, rendering and text edits), openpyxl, zxing-cpp (barcodes), Google Gemini. **Frontend:** React, TypeScript, Vite, Tailwind CSS 4, three.js. **Deploy:** frontend on Vercel, backend in Docker on Render.

## Run it

Requirements: Python 3.11+ and Node 20.19+ (or 22.12+).

```bash
# 1. Backend
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env        # then put your Gemini API key in .env (optional: code checks work without it)

# 2. Frontend (built once, then served by the backend)
cd ../frontend
npm install
npm run build

# 3. Start
cd ../backend
uvicorn app.main:app --port 8000
```

Open http://localhost:8000 and click **Try the sample**. For frontend development, run `npm run dev` in `frontend/` (port 5173, proxies `/api` to 8000).

Test bench: `cd backend && python -m app.bench`.

## Project layout

```
backend/
  app/
    parse.py     PDF → artwork model (runs, panels, layers, inks, hidden text, ink coverage)
    spec.py      content sheet → fields with cell references
    checks.py    the deterministic checks (one function per check type)
    engine.py    loads rulebooks, runs checks, verdict
    llm.py       Gemini: two-pass judge, rulebook compiler, finding Q&A, cache
    fixer.py     Fix Agent: exact text-object removal, in-place reflow, pixel guard, designer brief
    bench.py     error-injection test bench
    main.py      FastAPI API + serves the built frontend
  rules/         us_fda.yaml, in_fssai.yaml, company.yaml, company_rulebook.md (plain-language source)
  data/          hackathon sample PDF and content sheet
  bench/         latest bench results
frontend/src/    React app: Home, Workspace (Viewer + Detail + canvas edit), Carton3D (three.js), FixAgent, Rules, Report
docs/            architecture diagram and screenshots
```

## API

<details>
<summary>All endpoints</summary>


| Method | Path | |
|---|---|---|
| POST | `/api/runs` | multipart `pdf` + `xlsx`, or `sample=true`; `use_ai`; `market` (`US` or `IN`) |
| GET | `/api/runs`, `/api/runs/{id}`, `/api/runs/{id}/status` | list, full report, progress |
| GET | `/api/runs/{id}/image` | render (`dpi`, `layers=print\|all`, `which=original\|fixed`, optional clip) |
| POST | `/api/runs/{id}/findings/{rule_id}/review` | reviewer decision (`confirmed`, `false_alarm`, `accepted_risk`, `approved`) |
| POST | `/api/runs/{id}/findings/{rule_id}/ask` | follow-up question to the AI |
| POST | `/api/runs/{id}/fix` | apply approved edits, re-check, compare |
| GET/POST | `/api/runs/{id}/blocks`, `/api/runs/{id}/edit` | editable text blocks; apply one typed correction and re-check |
| GET | `/api/runs/{id}/brief`, `/api/runs/{id}/audit` | designer brief, audit log |
| GET/POST | `/api/rulebooks`, `/api/rulebooks/compile` | rules, compile plain-language rulebook |
| GET | `/api/bench`, `/api/health` | bench results, health |


</details>

## Limits we know about

- One page per PDF (a flat carton layout). US and India food labelling rules. The India rulebook covers the main FSSAI declarations; Legal Metrology details (MRP format, consumer care) are only checked for presence.
- The 3D view needs a dieline with four side panels in one row; other shapes stay in the 2D viewer.
- The Fix Agent edits text only. Letter-spacing (tracking) is not reproduced, and edits that need a font the file does not embed, or more room than the layout has, go to the designer instead.
- AI findings are advisory by design. Final release decisions are made by a person.
- The live demo runs on free hosting. The backend sleeps when idle (the first request can take about a minute) and stored runs are cleared when it restarts.

## Security

The Gemini key lives only in `backend/.env`, which is git-ignored. It is never in the code or the history.
