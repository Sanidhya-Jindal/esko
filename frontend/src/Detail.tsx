import { useEffect, useRef, useState } from 'react'
import { BookMarked, Bot, Check, ExternalLink, Flag, Lightbulb, PenLine, MessageSquare, Microscope, Send, ShieldAlert, ShieldCheck, Sparkles, Wand2, X } from 'lucide-react'
import { api, img, pad, union, type Box, type Finding, type Report } from './api'
import { Button, MethodTag, STATUS, Section, SeverityTag, StatusPill, cx } from './ui'

/* ------------------------------------------------------------ word diff */
function wordDiff(a: string, b: string) {
  const A = a.split(/\s+/).filter(Boolean), B = b.split(/\s+/).filter(Boolean)
  const n = (w: string) => w.toLowerCase().replace(/[^\w%]/g, '')
  const L = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0))
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--)
    L[i][j] = n(A[i]) === n(B[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const outA: [string, boolean][] = [], outB: [string, boolean][] = []
  let i = 0, j = 0
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && n(A[i]) === n(B[j])) { outA.push([A[i++], false]); outB.push([B[j++], false]) }
    else if (j < B.length && (i >= A.length || L[i][j + 1] >= L[i + 1][j])) outB.push([B[j++], true])
    else outA.push([A[i++], true])
  }
  return { outA, outB }
}

