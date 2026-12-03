export type Status = 'fail' | 'review' | 'unverified' | 'pass' | 'pending'
export type Severity = 'critical' | 'major' | 'minor'
export type Box = [number, number, number, number]

export interface Evidence { bbox: Box; panel: string; text: string; label: string; run?: string }
export interface Edit {
  op: 'replace_block' | 'replace_run'; runs?: string[]; run?: string; text: string; find?: string
  current?: string; bbox?: Box; panel?: string; label?: string
}
export interface SpecUpdate { field: string; cell: string; text: string; reason: string }
export interface Fix {
  suggestion?: string; auto?: boolean; edits?: Edit[]; needs_input?: string; why_not_auto?: string
  spec_update?: SpecUpdate | null
}
export interface ReviewEntry { at: string; verdict: string; note: string; reviewer: string }
export interface Finding {
  id: string; rule_id: string; title: string; category: string; severity: Severity; status: Status
  message: string; why: string; source: { doc?: string; clause?: string; quote?: string; url?: string }
  method: 'code' | 'ai'; evidence: Evidence[]; expected?: string | null; found?: string | null
  fix?: Fix | null; details?: any; confidence?: number | null; review?: ReviewEntry; rulebook?: string
}
export interface Panel { name: string; rect: Box; safe: Box | null }
export interface Summary {
  verdict: 'NOT_READY' | 'NEEDS_REVIEW' | 'READY'
  counts: { fail: number; review: number; unverified: number; pass: number }
  critical_fails: number; score: number; pending?: number
}
export interface FixEditLog {
  finding_id?: string; rule_id?: string; op: string; text?: string; label?: string; status: 'applied' | 'skipped' | 'rolled_back'
  reason?: string; bbox?: Box; notes?: string[]; font?: string; size?: number
  pixels_changed_inside?: number; pixels_changed_outside?: number; objects_removed?: number
}
export interface BriefRow {
  finding_id?: string; rule_id: string; severity: Severity; status: Status; element: string; current: string
  required: string; location: string; reason: string; source: string; needs_input?: string | null
}
export interface FixResult {
  edits: FixEditLog[]; applied: number; pixels_changed: number; diff_png: string; dpi: number
  compare: { resolved: string[]; new: string[]; remaining: string[]; new_details: { rule_id: string; message: string }[] }
  summary_before: Summary; summary_after: Summary; findings_after: Finding[]; brief: BriefRow[]; seconds: number
  spec_updates: (Edit & { spec_update?: SpecUpdate })[]
}
export interface Report {
  id: string; created: string; files: { pdf: string; xlsx: string }; ai_pending: boolean
  artwork: {
    width: number; height: number; panels: Panel[]; pdp: string | null; info_panel: string | null
    inks: { printing: string[]; technical: string[] }; barcode_rect: Box | null
    hidden: { bbox: Box; text: string }[]; text_runs: number
  }
  spec: Record<string, any>; spec_cells: Record<string, string>
  rulebooks: { name: string; file: string; rules: number }[]
  findings: Finding[]; summary: Summary; seconds: number; fix: FixResult | null; market?: 'US' | 'IN'
}
export interface Block { runs: string[]; text: string; bbox: Box; font: string; size: number; panel: string; editable: boolean; why_not?: string | null; edited_text?: string }
export interface BenchRow { name: string; change?: string; targets: string[]; before?: string[]; after?: string[]; message?: string; caught?: boolean; related?: string[]; collateral?: string[]; error?: string }
export interface Bench { mutations: number; injected: number; caught: number; false_alarms: number; rows: BenchRow[] }
export interface RunListItem { id: string; created: string; files: { pdf: string; xlsx: string }; summary: Summary; fixed: boolean; market?: 'US' | 'IN' }
export interface Rule {
  id: string; title: string; category: string; severity: Severity; check: string; params: any; why: string
  source: { doc?: string; clause?: string; quote?: string; url?: string }
  validation?: { ok: boolean; issues: string[] }
}
export interface Rulebook { name: string; file: string; market?: string; rules: Rule[] }

async function j<T>(r: Response): Promise<T> {
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`
    try { msg = (await r.json()).detail || msg } catch { /* keep */ }
    throw new Error(msg)
  }
  return r.json()
}

export const api = {
  health: () => fetch('/api/health').then(j<{ ok: boolean; ai_configured: boolean; models: string[] }>),
  runs: () => fetch('/api/runs').then(j<RunListItem[]>),
  create: (form: FormData) => fetch('/api/runs', { method: 'POST', body: form }).then(j<{ id: string }>),
  status: (id: string) => fetch(`/api/runs/${id}/status`).then(j<{ stage: string; message: string; report_ready?: boolean }>),
  run: (id: string) => fetch(`/api/runs/${id}`).then(j<Report>),
  review: (id: string, rule: string, body: { verdict: string; note?: string; reviewer?: string }) =>
    fetch(`/api/runs/${id}/findings/${rule}/review`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(j<ReviewEntry>),
  ask: (id: string, rule: string, question: string, history: { role: string; text: string }[]) =>
    fetch(`/api/runs/${id}/findings/${rule}/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question, history }) }).then(j<{ answer: string; model: string | null }>),
  fix: (id: string, edits: any[]) =>
    fetch(`/api/runs/${id}/fix`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ edits }) }).then(j<FixResult>),
  blocks: (id: string) => fetch(`/api/runs/${id}/blocks`).then(j<Block[]>),
  edit: (id: string, body: { runs: string[]; text: string; label?: string }) =>
    fetch(`/api/runs/${id}/edit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(j<FixResult>),
  audit: (id: string) => fetch(`/api/runs/${id}/audit`).then(j<any[]>),
  rulebooks: () => fetch('/api/rulebooks').then(j<Rulebook[]>),
  bench: () => fetch('/api/bench').then(j<Bench | null>),
  rulebookSource: () => fetch('/api/rulebooks/source').then(j<{ markdown: string }>),
  compile: (markdown: string) =>
    fetch('/api/rulebooks/compile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ markdown }) })
      .then(j<{ name: string; model: string; rules: Rule[]; valid: number; invalid: number; unmapped: any[] }>),
}

export const img = (id: string, o: { dpi?: number; which?: 'original' | 'fixed'; layers?: 'print' | 'all'; clip?: Box } = {}) => {
  const q = new URLSearchParams({ dpi: String(o.dpi ?? 110), which: o.which ?? 'original', layers: o.layers ?? 'print' })
  if (o.clip) {
    const [x0, y0, x1, y1] = o.clip
    q.set('x0', x0.toFixed(1)); q.set('y0', y0.toFixed(1)); q.set('x1', x1.toFixed(1)); q.set('y1', y1.toFixed(1))
  }
  return `/api/runs/${id}/image?${q}`
}

export const fileUrl = (id: string, name: string) => `/api/runs/${id}/file/${name}`

export const union = (boxes: Box[]): Box | null => {
  if (!boxes.length) return null
  return boxes.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] as Box)
}
export const pad = (b: Box, p: number, W = Infinity, H = Infinity): Box =>
  [Math.max(0, b[0] - p), Math.max(0, b[1] - p), Math.min(W, b[2] + p), Math.min(H, b[3] + p)]
