import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight, CheckCircle2, ChevronRight, Download, FileSpreadsheet, FileText, History, Loader2, Printer, Search, Sparkles, Wand2, X } from 'lucide-react'
import { api, fileUrl, pad, union, type Block, type Box, type Finding, type Report, type Status } from './api'
import Viewer from './Viewer'
import Detail from './Detail'
import FixAgent from './FixAgent'
const Carton3D = lazy(() => import('./Carton3D'))
import { TopBar } from './shell'
import { checkArt } from './homeArt'
import { Button, Kbd, MethodTag, STATUS, SeverityTag, VERDICT, adjusted, ago, cx } from './ui'

const TABS: { key: Status | 'all'; label: string }[] = [
  { key: 'fail', label: 'Must fix' }, { key: 'review', label: 'Review' }, { key: 'unverified', label: "Can't verify" }, { key: 'pass', label: 'Passed' },
]

const CK_STEPS = [
  { title: 'Reading the PDF', sub: 'Text, layers, dieline panels, inks' },
  { title: 'Running code checks', sub: 'Text, geometry, arithmetic, barcode' },
  { title: 'AI visual checks', sub: 'Two separate passes on logos and claims' },
]

function Loading({ stage }: { stage: string }) {
  let info: { name?: string; rules?: string; ai?: boolean } = {}
  try { info = JSON.parse(sessionStorage.getItem('gl-pending') || '{}') } catch { /* ignore */ }
  const cur = stage === 'code' ? 1 : stage === 'ai' ? 2 : 0
  return (
    <div className="gx fixed inset-0 z-40 overflow-y-auto" style={{ background: 'var(--bg)' }}>
      <TopBar route="/run" />
      <div className="tex" style={{ position: 'absolute', left: 10, right: 10, top: 10, height: 420, borderRadius: 24 }} />
      <main style={{ position: 'relative', zIndex: 1, display: 'flex', justifyContent: 'center', padding: '120px 24px 48px' }}>
        <div role="status" aria-live="polite" style={{ width: '100%', maxWidth: 1080, display: 'flex', flexWrap: 'wrap', borderRadius: 22, background: '#FFFFFF', boxShadow: 'var(--shLg)', overflow: 'hidden' }}>
          <div style={{ flex: '1.15 1 480px', minWidth: 0, position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 24px', background: 'linear-gradient(180deg, #F6F6F3, #EFEFEB)' }}>
            <div className="max-sm:hidden" style={{ position: 'relative' }} dangerouslySetInnerHTML={{ __html: checkArt }} />
            {info.name && <span className="glass" style={{ position: 'absolute', left: 20, top: 20, display: 'inline-flex', alignItems: 'center', gap: 8, height: 32, padding: '0 12px', borderRadius: 999, fontSize: 13, fontWeight: 500 }}><FileText className="h-3.5 w-3.5" />{info.name}</span>}
          </div>
          <div style={{ flex: '1 1 360px', minWidth: 0, padding: 32, display: 'flex', flexDirection: 'column', gap: 26 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accentText)' }}>Step 2 of 3</span>
              <h1 style={{ margin: 0, fontSize: 28, lineHeight: 1.15, fontWeight: 600, letterSpacing: '-0.035em' }}>Checking your artwork…</h1>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: 'var(--text2)' }}>Against {info.rules ?? 'your selected rulebook'}. Code checks usually take under a second.</p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ height: 6, borderRadius: 6, background: 'var(--hover)', overflow: 'hidden' }}><div style={{ height: 6, borderRadius: 6, width: `${(cur + 0.5) / 3 * 100}%`, background: 'linear-gradient(90deg, #2F9E68, #26724F)', transition: 'width .6s ease' }} /></div>
              <ol style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {CK_STEPS.map((s, i) => {
                  const d = i < cur, a = i === cur, skip = i === 2 && info.ai === false
                  return <li key={s.title} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, background: a ? 'var(--accentBg)' : 'transparent' }}>
                    <span style={{ width: 26, height: 26, flex: 'none', borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', ...(d ? { background: '#2F9E68', color: '#FFFFFF' } : a ? { background: '#FFFFFF', color: '#1F7A50', boxShadow: 'inset 0 0 0 1.5px #9FD2B4' } : { color: 'var(--text3)', boxShadow: 'inset 0 0 0 1.5px var(--lineStrong)' }) }}>
                      {d ? <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                        : a ? <svg className="spin" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9" /></svg>
                          : <span style={{ fontSize: 12, fontWeight: 600 }}>{i + 1}</span>}
                    </span>
                    <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span style={{ fontSize: 14, fontWeight: 600, color: d || a ? 'var(--text)' : 'var(--text3)' }}>{s.title}</span>
                      <span style={{ fontSize: 13, color: 'var(--text3)' }}>{s.sub}</span>
                    </span>
                    <span style={{ fontSize: 12, color: 'var(--text3)' }}>{d ? 'Done' : skip ? 'Off' : ''}</span>
                  </li>
                })}
              </ol>
            </div>
            <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text3)' }}>
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg> Your files stay on this server.
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}

