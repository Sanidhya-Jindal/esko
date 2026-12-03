# Greenlit: is this packaging artwork ready to launch?

Esko AIForge 3, Problem 2. Greenlit checks a print-ready packaging PDF against the approved content sheet, the labelling law of the launch market (US FDA 21 CFR 101 or India FSSAI 2020) and a company rulebook. It shows every problem on the pack, with the measured value, the rule it breaks and the sentence that rule comes from. Problems it can fix safely, it fixes in the PDF itself.

**Code measures, AI looks, a person decides.** Only deterministic code checks can fail an artwork. AI checks can at most send a finding to human review, and when two independent AI passes disagree the finding is marked "Can't verify" instead of guessing.

![Home](docs/screenshots/home.png)

![Workspace](docs/screenshots/workspace.png)

## What it does

| | |
|---|---|
| **Reads the real PDF** | Text runs with font, size, colour and layer. Dieline panels (front/PDP, info panel, flaps). Non-printing layers (cut, crease, dimensions) are filtered out. Hidden text under other artwork, spot inks and barcode bars are found. |
| **Content sheet diff** | Ingredients, allergens, storage, marketing copy and dietary text are diffed word by word against the approved sheet, with the source cell (e.g. `Content Sheet - US!B26`). |
| **Nutrition maths** | Calories recomputed from fat, carbohydrate and protein. Every %DV recalculated from FDA Daily Values. Serving size × servings vs. pack size. Internal consistency (sugars ≤ carbohydrate, saturated + trans ≤ total fat). |
| **Type size in mm** | Glyph ink measured at 1200 dpi: the 1/16 inch minimum, and net-quantity numeral height by PDP area. |
| **Barcode and prepress** | Bars decoded from the vector drawing, check digit and magnification checked. Coverage map for any unapproved spot ink. Safe area and hidden objects. |
| **AI visual checks** | Logos, seals and visual claims (vegan mark, organic seal, GMO claim, recycling mark). Gemini looks twice: the whole carton and 200 dpi panel crops. Answers are limited to a fixed list per rule. |
| **Rulebook compiler** | A company rulebook written in plain language is compiled into executable rules by AI. The server checks that every quoted source sentence appears word for word, and a person approves. |
| **Review loop** | Confirm, mark as false alarm or accept the risk on each finding; every decision goes to an audit log. Ask the AI a follow-up question about any finding. Printable report. |
| **Edit on the canvas** | Click any text on the artwork, type the correction, and the PDF is edited in its original font. Every rule is re-checked in about 4 seconds and you see which issues now pass and whether a new one appeared. |
| **Two launch markets** | Pick United States or India before a check. India uses an FSSAI rulebook (18 rules: veg/non-veg mark, FSSAI licence, importer, country of origin, MRP, batch, dates, allergens, nutrition per 100 g, letter height by panel area), each quoting the regulation word for word. |
| **3D carton** | The flat dieline folds into the real carton in the browser, with every open issue pinned where it prints. Click a pin to open the issue. |
| **Fix Agent** | Applies approved text fixes in place, in the original font, size and leading. It removes exactly the old text objects, pixel-compares the page and rolls back any edit that changes pixels outside its box, then re-runs every check. Whatever it cannot fix safely goes to a designer brief with the reason. |

## Results on the hackathon sample

- **Verdict: Not ready to launch.** 21 must-fix, 7 need review, 13 pass (8 critical). Code checks take about 1 second; AI checks take 40 to 80 seconds the first time and are cached after.
- **Fix Agent:** 3 of 4 proposed edits applied (ingredients, allergen statement, dietary sentence), 0 pixels changed outside the edited boxes. The one that does not fit at the original size is sent to the designer brief.
- **Same carton, India launch:** 19 must-fix, 4 need review, 12 pass. The US pack has no veg mark, FSSAI licence, importer, country of origin, MRP, batch number or per-100 g nutrition.
- **Error-injection bench:** 10 errors written into the real PDF (storage text, marketing copy, allergen, net quantity, servings, %DV footnote, ingredient order, sugars, saturated fat, calories). **10/10 caught, 0 false alarms.** Reproduce with `python -m app.bench`.

![Edit on the canvas](docs/screenshots/canvas-edit.png)

![3D carton with issue pins](docs/screenshots/carton-3d.png)

![India launch: FSSAI rulebook](docs/screenshots/india-fssai.png)

![Fix Agent](docs/screenshots/fix-agent.png)

## Architecture

![Architecture](docs/architecture.png)

```mermaid
flowchart LR
  PDF[Artwork PDF] --> P[Parse · PyMuPDF]
  XLSX[Content sheet .xlsx] --> S[Spec · openpyxl]
  RB[Rulebooks YAML] --> E
  MD[Plain-language rulebook] --> C[AI compiler + quote check] --> RB
  P --> E[Code checks · deterministic]
  S --> E
  P --> A[AI judge · 2 passes]
  E --> V[Verdict + findings with evidence]
  A --> V
  V --> UI[React workspace · review · audit · report]
  UI --> F[Fix Agent: edit → pixel guard → re-check]
  F --> O[Fixed PDF + designer brief]
```

## How AI is used (and where it is not)

| Task | Who does it | Why |
|---|---|---|
| Text, numbers, sizes, maths, barcode, inks | Code | Measurable, so it should be exact and repeatable |
| Logos, seals, visual claims | Gemini, two passes | Needs eyes. Agreement gives "review", disagreement gives "can't verify" |
| Rulebook → executable rules | Gemini | The output is validated: known check types only, quotes verified word for word, approved by a person |
| Follow-up questions on a finding | Gemini | Answers come with the finding, the content sheet and a crop of the artwork as context |
| Text edits in the PDF | Code | The AI never writes to the artwork |

Gemini models are tried in order from `GEMINI_MODELS` with retries; responses are cached in `backend/cache/` by a hash of the prompt and images, so the sample demo runs the same way every time.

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

## Limits we know about

- One page per PDF (a flat carton layout). US and India food labelling rules. The India rulebook covers the main FSSAI declarations; Legal Metrology details (MRP format, consumer care) are only checked for presence.
- The 3D view needs a dieline with four side panels in one row; other shapes stay in the 2D viewer.
- The Fix Agent edits text only. Letter-spacing (tracking) is not reproduced, and edits that need a font the file does not embed, or more room than the layout has, go to the designer instead.
- AI findings are advisory by design. Final release decisions are made by a person.

## Security

The Gemini key lives only in `backend/.env`, which is git-ignored. Do not commit it.
