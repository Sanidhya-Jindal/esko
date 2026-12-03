import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, Code2, Cpu, ExternalLink, Search, Sparkles, Wand2 } from 'lucide-react'
import { api, type Rule, type Rulebook } from './api'
import { Button, SeverityTag, cx } from './ui'
import { TopBar } from './shell'

const AI = new Set(['ai_judge', 'ai_symbol'])
const SEVDOT: Record<string, string> = { critical: '#E5372B', major: '#F5A524', minor: '#A3A39D' }
const CODE: Record<string, string> = { US: 'US', IN: 'IN' }

function RuleRow({ r, open, onToggle }: { r: Rule; open: boolean; onToggle: () => void }) {
  const ai = AI.has(r.check)
  return (
    <div style={{ boxShadow: 'inset 0 -1px 0 var(--line2)' }}>
      <button onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3.5 text-left transition hover:bg-[var(--hover)]" style={{ padding: '13px 22px' }}>
        <span style={{ width: 7, height: 7, flex: 'none', borderRadius: '50%', background: SEVDOT[r.severity] }} />
        <span className="min-w-0 flex-1 truncate" style={{ fontSize: 14.5, fontWeight: 500 }}>{r.title}</span>
        {r.validation && !r.validation.ok && <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: 'var(--majorText)' }} />}
        <span className="shrink-0 max-sm:hidden!" style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12, letterSpacing: '.02em', padding: '3px 9px', borderRadius: 999, boxShadow: 'inset 0 0 0 1px var(--line)', color: 'var(--text2)' }}>{r.id}</span>
        <span className="flex w-[118px] shrink-0 items-center gap-1.5 max-sm:hidden!" style={{ fontSize: 13, color: 'var(--text3)' }}>{ai ? <Sparkles className="h-3.5 w-3.5" /> : <Code2 className="h-3.5 w-3.5" />}{ai ? 'AI visual check' : 'Code check'}</span>
        <ChevronDown className="h-4 w-4 shrink-0 transition" style={{ color: 'var(--text3)', transform: open ? 'rotate(180deg)' : undefined }} />
      </button>
      {open && <div className="pop" style={{ padding: '0 22px 16px 43px' }}><RuleCard r={r} /></div>}
    </div>
  )
}

