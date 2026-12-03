import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CheckCircle2, Loader2, X } from 'lucide-react'
import { api, type Bench, type RunListItem } from './api'
import { go } from './App'
import { TopBar } from './shell'
import { heroArt, howAndGet } from './homeArt'
import { STATUS, VERDICT, ago, cx } from './ui'

function Drop({ accept, label, hint, icon: Icon, file, onFile }:
  { accept: string; label: string; hint: string; icon: any; file: File | null; onFile: (f: File | null) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div
      role="button" tabIndex={0} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && ref.current?.click()}
      onClick={() => ref.current?.click()}
      onDragOver={e => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f) }}
      className={cx('group relative flex cursor-pointer items-center gap-3.5 rounded-2xl border border-dashed p-3.5 transition duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral',
        file ? 'border-emerald-300/60 bg-emerald-50' : over ? 'border-coral bg-ink/[.06]' : 'border-ink/15 bg-ink/[.02] hover:border-ink/30 hover:bg-ink/[.05]')}>
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={e => onFile(e.target.files?.[0] ?? null)} />
      <span className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-xl', file ? 'bg-emerald-100 text-emerald-700' : 'bg-ink/[.06] text-slate-600 ring-1 ring-inset ring-ink/10 group-hover:text-slate-900')}>
        {file ? <CheckCircle2 className="h-5 w-5" /> : <Icon className="h-5 w-5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-slate-900">{file ? file.name : label}</span>
        <span className="block truncate text-xs text-slate-500">{file ? `${(file.size / 1024 / 1024).toFixed(1)} MB, ready` : hint}</span>
      </span>
      {file ? <button aria-label="Remove file" onClick={e => { e.stopPropagation(); onFile(null) }} className="rounded-full p-1.5 text-slate-500 hover:bg-ink/10 hover:text-slate-900"><X className="h-4 w-4" /></button>
        : <span className="rounded-full px-3 py-1 text-xs text-slate-600 ring-1 ring-inset ring-ink/15 group-hover:text-slate-900">Browse</span>}
    </div>
  )
}

const ARROW = <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
const LOCK = (s = 13) => <svg viewBox="0 0 24 24" width={s} height={s} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
const TICK = (s = 12, w = 3) => <svg viewBox="0 0 24 24" width={s} height={s} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
const XS = <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
const MARKETS = [
  { k: 'US' as const, code: 'US', name: 'United States', rules: 'US FDA 21 CFR 101 + Dancing Fish rulebook v3.2' },
  { k: 'IN' as const, code: 'IN', name: 'India', rules: 'India FSSAI + Dancing Fish rulebook v3.2' },
]
const VTONE: Record<string, { bg: string; fg: string; line: string; dot: string; label: string }> = {
  NOT_READY: { bg: 'var(--critBg)', fg: 'var(--critText)', line: 'var(--critLine)', dot: '#E5372B', label: 'Not ready' },
  NEEDS_REVIEW: { bg: 'var(--warnBg)', fg: 'var(--majorText)', line: 'var(--warnLine)', dot: '#F5A524', label: 'Needs review' },
  READY: { bg: 'var(--accentBg)', fg: 'var(--accentText)', line: 'var(--accentLine)', dot: '#2F9E68', label: 'Ready' },
}
export const vtone = (v: string) => VTONE[v] ?? VTONE.NEEDS_REVIEW