export default function Workspace({ id }: { id: string }) {
  const [report, setReport] = useState<Report | null>(null)
  const [status, setStatus] = useState({ stage: 'queued', message: '' })
  const [tab, setTab] = useState<Status | 'all'>('fail')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [focusBox, setFocusBox] = useState<{ box: Box | null; n: number }>({ box: null, n: 0 })
  const [reviews, setReviews] = useState<Record<string, { verdict: string; note: string }>>({})
  const [fixOpen, setFixOpen] = useState(false)
  const [which, setWhich] = useState<'original' | 'fixed'>('original')
  const [view, setView] = useState<'2d' | '3d'>('2d')
  const [audit, setAudit] = useState<any[] | null>(null)
  const [err, setErr] = useState('')
  // edit on canvas
  const [editOn, setEditOn] = useState(false)
  const [blocks, setBlocks] = useState<Block[]>([])
  const [active, setActive] = useState<{ block: Block; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState(0)
  const [editErr, setEditErr] = useState('')
  const [toast, setToast] = useState<{ fixed: string[]; added: string[]; before: number; after: number; font?: string; size?: number; outside?: number; seconds: number } | null>(null)

  const load = useCallback(async () => {
    const r = await api.run(id)
    setReport(r)
    setReviews(Object.fromEntries(r.findings.filter(f => f.review).map(f => [f.rule_id, { verdict: f.review!.verdict, note: f.review!.note }])))
    return r
  }, [id])

  useEffect(() => {
    let stop = false, t = 0, fails = 0
    const poll = async () => {
      try {
        const s = await api.status(id)
        if (stop) return
        setStatus(s)
        if (s.stage === 'error') { setErr(s.message); return }
        if (s.report_ready || s.stage === 'done') {
          const r = await load()
          if (!r.ai_pending && s.stage === 'done') return
        }
        t = window.setTimeout(poll, 900)
      } catch (e: any) { if (++fails > 4) setErr(e.message); else t = window.setTimeout(poll, 1500) }
    }
    poll()
    return () => { stop = true; window.clearTimeout(t) }
  }, [id, load])

  const fixedView = which === 'fixed' && !!report?.fix
  const findings = useMemo(() => fixedView ? report!.fix!.findings_after.map(f => ({ ...f, id: f.rule_id })) : report?.findings ?? [], [report, fixedView])
  const counts = useMemo(() => {
    const c: Record<string, number> = { fail: 0, review: 0, unverified: 0, pass: 0, pending: 0 }
    findings.forEach(f => { c[f.status]++ })
    return c
  }, [findings])
  const list = useMemo(() => {
    const ql = q.toLowerCase()
    return findings.filter(f => (tab === 'all' || f.status === tab || (tab === 'unverified' && f.status === 'pending')) &&
      (!ql || `${f.title} ${f.message} ${f.rule_id} ${f.category}`.toLowerCase().includes(ql)))
  }, [findings, tab, q])
  const selF = findings.find(f => f.rule_id === sel) || null

  const select = useCallback((rule: string | null, zoom = true) => {
    setSel(rule)
    const f = findings.find(x => x.rule_id === rule)
    if (f && zoom) setFocusBox(b => ({ box: union(f.evidence.map(e => e.bbox)), n: b.n + 1 }))
    if (f && f.status !== tab && !(tab === 'unverified' && f.status === 'pending')) setTab(f.status === 'pending' ? 'unverified' : f.status)
  }, [findings, tab])

  const startEdit = useCallback(async () => {
    setEditOn(true); setActive(null); setEditErr('')
    if (report?.fix) setWhich('fixed')
    const bs = await api.blocks(id)
    setBlocks(bs)
    return bs
  }, [id, report])
  const toggleEdit = useCallback(() => { if (editOn) { setEditOn(false); setActive(null) } else startEdit() }, [editOn, startEdit])
  const pick = (b: Block) => { setEditErr(''); setActive({ block: b, text: b.edited_text ?? b.text }) }

  // "Edit on canvas" from a finding: open the text block under its evidence, prefilled with the suggested correction
  const editFinding = async (f: Finding) => {
    const bs = await startEdit()
    const e = f.evidence.find(x => x.text) ?? f.evidence[0]
    if (!e) return
    const px = (e.bbox[0] + e.bbox[2]) / 2, py = (e.bbox[1] + e.bbox[3]) / 2
    const b = bs.find(b => b.editable && e.run && b.runs.includes(e.run)) ??
      bs.find(b => b.editable && px >= b.bbox[0] && px <= b.bbox[2] && py >= b.bbox[1] && py <= b.bbox[3])
    if (!b) return
    const sug = f.fix?.edits?.find(x => x.op === 'replace_block' && x.runs?.some(r => b.runs.includes(r)))
    setActive({ block: b, text: b.edited_text ?? sug?.text ?? b.text })
    setFocusBox(x => ({ box: pad(b.bbox, 40), n: x.n + 1 }))
  }

  const applyEdit = async () => {
    if (!active || !report) return
    setBusy(true); setEditErr('')
    const bad = (s: string) => s === 'fail' || s === 'review'
    const prev = Object.fromEntries((report.fix ? report.fix.findings_after : report.findings).map(f => [f.rule_id, f.status]))
    try {
      const out = await api.edit(id, { runs: active.block.runs, text: active.text, label: `Edit on canvas · ${active.block.panel}` })
      const log = out.edits[out.edits.length - 1]
      await load()
      if (log?.status !== 'applied') { setEditErr(`Not applied: ${log?.reason || 'the edit could not be made safely'}. The file was left as it was.`); return }
      const now = out.findings_after
      setToast({
        fixed: now.filter(f => bad(prev[f.rule_id]) && !bad(f.status)).map(f => f.title),
        added: now.filter(f => bad(f.status) && !bad(prev[f.rule_id])).map(f => f.title),
        before: Object.values(prev).filter(s => s === 'fail').length, after: out.summary_after.counts.fail,
        font: log.font, size: log.size, outside: log.pixels_changed_outside, seconds: out.seconds,
      })
      setWhich('fixed'); setActive(null)
      setBlocks(await api.blocks(id))
    } catch (e: any) { setEditErr(e.message) } finally { setBusy(false) }
  }

  useEffect(() => {
    if (!busy) { setStep(0); return }
    const t = window.setInterval(() => setStep(s => Math.min(s + 1, 3)), 900)
    return () => window.clearInterval(t)
  }, [busy])
  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 12000)
    return () => window.clearTimeout(t)
  }, [toast])

  // keyboard: j/k or arrows to move through the list, Esc to close
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea') || fixOpen) return
      if (e.key === 'e' && !e.metaKey && !e.ctrlKey) { toggleEdit(); return }
      if (e.key === 'Escape' && editOn) { if (active) setActive(null); else setEditOn(false); return }
      const i = list.findIndex(f => f.rule_id === sel)
      if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); const n = list[Math.min(list.length - 1, i + 1)]; if (n) select(n.rule_id) }
      if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); const n = list[Math.max(0, i - 1)]; if (n) select(n.rule_id) }
      if (e.key === 'Escape') { setSel(null); setFocusBox(b => ({ box: null, n: b.n + 1 })) }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [list, sel, select, fixOpen, toggleEdit, editOn, active])

  const popover = () => {
    if (!active) return null
    const b = active.block, unchanged = active.text.trim() === (b.edited_text ?? b.text).trim()
    const steps = ['Removing the old text objects', `Setting the new text in ${b.font.replace(/^[A-Z]{6}\+/, '')}`, 'Pixel guard: nothing else on the page may move', 'Re-running every rule']
    return (
      <div className="pop rounded-xl border border-slate-200 bg-surface p-3 text-slate-800 shadow-2xl">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
          <span className="truncate"><span className="font-medium text-slate-700">{b.font.replace(/^[A-Z]{6}\+/, '')}</span> · {b.size.toFixed(1)} pt · {b.panel}</span>
          <button onClick={() => setActive(null)}><X className="h-3.5 w-3.5 text-slate-400" /></button>
        </div>
        <textarea autoFocus value={active.text} disabled={busy} onChange={e => setActive({ block: b, text: e.target.value })}
          onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !unchanged) applyEdit(); if (e.key === 'Escape') setActive(null) }}
          rows={Math.min(8, Math.max(2, Math.ceil(active.text.length / 55)))}
          className="mt-2 w-full resize-y rounded-lg bg-slate-50 p-2 text-[13px] leading-snug outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-brand-500" />
        {busy ? (
          <ol className="mt-2 space-y-1">
            {steps.map((t, i) => <li key={t} className={cx('flex items-center gap-1.5 text-xs', i > step ? 'text-slate-300' : 'text-slate-600')}>
              {i < step ? <CheckCircle2 className="h-3 w-3 text-emerald-500" /> : i === step ? <Loader2 className="h-3 w-3 animate-spin text-link" /> : <span className="h-3 w-3" />}{t}
            </li>)}
          </ol>
        ) : <>
          {editErr && <div className="mt-1.5 rounded-md bg-rose-50 px-2 py-1.5 text-xs text-rose-700">{editErr}</div>}
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="whitespace-nowrap text-xs text-slate-400"><Kbd>Ctrl</Kbd>+<Kbd>Enter</Kbd> to apply</span>
            <div className="flex gap-1.5">
              <Button size="sm" variant="ghost" onClick={() => setActive(null)}>Cancel</Button>
              <Button size="sm" variant="primary" className="whitespace-nowrap" disabled={unchanged} onClick={applyEdit}>Apply and re-check</Button>
            </div>
          </div>
        </>}
      </div>
    )
  }

  if (err) return <div className="grid h-full place-items-center"><div className="rounded-xl bg-rose-50 p-6 text-rose-700">Something went wrong: {err}</div></div>
  if (!report) return <Loading stage={status.stage} />

  const verdict = adjusted(findings, Object.fromEntries(Object.entries(reviews).map(([k, v]) => [k, v.verdict])))
  const V = VERDICT[verdict]
  const autoFixable = findings.filter(f => f.status === 'fail' && f.fix?.auto).length
  const reviewedCount = Object.keys(reviews).length
  const open = findings.filter(f => f.status !== 'pass' && f.status !== 'pending').length

  const critN = findings.filter(f => f.status === 'fail' && f.severity === 'critical' && !['false_alarm', 'accepted_risk'].includes(reviews[f.rule_id]?.verdict)).length
  const total = findings.length || 1
  const DOT: Record<string, string> = { critical: '#E5372B', major: '#F5A524', minor: '#A3A39D' }
  const dot = (f: Finding) => f.status === 'fail' ? DOT[f.severity] : f.status === 'review' ? '#F5A524' : f.status === 'pass' ? '#2F9E68' : '#A3A39D'
  const vIcon = verdict === 'NOT_READY' ? '#FF8A7A' : verdict === 'NEEDS_REVIEW' ? '#F5A524' : '#7EE0A8'

  return (
    <div className="gx relative flex h-full min-h-0 flex-col overflow-hidden">
      <div className="tex" style={{ position: 'absolute', left: 10, right: 10, top: 10, height: 420, borderRadius: 24 }} />
      <TopBar route="/run" />

      {/* ---------------------------------------------------- header: verdict on the texture */}
      <header className="relative z-[1] shrink-0" style={{ padding: '98px 34px 22px', color: '#FFFFFF' }}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <span style={{ position: 'relative', width: 52, height: 52, flex: 'none', borderRadius: 14, background: 'rgba(255,255,255,.14)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.22)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <V.Icon className="h-6 w-6" />
              <span style={{ position: 'absolute', right: -4, top: -4, width: 12, height: 12, borderRadius: '50%', background: vIcon, boxShadow: '0 0 0 3px rgba(255,255,255,.25)' }} />
            </span>
            <div className="min-w-0">
              <h1 style={{ margin: 0, fontSize: 30, lineHeight: 1.1, fontWeight: 600, letterSpacing: '-0.035em' }}>{V.title}</h1>
              <p style={{ margin: '6px 0 0', fontSize: 15, color: 'rgba(255,255,255,.78)' }}>
                {verdict === 'NOT_READY' ? `${counts.fail} errors must be fixed before print. ${critN} are critical${autoFixable ? `, and ${autoFixable} can be fixed automatically` : ''}.` :
                  verdict === 'NEEDS_REVIEW' ? `${counts.review + counts.unverified} items need a person to confirm.` : 'Every rule passed or was signed off.'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button className="btn gbtn" onClick={async () => setAudit(await api.audit(id))}><History className="h-4 w-4" />Audit log</button>
            <a className="btn gbtn" href={`#/report/${id}`}><Printer className="h-4 w-4" />Report</a>
            <button className="btn wbtn" onClick={() => setFixOpen(true)} disabled={report.ai_pending && !autoFixable}>
              <Wand2 className="h-4 w-4" />Fix Agent{autoFixable > 0 && <span style={{ fontSize: 12, fontWeight: 500, padding: '2px 8px', borderRadius: 8, background: 'var(--accentBg)', color: 'var(--accentText)', boxShadow: 'inset 0 0 0 1px var(--accentLine)' }}>{autoFixable} ready</span>}
            </button>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2" style={{ fontSize: 13 }}>
            <span className="gpill"><FileText className="h-3.5 w-3.5" />{report.files.pdf}</span>
            <span className="gpill max-lg:hidden!"><FileSpreadsheet className="h-3.5 w-3.5" />{report.files.xlsx}</span>
            <span className="gpill" title="Rulebooks for this launch market">{report.market === 'IN' ? 'India FSSAI' : 'US FDA'}</span>
            <span style={{ color: 'rgba(255,255,255,.7)' }}>Checked {ago(report.created)}</span>
            {report.fix && <button className="gpill" onClick={() => setWhich(fixedView ? 'original' : 'fixed')}>
              {report.fix.summary_before.counts.fail} <ArrowRight className="h-3 w-3" /> {report.fix.summary_after.counts.fail} must fix after {report.fix.applied} edit{report.fix.applied === 1 ? '' : 's'} · show {fixedView ? 'original' : 'fixed'}
            </button>}
            {report.ai_pending && <span className="gpill"><Sparkles className="h-3.5 w-3.5" />AI checks still running…</span>}
          </div>
          <div className="flex items-center gap-3" style={{ fontSize: 13, color: 'rgba(255,255,255,.75)' }}>
            <span><b style={{ color: '#FFFFFF', fontWeight: 600 }}>{counts.pass} of {findings.length}</b> rules passed</span>
            <span className="flex gap-[3px]" style={{ width: 180 }} aria-hidden="true">
              {([['fail', '#FF8A7A'], ['review', '#F5C451'], ['unverified', 'rgba(255,255,255,.45)'], ['pass', '#7EE0A8']] as const).map(([k, c]) =>
                counts[k] > 0 && <span key={k} style={{ height: 6, borderRadius: 6, background: c, width: `${(counts[k] / total) * 100}%` }} />)}
            </span>
          </div>
        </div>
      </header>

      {/* ---------------------------------------------------- body: list · viewer · detail */}
      <div className="relative z-[1] flex min-h-0 flex-1 gap-3" style={{ padding: '0 24px 24px' }}>
        <aside className="card flex w-[360px] shrink-0 flex-col overflow-hidden">
          <div className="flex shrink-0 gap-3 px-4" style={{ boxShadow: 'inset 0 -1px 0 var(--line2)' }} role="tablist">
            {TABS.map(t => {
              const n = t.key === 'unverified' ? counts.unverified + counts.pending : counts[t.key]
              const on = tab === t.key
              return (
                <button key={t.key} role="tab" aria-selected={on} onClick={() => setTab(t.key)} className="whitespace-nowrap"
                  style={{ padding: '14px 0 12px', fontSize: 13.5, fontWeight: on ? 600 : 500, color: on ? 'var(--text)' : 'var(--text3)', boxShadow: on ? 'inset 0 -2px 0 var(--accentText)' : 'none' }}>
                  {t.label} <span style={{ marginLeft: 3, color: on && t.key === 'fail' ? 'var(--critText)' : 'var(--text3)', fontVariantNumeric: 'tabular-nums' }}>{n}</span>
                </button>
              )
            })}
          </div>
          <div className="shrink-0 p-3">
            <div className="flex items-center gap-2 px-3" style={{ height: 38, borderRadius: 10, boxShadow: 'inset 0 0 0 1px var(--line)' }}>
              <Search className="h-4 w-4" style={{ color: 'var(--text3)' }} />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search findings" className="h-8 flex-1 bg-transparent text-sm outline-none" />
              {q ? <button onClick={() => setQ('')} aria-label="Clear search"><X className="h-3.5 w-3.5" style={{ color: 'var(--text3)' }} /></button> : <span className="kbd">/</span>}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto scroll-thin px-2 pb-2">
            {list.length === 0 && <div className="p-6 text-center text-sm" style={{ color: 'var(--text3)' }}>Nothing here.</div>}
            {list.map(f => {
              const rv = reviews[f.rule_id], on = sel === f.rule_id
              return (
                <button key={f.rule_id} onClick={() => select(f.rule_id)}
                  className={cx('mb-0.5 flex w-full items-start gap-3 text-left transition', !on && 'hover:bg-[var(--hover)]', rv && ['false_alarm', 'accepted_risk'].includes(rv.verdict) && 'opacity-55')}
                  style={{ padding: '10px 12px', borderRadius: 12, background: on ? 'var(--accentBg)' : undefined, boxShadow: on ? 'inset 0 0 0 1px var(--accentLine)' : undefined }}>
                  {f.status === 'pending' ? <Loader2 className="mt-1 h-3 w-3 shrink-0 animate-spin" style={{ color: 'var(--text3)' }} />
                    : <span style={{ width: 8, height: 8, marginTop: 6, flex: 'none', borderRadius: '50%', background: dot(f) }} />}
                  <span className="min-w-0 flex-1">
                    <span className={cx('block truncate', rv?.verdict === 'false_alarm' && 'line-through')} style={{ fontSize: 14, fontWeight: 500, color: 'var(--text)' }}>{f.title}</span>
                    {f.status === 'pending'
                      ? <span className="mt-1 flex items-center gap-1.5 text-xs text-violet-600"><Sparkles className="h-3 w-3 animate-pulse" />AI is looking…</span>
                      : <span className="block truncate" style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 2 }}>
                        <span className="capitalize">{f.severity}</span>{f.evidence[0]?.panel && ` · ${f.evidence[0].panel}`} · {f.method === 'ai' ? 'AI check' : 'Code check'}{rv && ` · ${rv.verdict.replace('_', ' ')}`}
                      </span>}
                  </span>
                  {f.fix?.auto && f.status === 'fail' && <span title="Auto-fix available" style={{ width: 26, height: 26, flex: 'none', borderRadius: 8, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accentText)', background: on ? '#FFFFFF' : 'var(--surface2)' }}><Wand2 className="h-3.5 w-3.5" /></span>}
                </button>
              )
            })}
          </div>
          <div className="flex shrink-0 items-center justify-between px-4 py-2.5 text-xs" style={{ color: 'var(--text3)', boxShadow: 'inset 0 1px 0 var(--line2)' }}>
            <span className="flex items-center gap-1.5"><Kbd>↑</Kbd><Kbd>↓</Kbd> Move <Kbd>Esc</Kbd> Close <Kbd>0</Kbd> Fit</span>
            <span>{reviewedCount} of {open} reviewed</span>
          </div>
        </aside>

        <section className="card relative flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="absolute left-3 top-3 z-20 flex items-center gap-2">
            <div className="glass" role="group" aria-label="View" style={{ display: 'inline-flex', padding: 3, gap: 2, borderRadius: 11 }}>
              {(['2d', '3d'] as const).map(w => <button key={w} className="seg" aria-pressed={view === w} style={view === w ? { padding: '0 12px', background: '#FFFFFF', color: 'var(--text)', boxShadow: 'var(--shSm)' } : { padding: '0 12px' }} onClick={() => { setView(w); if (w === '3d') { setEditOn(false); setActive(null) } }}>{w.toUpperCase()}</button>)}
            </div>
            {report.fix && <div className="glass" role="group" aria-label="File" style={{ display: 'inline-flex', padding: 3, gap: 2, borderRadius: 11 }}>
              {(['original', 'fixed'] as const).map(w => <button key={w} className="seg capitalize" aria-pressed={which === w} style={which === w ? { padding: '0 12px', background: '#FFFFFF', color: 'var(--text)', boxShadow: 'var(--shSm)' } : { padding: '0 12px' }} onClick={() => setWhich(w)}>{w}</button>)}
            </div>}
          </div>
          <div className="relative min-h-0 flex-1">
            {view === '3d' ? (
              <Suspense fallback={<div className="grid h-full place-items-center"><Loader2 className="h-6 w-6 animate-spin text-link" /></div>}>
                <Carton3D report={report} findings={findings} selected={sel} onSelect={r => select(r, false)} which={fixedView ? 'fixed' : 'original'} />
              </Suspense>
            ) : <Viewer report={report} findings={which === 'fixed' && report.fix ? report.fix.findings_after.map(f => ({ ...f, id: f.rule_id })) : findings}
              selected={sel} onSelect={r => select(r, false)} focusBox={focusBox} which={which}
              edit={{ on: editOn, toggle: toggleEdit, blocks, active: active?.block ?? null, onPick: pick, popover: active && popover() }}
              extraTop={which === 'fixed' ? <span className="rounded-full bg-sel px-3 py-1 text-xs font-medium text-on-sel shadow" style={{ marginTop: 44, display: 'inline-block' }}>Showing the fixed file · re-checked</span> : undefined} />}
          </div>
        </section>

        <aside className={cx('card shrink-0 overflow-hidden transition-all duration-300', selF ? 'w-[400px]' : 'w-0 !shadow-none')} style={selF ? undefined : { marginLeft: -12 }}>
          {selF && <Detail report={report} f={selF} which={which} review={reviews[selF.rule_id]}
            onClose={() => select(null)}
            onFocus={b => setFocusBox(x => ({ box: b, n: x.n + 1 }))}
            onReviewed={(rule, verdict, note) => setReviews(r => ({ ...r, [rule]: { verdict, note } }))}
            onAddFix={() => setFixOpen(true)} onEditCanvas={editFinding} />}
        </aside>
      </div>

      {toast && (
        <div className="pop fixed bottom-5 left-1/2 z-40 w-[460px] -translate-x-1/2 rounded-2xl bg-ink p-4 text-white shadow-2xl ring-1 ring-ink/15">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-medium"><CheckCircle2 className="h-4 w-4 text-emerald-400" />Edit applied. Every rule re-checked in {toast.seconds}s</div>
            <button onClick={() => setToast(null)}><X className="h-4 w-4 text-slate-400" /></button>
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Must fix {toast.before} <ArrowRight className="inline h-3 w-3" /> {toast.after}
            {toast.font && ` · set in ${toast.font.replace(/^[A-Z]{6}\+/, '')}${toast.size ? ` ${toast.size.toFixed(1)} pt` : ''}`}
            {toast.outside != null && ` · ${toast.outside} pixels changed outside the box`}
          </div>
          {toast.fixed.map(t => <div key={t} className="mt-1.5 flex items-center gap-1.5 text-[13px] text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" />Now passes: {t}</div>)}
          {toast.added.map(t => <div key={t} className="mt-1.5 text-[13px] text-rose-300">New issue: {t}</div>)}
          {!toast.fixed.length && !toast.added.length && <div className="mt-1.5 text-[13px] text-slate-300">No rule changed status.</div>}
        </div>
      )}

      {fixOpen && <FixAgent report={report} onClose={() => setFixOpen(false)} onDone={async () => { await load(); setWhich('fixed') }} />}

      {audit && (
        <div className="fixed inset-0 z-40 flex justify-end bg-ink/20 backdrop-blur-[2px]" onClick={() => setAudit(null)}>
          <div className="pop h-full w-[440px] overflow-y-auto bg-surface p-5 shadow-2xl scroll-thin" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between"><h3 className="font-semibold">Audit log</h3><button onClick={() => setAudit(null)}><X className="h-4 w-4 text-slate-400" /></button></div>
            <p className="mt-1 text-xs text-slate-500">Append-only record of the run, reviewer decisions, questions and fixes.</p>
            <a href={fileUrl(id, 'audit.jsonl')} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-link hover:underline"><Download className="h-3 w-3" />Download (JSON lines)</a>
            <ol className="mt-4 space-y-3 border-l border-slate-200 pl-4">
              {audit.slice().reverse().map((e, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-brand-500 ring-4 ring-surface" />
                  <div className="text-xs text-slate-400">{new Date(e.at).toLocaleString()}</div>
                  <div className="text-sm font-medium text-slate-800">{e.event.replace(/_/g, ' ')}{e.rule_id && <span className="font-mono text-xs text-slate-500"> · {e.rule_id}</span>}</div>
                  <div className="text-xs text-slate-500">
                    {e.verdict && (typeof e.verdict === 'string' ? e.verdict.replace(/_/g, ' ') : '')}{e.note && ` · “${e.note}”`}{e.question && `“${e.question}”`}
                    {e.applied != null && `${e.applied} applied, resolved ${e.resolved?.length ?? 0}`}{e.files && e.files.pdf}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </div>
  )
}
