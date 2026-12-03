import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, ArrowRight, Check, ChevronDown, ClipboardList, Copy, Download, Eye, Loader2, Pencil, ShieldCheck, Undo2, Wand2, X } from 'lucide-react'
import { api, fileUrl, img, pad, type Edit, type Finding, type FixResult, type Report } from './api'
import { Button, STATUS, SeverityTag, cx } from './ui'

type Item = { key: string; f: Finding; edit: Edit; on: boolean; text: string }

const STEPS = ['Locating the original text objects in the PDF', 'Writing the approved text in the original font', 'Proving nothing else changed (pixel comparison)', 'Re-running every check on the fixed file']


// word-level diff for display only (LCS on whitespace-separated tokens)
function wdiff(a: string, b: string) {
  const x = a.split(/(\s+)/), y = b.split(/(\s+)/), n = x.length, m = y.length
  const L = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out: { t: 'same' | 'del' | 'add'; s: string }[] = []
  const push = (t: 'same' | 'del' | 'add', s: string) => { const l = out[out.length - 1]; if (l && l.t === t) l.s += s; else out.push({ t, s }) }
  let i = 0, j = 0
  while (i < n && j < m) { if (x[i] === y[j]) { push('same', x[i]); i++; j++ } else if (L[i + 1][j] >= L[i][j + 1]) push('del', x[i++]); else push('add', y[j++]) }
  while (i < n) push('del', x[i++]); while (j < m) push('add', y[j++])
  return out
}
const SEVDOT: Record<string, string> = { critical: '#E5372B', major: '#F5A524', minor: '#A3A39D' }
const STEPDONE = <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>

function BeforeAfter({ report, box }: { report: Report; box: [number, number, number, number] }) {
  const clip = pad(box, 8, report.artwork.width, report.artwork.height)
  const cw = clip[2] - clip[0], ch = clip[3] - clip[1]
  const dpi = Math.min(300, Math.round((420 * 72) / cw))
  const [pos, setPos] = useState(50)
  return (
    <div className="relative select-none overflow-hidden rounded-lg bg-surface ring-1 ring-slate-200" style={{ aspectRatio: `${cw}/${ch}` }}
      onPointerMove={e => { if (e.buttons !== 1) return; const r = e.currentTarget.getBoundingClientRect(); setPos(Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100))) }}
      onPointerDown={e => { const r = e.currentTarget.getBoundingClientRect(); setPos(((e.clientX - r.left) / r.width) * 100) }}>
      <img src={img(report.id, { dpi, clip, which: 'fixed' })} className="absolute inset-0 h-full w-full" alt="after" draggable={false} />
      <div className="absolute inset-0 overflow-hidden" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
        <img src={img(report.id, { dpi, clip, which: 'original' })} className="absolute inset-0 h-full w-full" alt="before" draggable={false} />
      </div>
      <div className="absolute inset-y-0 w-0.5 bg-sel" style={{ left: `${pos}%` }}>
        <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize rounded-full bg-sel px-1.5 py-0.5 text-xs font-semibold text-on-sel shadow">⇆</span>
      </div>
      <span className="absolute left-1.5 top-1.5 rounded bg-ink/70 px-1.5 py-0.5 text-xs font-medium text-white">Before</span>
      <span className="absolute right-1.5 top-1.5 rounded bg-sel px-1.5 py-0.5 text-xs font-medium text-on-sel">After</span>
    </div>
  )
}