export function RecentRow({ r }: { r: RunListItem }) {
  const t = vtone(r.summary.verdict), c = r.summary.counts
  return (
    <a href={`#/run/${r.id}`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 24px', padding: '16px 22px', boxShadow: 'inset 0 -1px 0 var(--line2)', color: 'var(--text)', textDecoration: 'none' }} className="hover:bg-[var(--surface2)]">
      <span style={{ flex: '1 1 280px', minWidth: 0, display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ width: 36, height: 36, flex: 'none', borderRadius: 10, background: 'var(--surface2)', boxShadow: 'var(--shSm)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text2)' }}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <span style={{ fontSize: 14, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.files.pdf}</span>
          <span style={{ fontSize: 12, color: 'var(--text3)' }}>{r.market === 'IN' ? 'India FSSAI' : 'US FDA'} · {ago(r.created)}{r.fixed ? ' · Fix Agent applied' : ''}</span>
        </span>
      </span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, height: 26, padding: '0 10px', borderRadius: 999, fontSize: 12, fontWeight: 600, background: t.bg, color: t.fg, boxShadow: `inset 0 0 0 1px ${t.line}` }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: t.dot }} />{t.label}
      </span>
      <span style={{ display: 'inline-flex', gap: 14, fontSize: 13, color: 'var(--text2)', fontVariantNumeric: 'tabular-nums', minWidth: 230, justifyContent: 'flex-end' }}>
        <span><strong style={{ color: c.fail ? 'var(--critText)' : 'var(--text3)', fontWeight: 600 }}>{c.fail}</strong> fail</span>
        <span><strong style={{ color: c.review ? 'var(--majorText)' : 'var(--text3)', fontWeight: 600 }}>{c.review}</strong> review</span>
        <span><strong style={{ color: 'var(--accentText)', fontWeight: 600 }}>{c.pass}</strong> pass</span>
      </span>
    </a>
  )
}