function RuleCard({ r }: { r: Rule }) {
  return (
    <div className={cx('rounded-xl border bg-surface p-4', r.validation && !r.validation.ok ? 'border-amber-300' : 'border-slate-200')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-slate-400">{r.id}</span>
        <SeverityTag severity={r.severity} />
        {AI.has(r.check)
          ? <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-px text-xs font-medium text-violet-700"><Sparkles className="h-3 w-3" />AI check · review only</span>
          : <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-px text-xs font-medium text-slate-600"><Cpu className="h-3 w-3" />Code · {r.check}</span>}
        {r.validation && (r.validation.ok
          ? <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><CheckCircle2 className="h-3 w-3" />Quote verified in source</span>
          : <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700"><AlertTriangle className="h-3 w-3" />{r.validation.issues.join('; ')}</span>)}
      </div>
      <div className="mt-1.5 text-sm font-medium text-slate-900">{r.title}</div>
      {r.source?.quote && <blockquote className="mt-2 border-l-2 border-brand-200 pl-3 text-[13px] italic leading-relaxed text-slate-600">“{r.source.quote}”</blockquote>}
      <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
        <span>{r.source?.doc}{r.source?.clause && ` · ${r.source.clause}`}</span>
        {r.source?.url && <a href={r.source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-link hover:underline">{r.source.url.includes("fssai") ? "FSSAI" : "eCFR"}<ExternalLink className="h-3 w-3" /></a>}
      </div>
      {r.params && Object.keys(r.params).length > 0 && (
        <code className="mt-2 block truncate rounded-md bg-slate-50 px-2 py-1 font-mono text-xs text-slate-500">{JSON.stringify(r.params)}</code>
      )}
    </div>
  )
}

export default function Rules() {
  const [books, setBooks] = useState<Rulebook[]>([])
  const [tab, setTab] = useState(0)
  const [q, setQ] = useState('')
  const [md, setMd] = useState('')
  const [compiled, setCompiled] = useState<Awaited<ReturnType<typeof api.compile>> | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { api.rulebooks().then(setBooks); api.rulebookSource().then(s => setMd(s.markdown)) }, [])

  const isCompiler = tab === books.length
  const rules = useMemo(() => (books[tab]?.rules ?? []).filter(r => !q || `${r.id} ${r.title} ${r.source?.quote} ${r.category}`.toLowerCase().includes(q.toLowerCase())), [books, tab, q])
  const cats = [...new Set(rules.map(r => r.category))]

  const compile = async () => {
    setBusy(true); setErr('')
    try { setCompiled(await api.compile(md)) } catch (e: any) { setErr(e.message) }
    setBusy(false)
  }

  const [openRule, setOpenRule] = useState<string | null>(null)
  const book = books[tab]
  const nAi = (book?.rules ?? []).filter(r => AI.has(r.check)).length
  const card = (on: boolean) => ({ display: 'block', width: '100%', textAlign: 'left' as const, padding: '16px 18px', borderRadius: 16, background: '#FFFFFF', boxShadow: on ? 'inset 0 0 0 1.5px #2F9E68, 0 10px 24px -14px rgba(18,65,44,.45)' : 'var(--sh)', cursor: 'pointer' })
  const chip = (t: string, on: boolean) => <span style={{ width: 30, height: 30, flex: 'none', borderRadius: 8, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600, background: on ? 'var(--accentBg)' : 'var(--surface2)', color: on ? 'var(--accentText)' : 'var(--text2)', boxShadow: `inset 0 0 0 1px ${on ? 'var(--accentLine)' : 'var(--line)'}` }}>{t}</span>

  return (
    <div className="gx h-full overflow-y-auto scroll-thin" style={{ position: 'relative', fontSize: 14 }}>
      <TopBar route="/rules" />
      <section className="tex" style={{ margin: '10px 10px 0', borderRadius: 28, padding: '130px 24px 130px', color: '#FFFFFF' }}>
        <div style={{ maxWidth: 1084, margin: '0 auto' }}>
          <h1 style={{ margin: 0, fontSize: 44, lineHeight: 1.05, fontWeight: 600, letterSpacing: '-0.045em' }}>Rulebooks</h1>
          <p style={{ margin: '10px 0 0', fontSize: 17, color: 'rgba(255,255,255,.8)', maxWidth: 680 }}>The rules every check runs. Each one quotes the source it comes from.</p>
        </div>
      </section>
      <div className="flex flex-wrap items-start gap-4" style={{ maxWidth: 1132, margin: '-76px auto 0', padding: '0 24px 48px', position: 'relative', zIndex: 1 }}>
        <div className="flex flex-col gap-2.5" style={{ flex: '0 1 300px', minWidth: 260 }}>
          {books.map((b, i) => {
            const on = tab === i, ai = b.rules.filter(r => AI.has(r.check)).length, co = b.file.startsWith('company')
            return (
              <button key={b.file} onClick={() => { setTab(i); setOpenRule(null) }} aria-pressed={on} style={card(on)}>
                <span className="flex items-center gap-2.5">
                  {chip(co ? 'DF' : CODE[(b as any).market] ?? 'DF', on)}
                  <span style={{ flex: 1, fontSize: 14.5, fontWeight: 600 }}>{co ? 'Dancing Fish brand' : (b as any).market === 'IN' ? 'India' : 'United States'}</span>
                  {on && <span style={{ fontSize: 12, fontWeight: 500, padding: '2px 9px', borderRadius: 999, color: 'var(--accentText)', boxShadow: 'inset 0 0 0 1px var(--accentLine)' }}>Selected</span>}
                </span>
                <span className="mt-2.5 block" style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.35, letterSpacing: '-0.01em' }}>{b.name}</span>
                <span className="mt-1.5 block" style={{ fontSize: 13, color: 'var(--text3)' }}>{b.rules.length} rules · {ai ? 'code and AI visual checks' : 'code checks'}</span>
              </button>)
          })}
          <button onClick={() => setTab(books.length)} aria-pressed={isCompiler} style={{ ...card(isCompiler), background: isCompiler ? '#FFFFFF' : 'rgba(255,255,255,.7)' }}>
            <span className="flex items-center gap-2.5">{chip('AI', isCompiler)}<span style={{ flex: 1, fontSize: 14.5, fontWeight: 600 }}>Compile from plain text</span></span>
            <span className="mt-1.5 block" style={{ fontSize: 13, color: 'var(--text3)' }}>Write company rules in plain language. AI turns them into checks, a person approves.</span>
          </button>
        </div>

        <div className="card min-w-0 overflow-hidden" style={{ flex: '1 1 560px' }}>
          {!isCompiler && book && <>
            <div className="flex flex-wrap items-start justify-between gap-3" style={{ padding: '20px 22px 16px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, letterSpacing: '-0.02em' }}>{book.name}</h2>
                <p style={{ margin: '3px 0 0', fontSize: 13.5, color: 'var(--text3)' }}>{book.rules.length} rules · {nAi ? `${book.rules.length - nAi} code checks and ${nAi} AI visual checks` : 'all code checks'}</p>
              </div>
              <span className="flex items-center gap-3.5" style={{ fontSize: 13, color: 'var(--text2)' }}>
                {['critical', 'major', 'minor'].filter(k => book.rules.some(r => r.severity === k)).map(k => <span key={k} className="flex items-center gap-1.5 capitalize"><span style={{ width: 7, height: 7, borderRadius: '50%', background: SEVDOT[k] }} />{k}</span>)}
              </span>
            </div>
            <div style={{ padding: '0 22px 14px' }}>
              <label className="flex items-center gap-2.5" style={{ height: 38, padding: '0 12px', borderRadius: 10, boxShadow: 'inset 0 0 0 1px var(--line)', color: 'var(--text3)' }}>
                <Search className="h-4 w-4" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search rules, clauses, quotes" aria-label="Search rules" className="min-w-0 flex-1 bg-transparent outline-none" style={{ fontSize: 14, color: 'var(--text)' }} />
              </label>
            </div>
            {cats.map(c => {
              const rs = rules.filter(r => r.category === c)
              return <div key={c}>
                <div style={{ padding: '10px 22px', fontSize: 13, fontWeight: 600, color: 'var(--text2)', background: 'var(--surface2)', boxShadow: 'inset 0 1px 0 var(--line2), inset 0 -1px 0 var(--line2)' }}>{c} <span style={{ marginLeft: 4, fontWeight: 400, color: 'var(--text3)' }}>{rs.length}</span></div>
                {rs.map(r => <RuleRow key={r.id} r={r} open={openRule === r.id} onToggle={() => setOpenRule(o => o === r.id ? null : r.id)} />)}
              </div>
            })}
            {!rules.length && <p style={{ margin: 0, padding: 28, textAlign: 'center', color: 'var(--text3)' }}>No rules match.</p>}
          </>}

          {isCompiler && (
          <div className="grid gap-6 lg:grid-cols-2" style={{ padding: 22 }}>
            <div>
              <div className="mb-2" style={{ fontSize: 14, fontWeight: 600 }}>Rulebook in plain language (markdown)</div>
              <textarea value={md} onChange={e => setMd(e.target.value)} className="h-[460px] w-full outline-none" style={{ padding: 14, borderRadius: 12, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12, lineHeight: 1.6, background: 'var(--surface2)', boxShadow: 'inset 0 0 0 1px var(--line)' }} />
              <button className="btn btn-primary mt-3 w-full" disabled={busy} onClick={compile}>{busy ? <span className="spin" style={{ width: 16, height: 16, borderRadius: '50%', border: '2px solid rgba(255,255,255,.4)', borderTopColor: '#FFFFFF' }} /> : <Sparkles className="h-4 w-4" />}Compile into executable rules</button>
              <p className="mt-2" style={{ fontSize: 12.5, color: 'var(--text3)' }}>The AI may only use the checks the engine knows. Every rule must quote its source sentence word for word; the server verifies each quote and flags any rule that fails.</p>
              {err && <p className="mt-2 rounded-lg p-3 text-sm" style={{ background: 'var(--critBg)', color: 'var(--critText)' }}>{err}</p>}
            </div>
            <div>
              {!compiled && !busy && <div className="grid h-full min-h-[300px] place-items-center text-center text-sm" style={{ borderRadius: 14, border: '2px dashed var(--line)', color: 'var(--text3)' }}><div><Wand2 className="mx-auto mb-2 h-6 w-6" />Compiled rules appear here for approval</div></div>}
              {busy && <div className="space-y-3">{[0, 1, 2, 3].map(i => <div key={i} className="shimmer h-24 rounded-xl" />)}</div>}
              {compiled && (
                <div>
                  <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                    <span className="rounded-full px-2.5 py-0.5 font-medium" style={{ background: 'var(--accentBg)', color: 'var(--accentText)' }}>{compiled.valid} verified</span>
                    {compiled.invalid > 0 && <span className="rounded-full px-2.5 py-0.5 font-medium" style={{ background: 'var(--warnBg)', color: 'var(--majorText)' }}>{compiled.invalid} need attention</span>}
                    {compiled.unmapped?.length > 0 && <span className="rounded-full px-2.5 py-0.5 font-medium" style={{ background: 'var(--surface2)', color: 'var(--text2)' }}>{compiled.unmapped.length} not checkable automatically</span>}
                    <span className="ml-auto font-mono text-xs" style={{ color: 'var(--text3)' }}>{compiled.model}</span>
                  </div>
                  <div className="max-h-[520px] space-y-3 overflow-y-auto pr-1 scroll-thin">
                    {compiled.rules.map(r => <RuleCard key={r.id} r={r} />)}
                    {compiled.unmapped?.map((u: any, i: number) => (
                      <div key={i} className="p-3 text-xs" style={{ borderRadius: 12, border: '1px dashed var(--lineStrong)', color: 'var(--text2)' }}><b>{u.clause}</b> “{u.quote}”<div className="mt-1" style={{ color: 'var(--text3)' }}>{u.reason}</div></div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
          )}
        </div>
      </div>
    </div>
  )
}