export default function FixAgent({ report, onClose, onDone }: { report: Report; onClose: () => void; onDone: () => void }) {
  const initial = useMemo<Item[]>(() => report.findings.filter(f => f.status === 'fail' && f.fix?.auto && f.fix.edits?.length)
    .flatMap(f => f.fix!.edits!.map((e, i) => ({ key: `${f.rule_id}-${i}`, f, edit: e, on: true, text: e.text }))), [report])
  const [items, setItems] = useState(initial)
  const [phase, setPhase] = useState<'plan' | 'run' | 'done'>(report.fix ? 'done' : 'plan')
  const [step, setStep] = useState(0)
  const [res, setRes] = useState<FixResult | null>(report.fix)
  const [err, setErr] = useState('')
  const [heat, setHeat] = useState(false)
  const [pane, setPane] = useState<'fix' | 'designer'>('fix')
  const [safe, setSafe] = useState(false)
  const [open, setOpen] = useState<Set<string>>(() => new Set(initial.slice(0, 1).map(i => i.key)))
  const [editing, setEditing] = useState<string | null>(null)
  const designer = report.findings.filter(f => (f.status === 'fail' || f.status === 'review') && !(f.fix?.auto))

  useEffect(() => {
    if (phase !== 'run') return
    const t = window.setInterval(() => setStep(s => Math.min(STEPS.length - 1, s + 1)), 2200)
    return () => window.clearInterval(t)
  }, [phase])

  const apply = async () => {
    setErr(''); setPhase('run'); setStep(0)
    const edits = items.filter(i => i.on).map(i => ({ ...i.edit, text: i.text, finding_id: i.f.id, rule_id: i.f.rule_id, spec_update: i.f.fix?.spec_update ?? undefined }))
    try { const r = await api.fix(report.id, edits); setStep(STEPS.length); setRes(r); setPhase('done'); onDone() }
    catch (e: any) { setErr(e.message); setPhase('plan') }
  }

  const csv = () => {
    if (!res) return ''
    const rows = [['Element', 'Current', 'Required change', 'Location', 'Reason', 'Source', 'Severity']]
      .concat(res.brief.map(b => [b.element, b.current, b.required, b.location, b.reason, b.source, b.severity]))
    return rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
  }

  const on = items.filter(i => i.on).length
  const cur = { plan: 0, run: 1, done: 2 }[phase]
  const footer = (left: React.ReactNode, right: React.ReactNode) => (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-7 py-4" style={{ background: 'var(--surface2)', boxShadow: 'inset 0 1px 0 var(--line2)' }}>
      <span style={{ fontSize: 13, color: 'var(--text3)' }}>{left}</span><div className="flex flex-wrap items-center gap-2">{right}</div>
    </div>)

  return (
    <div className="fixed inset-0 z-40 flex items-stretch justify-center bg-ink/40 p-6 backdrop-blur-sm">
      <div className="gx pop flex w-full max-w-[1000px] flex-col overflow-hidden" style={{ borderRadius: 22, background: '#FFFFFF', boxShadow: 'var(--shLg)' }}>
        <div className="tex flex shrink-0 flex-wrap items-center justify-between gap-4" style={{ padding: '22px 18px 22px 28px', color: '#FFFFFF' }}>
          <div className="flex items-center gap-3.5">
            <span style={{ width: 44, height: 44, borderRadius: 12, background: 'linear-gradient(180deg,#FFFFFF,#E4EFE8)', boxShadow: 'inset 0 1px 0 #FFFFFF, 0 6px 16px -6px rgba(0,0,0,.5)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#17603F' }}><Wand2 className="h-5 w-5" /></span>
            <div>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: '-0.03em' }}>Fix Agent</h2>
              <p style={{ margin: '2px 0 0', fontSize: 13.5, color: 'rgba(255,255,255,.78)' }}>Fixes approved text in place, then proves nothing else changed.</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <ol className="hidden md:flex" style={{ listStyle: 'none', margin: 0, padding: 3, gap: 2, borderRadius: 12, background: 'rgba(255,255,255,.1)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.2)' }}>
              {['Review plan', 'Apply & verify', 'Result'].map((t, i) => (
                <li key={t} aria-current={i === cur ? 'step' : undefined} className="flex items-center gap-2 whitespace-nowrap" style={{ height: 32, padding: '0 12px 0 8px', borderRadius: 9, fontSize: 13.5, fontWeight: 500, ...(i === cur ? { background: '#FFFFFF', color: 'var(--text)' } : { color: 'rgba(255,255,255,.85)' }) }}>
                  <span style={{ width: 18, height: 18, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 600, ...(i < cur ? { background: '#2F9E68', color: '#FFFFFF' } : i === cur ? { background: '#0B352B', color: '#FFFFFF' } : { boxShadow: 'inset 0 0 0 1.5px rgba(255,255,255,.6)' }) }}>{i < cur ? STEPDONE : i + 1}</span>{t}
                </li>))}
            </ol>
            <button className="btn gbtn" onClick={onClose} aria-label="Close" style={{ width: 38, padding: 0 }}><X className="h-4 w-4" /></button>
          </div>
        </div>

        {phase === 'plan' && <>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-7" style={{ boxShadow: 'inset 0 -1px 0 var(--line2)' }}>
            <div className="flex gap-6" role="tablist">
              {([['fix', 'Text fixes', items.length], ['designer', 'For the designer', designer.length]] as const).map(([k, t, n]) => (
                <button key={k} role="tab" aria-selected={pane === k} className="tabx" onClick={() => setPane(k)} style={pane === k ? { color: 'var(--text)', borderBottomColor: 'var(--text)' } : undefined}>
                  {t}<span style={{ fontSize: 12, padding: '1px 8px', borderRadius: 999, boxShadow: 'inset 0 0 0 1px var(--line)', color: 'var(--text2)' }}>{n}</span>
                </button>))}
            </div>
            <span className="flex items-center gap-2" style={{ fontSize: 13.5, color: 'var(--text2)' }}>
              <ShieldCheck className="h-4 w-4" style={{ color: '#2F9E68' }} />Original font kept. Nothing else may move.
              <button className="lnk" onClick={() => setSafe(!safe)} aria-expanded={safe}>Details</button>
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto scroll-thin" style={{ padding: '12px 16px' }}>
            {safe && <ul className="pop mb-3 grid gap-2 sm:grid-cols-2" style={{ listStyle: 'none', margin: '0 0 12px', padding: 14, borderRadius: 14, background: 'var(--accentBg)', fontSize: 13, color: 'var(--text2)' }}>
              {['Only the original text objects are removed: no re-saving of other artwork', 'Original embedded font, size and colour; no silent shrinking', 'If any pixel outside the edit changes, that edit is rolled back', 'The fixed file goes through every check again'].map(t =>
                <li key={t} className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: '#2F9E68' }} />{t}</li>)}
            </ul>}
            {pane === 'fix' ? <>
              {items.map((it, k) => {
                const d = wdiff(it.edit.current ?? '', it.text), ch = d.filter(x => x.t !== 'same')
                const del = d.find(x => x.t === 'del')?.s.trim(), add = d.find(x => x.t === 'add')?.s.trim()
                const nCh = d.filter(x => x.t === 'add' || (x.t === 'del' && !d[d.indexOf(x) + 1]?.t.startsWith('add'))).length
                const ex = open.has(it.key)
                return (
                  <div key={it.key} style={{ borderRadius: 16, marginBottom: 4, background: ex ? 'var(--surface2)' : undefined, boxShadow: ex ? 'inset 0 0 0 1px var(--line2)' : undefined, opacity: it.on ? 1 : 0.6 }}>
                    <div className="flex items-start gap-3.5" style={{ padding: '14px 14px 12px' }}>
                      <button className="chk" role="checkbox" aria-checked={it.on} aria-label={`Include ${it.edit.label || it.f.title}`} onClick={() => setItems(xs => xs.map((x, j) => j === k ? { ...x, on: !x.on } : x))}
                        style={{ marginTop: 8, ...(it.on ? { background: '#185338', color: '#FFFFFF' } : { boxShadow: 'inset 0 0 0 1.5px var(--lineStrong)', background: '#FFFFFF' }) }}>{it.on && <Check className="h-3 w-3" strokeWidth={3} />}</button>
                      <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(o => { const n = new Set(o); n.has(it.key) ? n.delete(it.key) : n.add(it.key); return n })} aria-expanded={ex}>
                        <span className="flex flex-wrap items-center gap-2">
                          <span style={{ width: 7, height: 7, borderRadius: '50%', background: SEVDOT[it.f.severity] }} />
                          <span style={{ fontSize: 15, fontWeight: 600 }}>{it.edit.label || it.f.title}</span>
                          {it.f.fix?.spec_update && <span style={{ fontSize: 12, padding: '2px 8px', borderRadius: 999, background: 'var(--warnBg)', color: 'var(--majorText)', boxShadow: 'inset 0 0 0 1px var(--warnLine)' }}>Also update the content sheet</span>}
                        </span>
                        <span className="mt-1 block truncate" style={{ fontSize: 13.5, color: 'var(--text2)' }}>
                          {!ch.length ? 'No change' : del && add ? <>“{del.slice(0, 40)}” → “{add.slice(0, 40)}”{nCh > 1 && ` and ${nCh - 1} more change${nCh > 2 ? 's' : ''}`}</> : add ? <>Adds “{add.slice(0, 60)}”</> : <>Removes “{del!.slice(0, 60)}”</>}
                        </span>
                      </button>
                      <span className="shrink-0 text-right" style={{ fontSize: 12.5, color: 'var(--text3)', lineHeight: 1.45 }}>{it.f.rule_id}{it.edit.panel && <><br />{it.edit.panel}</>}</span>
                      <ChevronDown className="mt-2 h-4 w-4 shrink-0 transition" style={{ color: 'var(--text3)', transform: ex ? 'rotate(180deg)' : undefined }} />
                    </div>
                    {ex && <div style={{ margin: '0 14px 14px 46px', borderRadius: 12, background: '#FFFFFF', boxShadow: 'inset 0 0 0 1px var(--line)' }}>
                      <div className="flex items-center justify-between" style={{ padding: '8px 14px', boxShadow: 'inset 0 -1px 0 var(--line2)', fontSize: 12.5, color: 'var(--text3)' }}>
                        <span>{nCh} change{nCh === 1 ? '' : 's'} · <span className="capitalize">{it.f.severity}</span></span>
                        <button className="btn btn-ghost" disabled={!it.on} onClick={() => setEditing(e => e === it.key ? null : it.key)}><Pencil className="h-3.5 w-3.5" />{editing === it.key ? 'Done' : 'Edit text'}</button>
                      </div>
                      {editing === it.key
                        ? <textarea value={it.text} autoFocus onChange={e => setItems(xs => xs.map((x, j) => j === k ? { ...x, text: e.target.value } : x))} rows={Math.min(8, Math.ceil(it.text.length / 80) + 1)}
                          className="block w-full resize-y bg-transparent outline-none" style={{ padding: 14, fontSize: 14, lineHeight: 1.7 }} />
                        : <p style={{ margin: 0, padding: 14, fontSize: 14, lineHeight: 1.8, color: 'var(--text2)' }}>
                          {d.map((x, i) => x.t === 'same' ? <span key={i}>{x.s}</span> : x.t === 'del'
                            ? <del key={i} style={{ background: 'var(--delBg)', color: 'var(--delText)' }}>{x.s}</del>
                            : <ins key={i} style={{ background: 'var(--addBg)', color: 'var(--addText)', textDecoration: 'none' }}>{x.s}</ins>)}
                        </p>}
                      {it.f.fix?.spec_update && <p style={{ margin: 0, padding: '10px 14px', fontSize: 12.5, color: 'var(--majorText)', background: 'var(--warnBg)', borderRadius: '0 0 12px 12px' }}><b>Content sheet conflict:</b> {it.f.fix.spec_update.reason} After this fix, cell {it.f.fix.spec_update.cell?.split('!').pop()} must be updated too, or the spec-match rule will flag the new text.</p>}
                    </div>}
                  </div>)
              })}
              {!items.length && <p className="p-6 text-center text-sm" style={{ color: 'var(--text3)' }}>No text fixes are available for this artwork.</p>}
            </> : <>
              <p style={{ margin: '4px 14px 10px', fontSize: 13.5, color: 'var(--text2)' }}>Layout, graphics, nutrition values and claims need a person. They go into a revision brief after you apply.</p>
              {designer.map(f => <div key={f.rule_id} className="flex items-center gap-3" style={{ padding: '10px 14px', fontSize: 14 }}>
                <span style={{ width: 7, height: 7, flex: 'none', borderRadius: '50%', background: f.status === 'review' ? '#F5A524' : SEVDOT[f.severity] }} />
                <span className="min-w-0 flex-1 truncate">{f.title}</span><span style={{ fontSize: 12.5, color: 'var(--text3)' }}>{f.rule_id}</span>
              </div>)}
            </>}
          </div>
          {err && <div className="mx-4 mb-3 flex items-start gap-3.5" role="alert" style={{ padding: '14px 16px', borderRadius: 14, background: '#FFFFFF', boxShadow: 'inset 0 0 0 1px var(--critLine), 0 0 0 4px var(--critBg)' }}>
            <span style={{ width: 32, height: 32, flex: 'none', borderRadius: 9, background: 'var(--critBg)', color: 'var(--crit)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><AlertCircle className="h-4 w-4" /></span>
            <span className="min-w-0 flex-1"><b style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>The fixes couldn’t be applied</b><span style={{ fontSize: 13.5, color: 'var(--text2)' }}>{err} Your artwork hasn’t been changed, so it’s safe to try again.</span></span>
          </div>}
          {footer(`${on} of ${items.length} fixes selected. Nothing changes until you apply.`, <>
            <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary btn-lg" disabled={!on} onClick={apply}><Wand2 className="h-4 w-4" />{err ? 'Try again' : `Apply ${on} fix${on === 1 ? '' : 'es'}`}</button>
          </>)}
        </>}

        {phase === 'run' && <>
          <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto p-10">
            <div className="w-full max-w-[520px] text-center">
              <span className="mx-auto" style={{ width: 72, height: 72, borderRadius: 18, background: 'linear-gradient(180deg,#26724F,#185338)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.2), 0 14px 30px -12px rgba(18,65,44,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF' }}><Wand2 className="h-7 w-7" /></span>
              <h3 style={{ margin: '22px 0 4px', fontSize: 24, fontWeight: 600, letterSpacing: '-0.03em' }}>Applying {on} fix{on === 1 ? '' : 'es'}</h3>
              <p style={{ margin: 0, fontSize: 14, color: 'var(--text3)' }}>{report.files.pdf} · this takes a few seconds</p>
              <ol className="text-left" style={{ listStyle: 'none', margin: '24px 0 0', padding: 6, borderRadius: 16, background: '#FFFFFF', boxShadow: 'var(--sh)' }}>
                {STEPS.map((t, i) => (
                  <li key={t} className="flex items-center gap-3.5" style={{ padding: '14px 14px', borderRadius: 12, fontSize: 14.5, fontWeight: 500, background: i === step ? 'var(--accentBg)' : undefined, color: i > step ? 'var(--text3)' : 'var(--text)' }}>
                    <span style={{ width: 24, height: 24, flex: 'none', borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', ...(i < step ? { background: '#2F9E68', color: '#FFFFFF' } : i === step ? { background: '#FFFFFF', color: '#1F7A50', boxShadow: 'inset 0 0 0 1.5px #9FD2B4' } : { boxShadow: 'inset 0 0 0 1.5px var(--lineStrong)' }) }}>
                      {i < step ? STEPDONE : i === step ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    </span>{t}
                  </li>))}
              </ol>
            </div>
          </div>
          {footer('Keep this window open. Nothing is saved until every check passes.', <button className="btn btn-lg" disabled style={{ background: 'var(--hover)', boxShadow: 'none', color: 'var(--text2)' }}><Loader2 className="h-4 w-4 animate-spin" />Applying…</button>)}
        </>}

        {phase === 'done' && res && (() => {
          const applied = res.edits.filter(e => e.status === 'applied')
          const outside = applied.reduce((a, e) => a + (e.pixels_changed_outside ?? 0), 0)
          return <>
            <div className="min-h-0 flex-1 overflow-y-auto scroll-thin" style={{ padding: '28px 28px 24px' }}>
              <div className="flex items-center gap-4">
                <span style={{ width: 58, height: 58, flex: 'none', borderRadius: 14, background: 'linear-gradient(180deg,#34A673,#1F7A50)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.25), 0 12px 24px -10px rgba(18,65,44,.6)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF' }}><Check className="h-6 w-6" strokeWidth={2.6} /></span>
                <div>
                  <h3 style={{ margin: 0, fontSize: 26, fontWeight: 600, letterSpacing: '-0.035em' }}>{res.applied} fix{res.applied === 1 ? '' : 'es'} applied and verified</h3>
                  <p style={{ margin: '4px 0 0', fontSize: 15, color: 'var(--text2)' }}>{outside === 0 ? 'Nothing outside the edited text changed, and every check ran again on the fixed file.' : `${outside} pixels changed outside the edits. Every check ran again on the fixed file.`}</p>
                </div>
              </div>
              <div className="mt-6 grid gap-2.5 sm:grid-cols-3">
                {([
                  [`${res.applied}${res.edits.length - res.applied ? ` of ${res.edits.length}` : ''}`, 'text fixes, in the original font', false],
                  [outside === 0 ? 'Passed' : `${outside} px`, 'pixel check outside the edits', outside === 0],
                  [<>{res.summary_before.counts.fail} <ArrowRight className="inline h-5 w-5" /> {res.summary_after.counts.fail}</>, 'errors left for your designer', false],
                ] as const).map(([v, t, good], i) => (
                  <div key={i} style={{ padding: '16px 18px', borderRadius: 14, background: good ? 'var(--accentBg)' : 'var(--surface2)', boxShadow: `inset 0 0 0 1px ${good ? 'var(--accentLine)' : 'var(--line2)'}` }}>
                    <div style={{ fontSize: 26, fontWeight: 600, letterSpacing: '-0.03em', color: good ? 'var(--accentText)' : 'var(--text)' }}>{v}</div>
                    <div style={{ fontSize: 13.5, color: 'var(--text2)', marginTop: 2 }}>{t}</div>
                  </div>))}
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
                <h4 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>What changed</h4>
                <button className={cx('btn btn-ghost', heat && 'text-link')} onClick={() => setHeat(!heat)}><Eye className="h-3.5 w-3.5" />Whole-artwork pixel diff</button>
              </div>
              {heat && <div className="pop mt-2 card p-2"><img src={res.diff_png} className="w-full" alt="Pixel difference" /><p className="px-2 py-1.5 text-xs" style={{ color: 'var(--text3)' }}>Pink pixels changed. Everything else is identical to the original print render.</p></div>}
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                {res.edits.map((e, i) => (
                  <div key={i} style={{ padding: 12, borderRadius: 14, boxShadow: 'inset 0 0 0 1px var(--line)' }}>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2"><span className="truncate" style={{ fontSize: 14, fontWeight: 600 }}>{e.label || e.rule_id}</span><span style={{ fontSize: 12, color: 'var(--text3)' }}>{e.rule_id}</span></span>
                      {e.status === 'applied' ? <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: 'var(--accentBg)', color: 'var(--accentText)' }}><Check className="h-3 w-3" />Applied</span>
                        : <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: 'var(--warnBg)', color: 'var(--majorText)' }}><Undo2 className="h-3 w-3" />{e.status === 'rolled_back' ? 'Rolled back' : 'Sent to designer'}</span>}
                    </div>
                    {e.status === 'applied' && e.bbox ? <BeforeAfter report={report} box={e.bbox} /> : <p className="rounded-lg p-3 text-xs" style={{ background: 'var(--warnBg)', color: 'var(--majorText)' }}>{e.reason}</p>}
                    {e.status === 'applied' && <div className="mt-2 text-xs" style={{ color: 'var(--text3)' }}>
                      {e.font} {e.size}pt · {e.objects_removed} text object{e.objects_removed === 1 ? '' : 's'} replaced · {e.pixels_changed_outside} px changed outside
                      {e.notes?.map(n => <div key={n} className="mt-1" style={{ color: 'var(--majorText)' }}>{n}</div>)}
                    </div>}
                  </div>))}
              </div>

              {(res.compare.new_details.length > 0 || res.spec_updates.length > 0) && (
                <div className="mt-4 flex items-start gap-2.5" style={{ padding: '14px 16px', borderRadius: 14, background: 'var(--warnBg)', boxShadow: 'inset 0 0 0 1px var(--warnLine)', fontSize: 14, color: 'var(--text)' }}>
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--majorText)' }} />
                  <span><b>{res.spec_updates.length ? 'One thing left for you:' : 'New after the fix:'}</b>{' '}
                    {res.spec_updates.length > 0 && `update ${res.spec_updates.map(s => `cell ${s.spec_update?.cell?.split('!').pop()}`).join(', ')} in the content sheet so it matches the new text. `}
                    {res.compare.new_details.map(n => `${n.rule_id}: ${n.message}`).join(' ')}</span>
                </div>
              )}

              <div className="mt-8 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="flex items-center gap-1.5" style={{ margin: 0, fontSize: 14, fontWeight: 600 }}><ClipboardList className="h-4 w-4" />Designer revision brief ({res.brief.length})</h4>
                  <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text3)' }}>Everything the agent did not change, with where it is and the rule behind it.</p>
                </div>
                <button className="btn btn-ghost" onClick={() => navigator.clipboard.writeText(csv())}><Copy className="h-3.5 w-3.5" />Copy</button>
              </div>
              <div className="mt-3 overflow-hidden" style={{ borderRadius: 14, boxShadow: 'inset 0 0 0 1px var(--line)' }}>
                <table className="w-full text-left text-[13px]">
                  <thead style={{ background: 'var(--surface2)', color: 'var(--text3)' }}><tr>{['Element', 'Current', 'Required change', 'Location', 'Source'].map(h => <th key={h} className="px-3 py-2.5 text-xs font-medium">{h}</th>)}</tr></thead>
                  <tbody>{res.brief.map(b => (
                    <tr key={b.rule_id} className="align-top" style={{ boxShadow: 'inset 0 1px 0 var(--line2)' }}>
                      <td className="px-3 py-2.5"><div className="flex items-center gap-1.5"><span className={cx('h-1.5 w-1.5 rounded-full', STATUS[b.status].dot)} /><span className="font-medium">{b.element}</span></div><div className="mt-1"><SeverityTag severity={b.severity} /></div></td>
                      <td className="max-w-[220px] px-3 py-2.5" style={{ color: 'var(--text2)' }}><span className="line-clamp-3">{b.current}</span></td>
                      <td className="max-w-[260px] px-3 py-2.5">{b.required}{b.needs_input && <div className="mt-1 text-xs" style={{ color: 'var(--majorText)' }}>Decide: {b.needs_input}</div>}</td>
                      <td className="px-3 py-2.5" style={{ color: 'var(--text2)' }}>{b.location}</td>
                      <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text3)' }}>{b.source}</td>
                    </tr>))}</tbody>
                </table>
              </div>
            </div>
            {footer(<>The original file is kept in the audit log. <button className="lnk" onClick={() => setPhase('plan')}>Change plan and re-run</button></>, <>
              <button className="btn" onClick={onClose}>Back to results</button>
              <button className="btn" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv()], { type: 'text/csv' })); a.download = 'revision_brief.csv'; a.click() }}><Download className="h-4 w-4" />Designer brief</button>
              <a className="btn btn-primary btn-lg" href={fileUrl(report.id, 'fixed.pdf')}><Download className="h-4 w-4" />Download fixed PDF</a>
            </>)}
          </>
        })()}
      </div>
    </div>
  )
}