function Compare({ expected, found, cell }: { expected: string; found: string; cell?: string }) {
  const { outA, outB } = wordDiff(expected, found)
  return (
    <div className="space-y-2 text-[13px] leading-relaxed">
      <div className="rounded-lg bg-emerald-50/60 p-3 ring-1 ring-inset ring-emerald-100">
        <div className="mb-1 text-xs font-semibold text-emerald-800">Approved{cell ? ` · content sheet ${cell.split('!').pop()}` : ''}</div>
        <p>{outA.map(([w, d], k) => <span key={k} className={cx(d && 'rounded bg-emerald-200/80 px-0.5 font-medium text-emerald-900')}>{w} </span>)}</p>
      </div>
      <div className="rounded-lg bg-rose-50/60 p-3 ring-1 ring-inset ring-rose-100">
        <div className="mb-1 text-xs font-semibold text-rose-800">On the artwork</div>
        <p>{outB.map(([w, d], k) => <span key={k} className={cx(d && 'rounded bg-rose-200/80 px-0.5 font-medium text-rose-900')}>{w} </span>)}</p>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ evidence crops */
function clusters(f: Finding) {
  const out: { box: Box; items: Finding['evidence'] }[] = []
  for (const e of f.evidence) {
    const c = out.find(o => { const u = union([o.box, e.bbox])!; return (u[2] - u[0]) < 330 && (u[3] - u[1]) < 200 })
    if (c) { c.box = union([c.box, e.bbox])!; c.items.push(e) } else out.push({ box: e.bbox, items: [e] })
  }
  return out
}

function Crop({ report, box, items, color, onFocus, which }: { report: Report; box: Box; items: Finding['evidence']; color: string; onFocus: (b: Box) => void; which: 'original' | 'fixed' }) {
  const clip = pad(box, Math.max(10, (box[3] - box[1]) * 0.6), report.artwork.width, report.artwork.height)
  const cw = clip[2] - clip[0], ch = clip[3] - clip[1]
  const dpi = Math.max(60, Math.min(320, Math.round((760 * 72) / cw)))
  const [loaded, setLoaded] = useState(false)
  return (
    <button onClick={() => onFocus(box)} className="group block w-full overflow-hidden rounded-lg bg-surface ring-1 ring-slate-200 transition hover:ring-brand-300">
      <div className={cx('relative w-full', !loaded && 'shimmer')} style={{ aspectRatio: `${cw} / ${ch}`, maxHeight: 260 }}>
        <img src={img(report.id, { dpi, clip, which })} onLoad={() => setLoaded(true)} className="absolute inset-0 h-full w-full object-contain" alt="" />
        {items.map((e, k) => (
          <span key={k} className="absolute rounded-[2px]" style={{
            left: `${((e.bbox[0] - clip[0]) / cw) * 100}%`, top: `${((e.bbox[1] - clip[1]) / ch) * 100}%`,
            width: `${((e.bbox[2] - e.bbox[0]) / cw) * 100}%`, height: `${((e.bbox[3] - e.bbox[1]) / ch) * 100}%`,
            outline: `2px solid ${color}`, background: `${color}1f`,
          }} />
        ))}
        <span className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-md bg-ink/70 px-1.5 py-0.5 text-xs font-medium text-white opacity-0 transition group-hover:opacity-100"><Microscope className="h-3 w-3" />Show on artwork</span>
      </div>
      <div className="flex items-center gap-2 border-t border-slate-100 px-2.5 py-1.5 text-left text-xs text-slate-500">
        <span className="font-medium text-slate-700">{items[0].panel || 'Artwork'}</span>
        <span className="truncate">{[...new Set(items.map(e => e.label).filter(Boolean))].join(' · ')}</span>
      </div>
    </button>
  )
}

/* ------------------------------------------------------------ ask AI */
function Ask({ report, f }: { report: Report; f: Finding }) {
  const [msgs, setMsgs] = useState<{ role: 'user' | 'assistant'; text: string; model?: string | null }[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { setMsgs([]); setQ('') }, [f.rule_id])
  useEffect(() => { if (msgs.length) end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [msgs])
  const send = async (text: string) => {
    if (!text.trim() || busy) return
    const hist = msgs.map(m => ({ role: m.role, text: m.text }))
    setMsgs(m => [...m, { role: 'user', text }]); setQ(''); setBusy(true)
    try { const r = await api.ask(report.id, f.rule_id, text, hist); setMsgs(m => [...m, { role: 'assistant', text: r.answer, model: r.model }]) }
    catch (e: any) { setMsgs(m => [...m, { role: 'assistant', text: `Sorry, that failed: ${e.message}` }]) }
    setBusy(false)
  }
  const sugg = f.status === 'pass' ? ['How was this checked?'] : ['Why is this a problem?', 'How do I fix it?', 'Could this be a false alarm?']
  return (
    <Section title="Ask about this finding" icon={<MessageSquare className="h-3.5 w-3.5" />}>
      <div className="space-y-2">
        {msgs.map((m, k) => (
          <div key={k} className={cx('pop max-w-[92%] rounded-xl px-3 py-2 text-[13px] leading-relaxed', m.role === 'user' ? 'ml-auto bg-sel text-on-sel' : 'bg-slate-100 text-slate-800')}>
            {m.text}
            {m.role === 'assistant' && m.model && <div className="mt-1 flex items-center gap-1 text-xs text-slate-400"><Bot className="h-3 w-3" />{m.model}</div>}
          </div>
        ))}
        {busy && <div className="flex w-16 gap-1 rounded-xl bg-slate-100 px-3 py-3">{[0, 1, 2].map(i => <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: `${i * 0.12}s` }} />)}</div>}
        <div ref={end} />
      </div>
      {!msgs.length && <div className="mb-2 flex flex-wrap gap-1.5">{sugg.map(s => <button key={s} onClick={() => send(s)} className="rounded-full bg-surface px-2.5 py-1 text-xs text-slate-600 ring-1 ring-slate-200 hover:bg-brand-50 hover:text-link hover:ring-brand-200">{s}</button>)}</div>}
      <form onSubmit={e => { e.preventDefault(); send(q) }} className="mt-2 flex items-center gap-2 rounded-xl bg-surface p-1 pl-3 ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-brand-500">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Ask a follow-up question…" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400" />
        <button disabled={!q.trim() || busy} className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-on-brand disabled:bg-slate-200 disabled:text-slate-400"><Send className="h-4 w-4" /></button>
      </form>
      <p className="mt-1.5 text-xs text-slate-400">Answers use only this finding, its rule and the content sheet.</p>
    </Section>
  )
}

/* ------------------------------------------------------------ main */
export default function Detail({ report, f, onClose, onFocus, onReviewed, review, which, onAddFix, onEditCanvas }: {
  report: Report; f: Finding; onClose: () => void; onFocus: (b: Box) => void; which: 'original' | 'fixed'
  onReviewed: (rule: string, verdict: string, note: string) => void; review?: { verdict: string; note: string; at?: string }
  onAddFix: () => void; onEditCanvas?: (f: Finding) => void
}) {
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState('')
  useEffect(() => { setNote('') }, [f.rule_id])
  const S = STATUS[f.status]
  const d = f.details || {}
  const decide = async (verdict: string) => {
    setSaving(verdict)
    try { await api.review(report.id, f.rule_id, { verdict, note }); onReviewed(f.rule_id, verdict, note) } finally { setSaving('') }
  }
  const cl = clusters(f)
  const REV: Record<string, [string, string]> = {
    confirmed: ['Confirmed as an issue', 'bg-rose-50 text-rose-800 ring-rose-200'],
    false_alarm: ['Marked as a false alarm', 'bg-slate-100 text-slate-700 ring-slate-200'],
    accepted_risk: ['Risk accepted', 'bg-amber-50 text-amber-800 ring-amber-200'],
    approved: ['Approved by reviewer', 'bg-emerald-50 text-emerald-800 ring-emerald-200'],
  }

  return (
    <div className="flex h-full flex-col bg-surface">
      <div className={cx('relative border-b border-slate-100 px-5 pb-4 pt-4')}>
        <div className={cx('absolute inset-x-0 top-0 h-1', S.dot)} />
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill status={f.status} size="md" /><SeverityTag severity={f.severity} /><MethodTag f={f} />
          </div>
          <button onClick={onClose} className="-mr-1 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Close (Esc)"><X className="h-4 w-4" /></button>
        </div>
        <h3 className="mt-3 text-xl font-semibold leading-snug tracking-tight text-slate-900">{f.title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{f.message}</p>
        <div className="mt-2 font-mono text-xs text-slate-400">{f.rule_id} · {f.category}{f.confidence != null && ` · confidence ${Math.round(f.confidence * 100)}%`}</div>
        {review && REV[review.verdict] && (
          <div className={cx('mt-3 flex items-center gap-2 rounded-lg px-3 py-2 text-xs ring-1 ring-inset', REV[review.verdict][1])}>
            <ShieldCheck className="h-4 w-4" /><span className="font-medium">{REV[review.verdict][0]}</span>{review.note && <span className="truncate">“{review.note}”</span>}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
        {cl.length > 0 && (
          <Section title={`Evidence on the artwork (${f.evidence.length})`} icon={<Microscope className="h-3.5 w-3.5" />}>
            <div className="space-y-2.5">{cl.slice(0, 4).map((c, k) => <Crop key={f.rule_id + k} report={report} box={c.box} items={c.items} color={S.hex} onFocus={onFocus} which={which} />)}</div>
            {cl.length > 4 && <p className="mt-2 text-xs text-slate-500">+{cl.length - 4} more places, all outlined on the artwork.</p>}
          </Section>
        )}

        {d.diffs && f.expected && f.found && (
          <Section title="Approved text vs artwork" icon={<BookMarked className="h-3.5 w-3.5" />}>
            <Compare expected={f.expected} found={f.found} cell={d.spec_cell} />
          </Section>
        )}

        {d.rows && (
          <Section title="%DV recalculated (FDA daily values)">
            <table className="w-full text-[13px]">
              <thead><tr className="text-left text-xs text-slate-500"><th className="pb-1 font-medium">Nutrient</th><th className="font-medium">Amount</th><th className="font-medium">DV</th><th className="text-right font-medium">Printed</th><th className="text-right font-medium">Correct</th></tr></thead>
              <tbody>{d.rows.map((r: any) => (
                <tr key={r.nutrient} className="border-t border-slate-100">
                  <td className="py-1.5 font-medium text-slate-800">{r.nutrient}</td><td className="text-slate-600">{r.amount}</td><td className="text-slate-400">{r.daily_value}</td>
                  <td className={cx('text-right tabular-nums', !r.ok && 'text-rose-600 line-through decoration-rose-300')}>{r.declared}%</td>
                  <td className={cx('text-right font-semibold tabular-nums', r.ok ? 'text-slate-500' : 'text-emerald-700')}>{r.ok ? '✓' : `${r.calculated}%`}</td>
                </tr>))}</tbody>
            </table>
          </Section>
        )}

        {d.formula && (
          <Section title="Calculation"><p className="rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700">{d.formula}</p></Section>
        )}

        {d.pass1 && (
          <Section title="Two independent AI passes" icon={<Sparkles className="h-3.5 w-3.5" />}>
            <div className="grid grid-cols-2 gap-2">
              {[['Whole carton', d.pass1], ['Panel close-ups', d.pass2]].map(([t, p]: any) => (
                <div key={t} className="rounded-lg bg-violet-50/60 p-2.5 ring-1 ring-inset ring-violet-100">
                  <div className="text-xs font-medium text-violet-700">{t}</div>
                  <div className="mt-0.5 text-sm font-semibold capitalize text-slate-900">{String(p.answer).replace(/_/g, ' ')}</div>
                  <div className="mt-1 text-xs leading-snug text-slate-500">{p.reason}</div>
                  <div className="mt-1 font-mono text-xs text-slate-400">{p.model}</div>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">AI can mark something “needs review” at most. If the passes disagree the result is “can’t verify”.</p>
          </Section>
        )}

        {d.inks_in_file && (
          <Section title="Inks in the file">
            <div className="flex flex-wrap gap-1.5">{d.inks_in_file.map((i: string) => (
              <span key={i} className={cx('rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset', d.approved.includes(i) ? 'bg-slate-50 text-slate-700 ring-slate-200' : 'bg-rose-50 text-rose-700 ring-rose-200')}>{i}{!d.approved.includes(i) && ' · not approved'}</span>
            ))}</div>
          </Section>
        )}

        {f.why && <Section title="Why it matters" icon={<ShieldAlert className="h-3.5 w-3.5" />}><p className="text-sm leading-relaxed text-slate-700">{f.why}</p></Section>}

        <Section title="Rule" icon={<BookMarked className="h-3.5 w-3.5" />}>
          <div className="text-xs text-slate-500">{f.rulebook}</div>
          <div className="mt-1 text-sm font-medium text-slate-900">{f.source.doc}{f.source.clause && <span className="text-slate-500"> · {f.source.clause}</span>}</div>
          {f.source.quote && <blockquote className="mt-2 border-l-2 border-brand-300 pl-3 text-[13px] italic leading-relaxed text-slate-600">“{f.source.quote}”</blockquote>}
          {f.source.url && <a href={f.source.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-link hover:underline">Open the regulation <ExternalLink className="h-3 w-3" /></a>}
        </Section>

        {f.fix?.suggestion && f.status !== 'pass' && (
          <Section title="Suggested fix" icon={<Lightbulb className="h-3.5 w-3.5" />}
            right={f.fix.auto ? <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-link"><Wand2 className="h-3 w-3" />Fix Agent can apply</span> : <span className="text-xs text-slate-400">Goes to designer brief</span>}>
            <p className="text-sm leading-relaxed text-slate-800">{f.fix.suggestion}</p>
            {f.fix.why_not_auto && <p className="mt-2 text-xs text-slate-500">Not automatic: {f.fix.why_not_auto}</p>}
            {f.fix.needs_input && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Needs a decision: {f.fix.needs_input}</p>}
            {f.fix.spec_update && <p className="mt-2 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800"><b>Content sheet too:</b> {f.fix.spec_update.reason} Update cell {f.fix.spec_update.cell?.split('!').pop()}.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {f.fix.auto && f.status === 'fail' && <Button size="sm" variant="primary" onClick={onAddFix}><Wand2 className="h-3.5 w-3.5" />Open in Fix Agent</Button>}
              {onEditCanvas && f.method === 'code' && f.evidence.some(e => e.text) && <Button size="sm" onClick={() => onEditCanvas(f)}><PenLine className="h-3.5 w-3.5" />Edit on canvas</Button>}
            </div>
          </Section>
        )}

        {f.status !== 'pending' && (
          <Section title="Reviewer decision" icon={<Flag className="h-3.5 w-3.5" />}>
            <input value={note} onChange={e => setNote(e.target.value)} placeholder="Optional note for the audit log"
              className="mb-2 h-9 w-full rounded-lg bg-surface px-3 text-sm ring-1 ring-slate-200 outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-brand-500" />
            <div className="flex flex-wrap gap-2">
              {f.status === 'pass' ? (
                <Button size="sm" variant="success" loading={saving === 'approved'} onClick={() => decide('approved')}><Check className="h-3.5 w-3.5" />Looks right</Button>
              ) : <>
                <Button size="sm" variant="danger" loading={saving === 'confirmed'} onClick={() => decide('confirmed')}><Check className="h-3.5 w-3.5" />Confirm issue</Button>
                <Button size="sm" loading={saving === 'false_alarm'} onClick={() => decide('false_alarm')}><X className="h-3.5 w-3.5" />False alarm</Button>
                {f.status !== 'fail' && <Button size="sm" loading={saving === 'accepted_risk'} onClick={() => decide('accepted_risk')}>Accept risk</Button>}
              </>}
            </div>
            <p className="mt-2 text-xs text-slate-400">Every decision is saved with time and note in the audit log.</p>
          </Section>
        )}

        {f.status !== 'pending' && <Ask report={report} f={f} />}
        <div className="h-6" />
      </div>
    </div>
  )
}