export default function Home({ history }: { history: boolean }) {
  const [pdf, setPdf] = useState<File | null>(null)
  const [xlsx, setXlsx] = useState<File | null>(null)
  const [ai, setAi] = useState(true)
  const [market, setMarket] = useState<'US' | 'IN'>('US')
  const [busy, setBusy] = useState<'upload' | 'sample' | null>(null)
  const [err, setErr] = useState('')
  const [runs, setRuns] = useState<RunListItem[]>([])
  const [hq, setHq] = useState('')
  const [hv, setHv] = useState<'all' | 'NOT_READY' | 'NEEDS_REVIEW' | 'READY'>('all')
  const [health, setHealth] = useState<{ ai_configured: boolean } | null>(null)
  const [bench, setBench] = useState<Bench | null>(null)
  const [rulesN, setRulesN] = useState<number | null>(null)
  const [over, setOver] = useState(false)
  const [allBench, setAllBench] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api.runs().then(setRuns).catch(() => { }); api.health().then(setHealth).catch(() => { }); api.bench().then(setBench).catch(() => { })
    api.rulebooks().then(b => setRulesN(new Set(b.flatMap(x => x.rules.map(r => r.id))).size)).catch(() => { })
  }, [])

  const start = async (sample: boolean) => {
    setErr(''); setBusy(sample ? 'sample' : 'upload')
    const fd = new FormData()
    fd.set('use_ai', String(ai))
    fd.set('market', market)
    if (sample) fd.set('sample', 'true')
    else { fd.set('pdf', pdf!); fd.set('xlsx', xlsx!) }
    try {
      const { id } = await api.create(fd)
      // display-only hint for the Checking screen (file name, rulebook, AI on/off)
      try { sessionStorage.setItem('gl-pending', JSON.stringify({ name: sample ? 'berry_crunch_us_carton.pdf' : pdf!.name, rules: MARKETS.find(m => m.k === market)!.rules, ai })) } catch { /* ignore */ }
      go(`/run/${id}`)
    } catch (e: any) { setErr(e.message); setBusy(null) }
  }
  const take = (files: FileList | null) => {
    for (const f of Array.from(files ?? [])) {
      if (/\.pdf$/i.test(f.name)) setPdf(f)
      else if (/\.xlsx?$/i.test(f.name)) setXlsx(f)
    }
  }
  const toUpload = () => document.getElementById('upload')?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  if (history) {
    const when = (iso: string) => {
      const d = new Date(iso), t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
      const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 864e5)
      return days === 0 ? `Today, ${t}` : days === 1 ? `Yesterday, ${t}` : `${d.getDate()} ${d.toLocaleString('en', { month: 'short' })}, ${t}`
    }
    const shownRuns = runs.filter(r => (hv === 'all' || r.summary.verdict === hv) && (!hq || `${r.files.pdf} ${r.files.xlsx}`.toLowerCase().includes(hq.toLowerCase())))
    const filters = ([['all', 'All'], ['NOT_READY', 'Not ready'], ['NEEDS_REVIEW', 'Needs review'], ['READY', 'Ready']] as const)
      .map(([k, l]) => ({ k, l, n: k === 'all' ? runs.length : runs.filter(r => r.summary.verdict === k).length })).filter(f => f.k === 'all' || f.n > 0)
    const SEGON = { background: '#FFFFFF', color: 'var(--text)', boxShadow: 'var(--shSm)' }
    return (
      <div className="gx h-full overflow-y-auto scroll-thin" style={{ position: 'relative', fontSize: 14 }}>
        <TopBar route="/history" />
        <section className="tex" style={{ margin: '10px 10px 0', borderRadius: 28, padding: '130px 24px 112px', color: '#FFFFFF' }}>
          <div style={{ maxWidth: 1084, margin: '0 auto' }}>
            <div className="flex flex-wrap items-end justify-between gap-5">
              <div>
                <h1 style={{ margin: 0, fontSize: 44, lineHeight: 1.05, fontWeight: 600, letterSpacing: '-0.045em' }}>History</h1>
                <p style={{ margin: '10px 0 0', fontSize: 17, color: 'rgba(255,255,255,.8)' }}>Every check you’ve run, newest first. Open one to see its findings again.</p>
              </div>
              <a className="btn wbtn" href="#/"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>New check</a>
            </div>
            <div className="mt-9 flex flex-wrap items-center gap-2.5">
              <label className="flex items-center gap-2.5" style={{ flex: '0 1 380px', height: 38, padding: '0 12px', borderRadius: 10, background: '#FFFFFF', color: 'var(--text3)', boxShadow: '0 8px 20px -10px rgba(0,0,0,.45)' }}>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                <input value={hq} onChange={e => setHq(e.target.value)} placeholder="Search by file name" aria-label="Search by file name" className="min-w-0 flex-1 bg-transparent outline-none" style={{ fontSize: 14, color: 'var(--text)' }} />
              </label>
              <div role="group" aria-label="Filter by verdict" style={{ display: 'inline-flex', padding: 3, gap: 2, borderRadius: 11, background: 'rgba(255,255,255,.88)', boxShadow: '0 8px 20px -10px rgba(0,0,0,.45)' }}>
                {filters.map(f => <button key={f.k} className="seg" aria-pressed={hv === f.k} onClick={() => setHv(f.k)} style={{ padding: '0 12px', ...(hv === f.k ? SEGON : {}) }}>{f.l} <span style={{ color: 'var(--text3)' }}>{f.n}</span></button>)}
              </div>
            </div>
          </div>
        </section>
        <div style={{ maxWidth: 1132, margin: '-56px auto 0', padding: '0 24px 48px', position: 'relative', zIndex: 1 }}>
          <div className="card overflow-hidden">
            <div className="grid items-center max-md:hidden!" style={{ gridTemplateColumns: 'minmax(0,2.4fr) 1fr 1.1fr 1.6fr 1.2fr 24px', gap: 16, padding: '12px 22px', fontSize: 13, color: 'var(--text3)', background: 'var(--surface2)', boxShadow: 'inset 0 -1px 0 var(--line2)' }}>
              <span>Artwork</span><span>Market</span><span>Verdict</span><span>Findings</span><span>Checked</span><span />
            </div>
            {shownRuns.map(r => {
              const t = vtone(r.summary.verdict), c = r.summary.counts
              return (
                <a key={r.id} href={`#/run/${r.id}`} className="grid items-center transition hover:bg-[var(--hover)] max-md:grid-cols-1! max-md:gap-1.5!" style={{ gridTemplateColumns: 'minmax(0,2.4fr) 1fr 1.1fr 1.6fr 1.2fr 24px', gap: 16, padding: '14px 22px', color: 'var(--text)', textDecoration: 'none', boxShadow: 'inset 0 -1px 0 var(--line2)' }}>
                  <span className="flex min-w-0 items-center gap-3">
                    <span style={{ width: 38, height: 38, flex: 'none', borderRadius: 10, background: 'var(--surface2)', boxShadow: 'inset 0 0 0 1px var(--line)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text2)' }}>
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z" /><path d="M14 3v4h4" /></svg>
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate" style={{ fontSize: 14.5, fontWeight: 500 }}>{r.files.pdf}</span>
                      <span className="block truncate" style={{ fontSize: 12.5, color: 'var(--text3)' }}>{r.files.xlsx}{r.fixed ? ' · Fix Agent applied' : ''}</span>
                    </span>
                  </span>
                  <span style={{ color: 'var(--text2)' }}>{r.market === 'IN' ? 'India FSSAI' : 'US FDA'}</span>
                  <span><span className="inline-flex items-center gap-1.5" style={{ height: 24, padding: '0 10px', borderRadius: 999, fontSize: 12.5, fontWeight: 500, background: t.bg, color: t.fg, boxShadow: `inset 0 0 0 1px ${t.line}` }}><span style={{ width: 6, height: 6, borderRadius: '50%', background: t.dot }} />{t.label}</span></span>
                  <span className="flex gap-3 whitespace-nowrap" style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--text2)' }}>
                    <span><b style={{ fontWeight: 600, color: c.fail ? 'var(--critText)' : 'var(--text2)' }}>{c.fail}</b> fail</span>
                    <span><b style={{ fontWeight: 600, color: c.review ? 'var(--majorText)' : 'var(--text2)' }}>{c.review}</b> review</span>
                    <span><b style={{ fontWeight: 600, color: 'var(--accentText)' }}>{c.pass}</b> pass</span>
                  </span>
                  <span style={{ color: 'var(--text2)' }}>{when(r.created)}</span>
                  <span className="max-md:hidden!" style={{ color: 'var(--text3)' }}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg></span>
                </a>)
            })}
            {!shownRuns.length && <p style={{ margin: 0, padding: 28, textAlign: 'center', color: 'var(--text3)' }}>{runs.length ? 'No checks match.' : 'No checks yet.'}</p>}
          </div>
          <p style={{ margin: '18px 0 0', fontSize: 13.5, color: 'var(--text3)' }}>Showing {shownRuns.length} check{shownRuns.length === 1 ? '' : 's'}. Every check keeps its audit log.</p>
        </div>
      </div>
    )
  }

  const ready = !!(pdf && xlsx)
  const slot = (label: string, f: File | null, hint: string, clear: () => void) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 11, background: f ? 'var(--accentBg)' : 'var(--surface2)', boxShadow: f ? 'inset 0 0 0 1px var(--accentLine)' : 'inset 0 0 0 1px var(--line2)' }}>
      <span style={{ width: 22, height: 22, flex: 'none', borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', ...(f ? { background: '#2F9E68', color: '#FFFFFF' } : { boxShadow: 'inset 0 0 0 1.5px var(--lineStrong)' }) }}>{f && TICK()}</span>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{label}</span>
        <span style={{ fontSize: 12, color: 'var(--text3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f ? `${f.name} · ${(f.size / 1024 / 1024).toFixed(1)} MB` : hint}</span>
      </span>
      {f && <button className="btn btn-ghost" onClick={clear} aria-label={`Remove ${label}`} style={{ width: 28, height: 28, padding: 0 }}>{XS}</button>}
    </div>
  )
  const benchRows = bench?.rows ?? []
  const shown = allBench ? benchRows : benchRows.slice(0, 4)

  return (
    <div className="gx h-full overflow-y-auto scroll-thin" style={{ position: 'relative', display: 'flex', flexDirection: 'column', fontSize: 14 }}>
      <TopBar route="/" />
      <section className="tex" style={{ margin: '10px 10px 0', borderRadius: 28, padding: '140px 24px 170px', flex: 'none' }}>
        <div style={{ maxWidth: 1180, margin: '0 auto', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '40px 56px' }}>
          <div style={{ flex: '1 1 480px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 22 }}>
            <span className="gpill" style={{ alignSelf: 'flex-start', minHeight: 32, height: 'auto', padding: '6px 14px 6px 12px', whiteSpace: 'normal' }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#2F9E68', boxShadow: '0 0 0 3px rgba(47,158,104,.2)' }} />
              Packaging artwork checks for US FDA and India FSSAI
            </span>
            <h1 style={{ margin: 0, fontSize: 'clamp(40px, 5vw, 62px)', lineHeight: 1.02, fontWeight: 600, letterSpacing: '-0.05em' }}>Catch label errors before they reach the printer.</h1>
            <p style={{ margin: 0, fontSize: 18, lineHeight: 1.6, color: 'rgba(255,255,255,.8)', maxWidth: 520 }}>Upload your artwork and approved content sheet. Greenlit checks every panel, pins each error on the artwork with the rule it breaks, and fixes approved text for you.</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
              <button className="btn btn-lg wbtn" onClick={toUpload}>Check an artwork {ARROW}</button>
              <button className="btn btn-lg gbtn" onClick={() => start(true)} disabled={!!busy}>{busy === 'sample' ? <Loader2 className="spin" size={16} /> : null}Try with a sample pack</button>
            </div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'rgba(255,255,255,.72)' }}>{LOCK()} Your files stay on this server.</span>
          </div>
          <div className="max-lg:hidden!" style={{ flex: '1 1 520px', minWidth: 0, display: 'flex' }} dangerouslySetInnerHTML={{ __html: heroArt }} />
        </div>
      </section>

      <div style={{ position: 'relative', zIndex: 3, marginTop: -120, flex: 'none' }}>
        <section id="upload" style={{ position: 'relative', zIndex: 2, width: '100%', maxWidth: 1080, margin: '0 auto', padding: '0 24px', scrollMarginTop: 24 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', borderRadius: 22, background: '#FFFFFF', boxShadow: 'var(--shLg)', overflow: 'hidden' }}>
            <div style={{ flex: '1.35 1 440px', minWidth: 0, padding: 26, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, letterSpacing: '-0.02em' }}>Check an artwork</h2>
                <span style={{ fontSize: 13, color: 'var(--text3)' }}>{ready ? 'Step 2 of 2 · Choose market and start' : 'Step 1 of 2 · Add your files'}</span>
              </div>
              <input ref={picker} type="file" multiple accept=".pdf,.xlsx,.xls" hidden onChange={e => { take(e.target.files); e.target.value = '' }} />
              <button className="opt" onClick={() => picker.current?.click()} aria-label="Add files: artwork PDF and content sheet"
                onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); take(e.dataTransfer.files) }}
                style={{ flexDirection: 'column', justifyContent: 'center', gap: 14, padding: '26px 20px 24px', borderRadius: 16, background: over ? 'var(--accentBg)' : 'var(--surface2)', outline: `1.5px dashed ${over ? '#2F9E68' : 'var(--lineStrong)'}`, outlineOffset: -1.5, textAlign: 'center' }}>
                <div aria-hidden="true" style={{ position: 'relative', width: 250, height: 150 }}>
                  <div style={{ position: 'absolute', left: 22, top: 8, width: 112, height: 138, borderRadius: 10, background: '#FFFFFF', boxShadow: '0 0 0 1px rgba(10,10,10,.07), 0 14px 30px -12px rgba(10,10,10,.3)', transform: 'rotate(-7deg)', padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 2fr 1fr', height: 70 }}><span style={{ background: '#F1EFF6' }} /><span style={{ background: '#5B3F8C' }} /><span style={{ background: '#F1EFF6', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 8, fontWeight: 700, color: '#2A2340' }}>Granola</span><span style={{ background: '#5B3F8C' }} /></span>
                    <span style={{ display: 'block', height: 4, width: '80%', background: '#EDEDEA' }} /><span style={{ display: 'block', height: 4, width: '60%', background: '#EDEDEA' }} />
                    <span style={{ marginTop: 'auto', alignSelf: 'flex-start', fontSize: 10, fontWeight: 700, color: '#FFFFFF', background: '#E5372B', padding: '2px 6px', borderRadius: 4 }}>PDF</span>
                  </div>
                  <div style={{ position: 'absolute', right: 22, top: 4, width: 112, height: 138, borderRadius: 10, background: '#FFFFFF', boxShadow: '0 0 0 1px rgba(10,10,10,.07), 0 14px 30px -12px rgba(10,10,10,.3)', transform: 'rotate(6deg)', padding: 10, display: 'flex', flexDirection: 'column' }}>
                    <span style={{ display: 'block', height: 12, background: '#1F7A50', borderRadius: '3px 3px 0 0' }} />
                    <span style={{ display: 'block', height: 72, background: 'linear-gradient(#EDEDEA,#EDEDEA) 0 11px/100% 1px repeat-y, linear-gradient(90deg,#EDEDEA,#EDEDEA) 33% 0/1px 100% no-repeat, linear-gradient(90deg,#EDEDEA,#EDEDEA) 66% 0/1px 100% no-repeat', backgroundSize: '100% 12px, 1px 100%, 1px 100%', boxShadow: 'inset 0 0 0 1px #EDEDEA' }} />
                    <span style={{ marginTop: 'auto', alignSelf: 'flex-start', fontSize: 10, fontWeight: 700, color: '#FFFFFF', background: '#1F7A50', padding: '2px 6px', borderRadius: 4 }}>XLSX</span>
                  </div>
                </div>
                <span style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.01em' }}>{ready ? 'Both files added' : pdf || xlsx ? 'Add the other file' : 'Drop your two files here'}</span>
                <span style={{ fontSize: 13, color: 'var(--text3)' }}>PDF with dieline layers, and the Excel content sheet. <span style={{ color: 'var(--accentText)', fontWeight: 500 }}>Browse files</span></span>
              </button>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: 10 }}>
                {slot('Artwork PDF', pdf, 'Print-ready, with dieline layers', () => setPdf(null))}
                {slot('Content sheet', xlsx, 'Excel: ingredients, allergens, UPC', () => setXlsx(null))}
              </div>
            </div>
            <div style={{ flex: '1 1 320px', minWidth: 0, padding: 26, display: 'flex', flexDirection: 'column', gap: 16, background: '#FCFCFB', boxShadow: 'inset 1px 0 0 var(--line2)' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text2)' }}>Where will this pack be sold?</span>
                <div role="radiogroup" aria-label="Launch market" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {MARKETS.map(m => {
                    const on = market === m.k
                    return (
                      <button key={m.k} className="opt" role="radio" aria-checked={on} onClick={() => setMarket(m.k)} style={{ background: '#FFFFFF', boxShadow: on ? '0 0 0 1.5px #2F9E68, 0 4px 12px -6px rgba(47,158,104,.4)' : 'var(--shSm)' }}>
                        <span style={{ width: 34, height: 34, flex: 'none', borderRadius: 9, background: on ? 'var(--accentBg)' : 'var(--surface2)', color: on ? 'var(--accentText)' : 'var(--text2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700 }}>{m.code}</span>
                        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left' }}>
                          <span style={{ fontSize: 14, fontWeight: 600 }}>{m.name}</span>
                          <span style={{ fontSize: 12, color: 'var(--text3)', lineHeight: 1.4 }}>{m.rules}</span>
                        </span>
                        <span style={{ width: 20, height: 20, flex: 'none', borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', ...(on ? { background: '#2F9E68', color: '#FFFFFF' } : { boxShadow: 'inset 0 0 0 1.5px var(--lineStrong)' }) }}>{on && TICK(11)}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 12, background: '#FFFFFF', boxShadow: 'var(--shSm)' }}>
                <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>AI visual checks</span>
                  <span style={{ fontSize: 12, color: 'var(--text3)', lineHeight: 1.4 }}>{health && !health.ai_configured ? 'No Gemini key configured on the server' : 'Logos and visual claims, two separate passes'}</span>
                </span>
                <button className="sw" role="switch" aria-checked={ai} aria-label="AI visual checks" onClick={() => setAi(!ai)} style={{ background: ai ? '#2F9E68' : '#D4D4CF' }}>
                  <span style={{ position: 'absolute', top: 3, left: ai ? 19 : 3, width: 16, height: 16, borderRadius: '50%', background: '#FFFFFF', boxShadow: '0 1px 3px rgba(0,0,0,.3)', transition: 'left .15s' }} />
                </button>
              </div>
              <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
                {err && <p role="alert" style={{ margin: 0, padding: '8px 12px', borderRadius: 10, background: 'var(--critBg)', color: 'var(--critText)', fontSize: 13 }}>{err}</p>}
                {ready ? (
                  <button className="btn btn-primary btn-lg" style={{ width: '100%' }} onClick={() => start(false)} disabled={!!busy}>
                    {busy === 'upload' ? <><Loader2 className="spin" size={16} /> Uploading</> : <>Check artwork {ARROW}</>}
                  </button>
                ) : (
                  <div role="status" style={{ height: 48, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '0 16px', background: 'var(--hover)', color: 'var(--text2)', fontSize: 14, fontWeight: 500 }}>
                    <span>{pdf || xlsx ? 'Add one more file' : 'Add both files to start'}</span>
                    <span style={{ display: 'inline-flex', gap: 4 }}><span style={{ width: 16, height: 4, borderRadius: 4, background: pdf ? '#2F9E68' : '#D4D4CF' }} /><span style={{ width: 16, height: 4, borderRadius: 4, background: xlsx ? '#2F9E68' : '#D4D4CF' }} /></span>
                  </div>
                )}
                <button className="btn" style={{ width: '100%' }} onClick={() => start(true)} disabled={!!busy}>{busy === 'sample' ? <Loader2 className="spin" size={15} /> : null}No files yet? Try the sample pack</button>
                <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 12, color: 'var(--text3)' }}>{LOCK(12)} Your files stay on this server.</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <section aria-label="Proof" style={{ width: '100%', maxWidth: 1080, margin: '0 auto', padding: '56px 24px 0', flex: 'none' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          {([[bench ? `${bench.caught}/${bench.injected}` : '–', 'test errors caught'], [bench ? String(bench.false_alarms) : '–', 'false alarms on a clean pack'], [rulesN ?? '–', 'labelling rules'], ['FDA + FSSAI', 'US FDA 21 CFR 101 and India FSSAI']] as [any, string][]).map(([n, l], i) => (
            <div key={l} style={{ padding: '6px 24px', boxShadow: i ? '-1px 0 0 var(--line)' : 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 32, fontWeight: 600, letterSpacing: '-0.04em', fontVariantNumeric: 'tabular-nums' }}>{n}</span>
              <span style={{ fontSize: 14, color: 'var(--text2)', lineHeight: 1.45 }}>{l}</span>
            </div>
          ))}
        </div>
      </section>

      <div style={{ flex: 'none' }} dangerouslySetInnerHTML={{ __html: howAndGet }} />

      {bench && (
        <section aria-labelledby="bench-h" style={{ width: '100%', maxWidth: 1180, margin: '0 auto', padding: '120px 24px 0', flex: 'none' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '40px 56px', alignItems: 'flex-start' }}>
            <div style={{ flex: '1 1 340px', display: 'flex', flexDirection: 'column', gap: 16, paddingTop: 6 }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--accentText)' }}>Tested on purpose</span>
              <h2 id="bench-h" style={{ margin: 0, fontSize: 44, lineHeight: 1.08, fontWeight: 600, letterSpacing: '-0.045em' }}>We broke a real pack on purpose.</h2>
              <p style={{ margin: 0, fontSize: 16, lineHeight: 1.65, color: 'var(--text2)' }}>We wrote {bench.injected} real errors into the sample artwork (a swapped allergen, a wrong net weight, changed nutrition values and more), then ran the full check. Greenlit caught {bench.caught === bench.injected ? `all ${bench.caught}` : `${bench.caught} of ${bench.injected}`}, with {bench.false_alarms ? `${bench.false_alarms} false alarms` : 'no false alarms'}.</p>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, alignSelf: 'flex-start', fontSize: 13, color: 'var(--text3)' }}>Reproduce it with <code style={{ padding: '4px 8px', borderRadius: 7, background: '#FFFFFF', boxShadow: 'var(--shSm)', color: 'var(--text)' }}>python -m app.bench</code></span>
            </div>
            <div style={{ flex: '1.4 1 520px', minWidth: 0, borderRadius: 18, background: '#FFFFFF', boxShadow: 'var(--sh)', overflow: 'hidden' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 20px', padding: '16px 20px', boxShadow: 'inset 0 -1px 0 var(--line2)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600 }}><span style={{ width: 22, height: 22, borderRadius: '50%', background: '#2F9E68', color: '#FFFFFF', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{TICK()}</span>{bench.caught} of {bench.injected} caught</span>
                <span style={{ fontSize: 13, color: 'var(--text3)' }}>{bench.false_alarms} false alarms on the clean pack</span>
              </div>
              <div role="table" aria-label="Injected errors" style={{ display: 'flex', flexDirection: 'column', overflowX: 'auto' }}>
                <div role="row" style={{ display: 'grid', gridTemplateColumns: '36px minmax(160px, 1fr) 120px 90px', gap: 12, alignItems: 'center', height: 38, padding: '0 20px', background: 'var(--surface2)', fontSize: 12, fontWeight: 500, color: 'var(--text3)' }}>
                  <span role="columnheader">#</span><span role="columnheader">Injected error</span><span role="columnheader">Rule</span><span role="columnheader">Result</span>
                </div>
                {shown.map((b, i) => (
                  <div role="row" key={b.name} style={{ display: 'grid', gridTemplateColumns: '36px minmax(160px, 1fr) 120px 90px', gap: 12, alignItems: 'center', minHeight: 48, padding: '6px 20px', boxShadow: 'inset 0 1px 0 var(--line2)', fontSize: 14 }}>
                    <span role="cell" style={{ color: 'var(--text3)', fontVariantNumeric: 'tabular-nums' }}>{i + 1}</span>
                    <span role="cell" style={{ fontWeight: 500 }}>{b.name}</span>
                    <span role="cell"><span className="pill">{b.targets[0]}</span></span>
                    <span role="cell" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: b.caught ? 'var(--accentText)' : 'var(--critText)' }}>{b.caught ? <>{TICK(14, 2.4)} Caught</> : 'Missed'}</span>
                  </div>
                ))}
                {benchRows.length > 4 && <button className="lnk" onClick={() => setAllBench(!allBench)} aria-expanded={allBench} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: 46, boxShadow: 'inset 0 1px 0 var(--line2)', fontSize: 14 }}>{allBench ? 'Show fewer' : `Show all ${benchRows.length}`}</button>}
              </div>
            </div>
          </div>
        </section>
      )}

      {runs.length > 0 && (
        <section aria-labelledby="recent-h" style={{ width: '100%', maxWidth: 1180, margin: '0 auto', padding: '120px 24px 0', flex: 'none' }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, marginBottom: 20 }}>
            <h2 id="recent-h" style={{ margin: 0, fontSize: 28, fontWeight: 600, letterSpacing: '-0.035em' }}>Recent checks</h2>
            <a href="#/history" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 500, textDecoration: 'none' }}>See all {ARROW}</a>
          </div>
          <div style={{ borderRadius: 18, background: '#FFFFFF', boxShadow: 'var(--sh)', overflow: 'hidden' }}>
            {runs.slice(0, 3).map(r => <RecentRow key={r.id} r={r} />)}
          </div>
        </section>
      )}

      <section style={{ width: '100%', maxWidth: 1180, margin: '0 auto', padding: '120px 24px 80px', flex: 'none' }}>
        <div className="tex" style={{ borderRadius: 28, padding: '88px 32px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 22, boxShadow: '0 0 0 1px rgba(10,10,10,.05)' }}>
          <h2 style={{ margin: 0, fontSize: 'clamp(32px, 4vw, 48px)', lineHeight: 1.05, fontWeight: 600, letterSpacing: '-0.045em', maxWidth: 640 }}>Check your next pack in under a minute.</h2>
          <button className="btn btn-lg wbtn" onClick={toUpload}>Check an artwork {ARROW}</button>
        </div>
      </section>
      <footer style={{ marginTop: 'auto', padding: '28px 24px', boxShadow: 'inset 0 1px 0 var(--line)', display: 'flex', justifyContent: 'center', flex: 'none' }}>
        <div style={{ width: '100%', maxWidth: 1132, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, fontSize: 13, color: 'var(--text3)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--text2)', fontWeight: 500 }}>Greenlit</span>
          <span>Packaging artwork checks for US FDA and India FSSAI</span>
        </div>
      </footer>
    </div>
  )
}
