import { useEffect, useState } from 'react'
import { ArrowLeft, Printer } from 'lucide-react'
import { api, img, type Report } from './api'
import { Logo } from './App'
import { Button, STATUS, SeverityTag, VERDICT, cx } from './ui'

export default function ReportView({ id }: { id: string }) {
  const [r, setR] = useState<Report | null>(null)
  useEffect(() => { api.run(id).then(setR) }, [id])
  if (!r) return <div className="p-10 text-sm text-slate-500">Loading report…</div>
  const V = VERDICT[r.summary.verdict]
  const groups = (['fail', 'review', 'unverified', 'pass'] as const).map(s => [s, r.findings.filter(f => f.status === s)] as const)
  return (
    <div className="min-h-full bg-slate-100 py-8 print:bg-surface print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[860px] justify-between">
        <a href={`#/run/${id}`}><Button size="sm"><ArrowLeft className="h-3.5 w-3.5" />Back to workspace</Button></a>
        <Button size="sm" variant="primary" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" />Print / save as PDF</Button>
      </div>
      <article className="mx-auto max-w-[860px] bg-surface p-10 shadow-sm print:max-w-none print:p-0 print:shadow-none">
        <header className="flex items-start justify-between border-b border-slate-200 pb-5">
          <Logo />
          <div className="text-right text-xs text-slate-500"><div>Compliance report</div><div>{new Date(r.created).toLocaleString()}</div><div className="font-mono">Run {r.id}</div></div>
        </header>
        <div className={cx('mt-6 rounded-xl bg-gradient-to-br p-5 text-white', V.tone)}>
          <div className="text-xs font-medium uppercase tracking-wider text-white/80">Launch verdict</div>
          <div className="text-2xl font-light">{V.title}</div>
          <div className="mt-1 text-sm text-white/90">{r.files.pdf} checked against {r.files.xlsx} and {r.rulebooks.map(b => b.name).join(' + ')}</div>
        </div>
        <div className="mt-4 grid grid-cols-4 gap-3">
          {(['fail', 'review', 'unverified', 'pass'] as const).map(s => (
            <div key={s} className={cx('rounded-lg p-3', STATUS[s].bg)}><div className={cx('text-2xl font-semibold', STATUS[s].text)}>{r.summary.counts[s]}</div><div className="text-xs text-slate-600">{STATUS[s].label}</div></div>
          ))}
        </div>
        <img src={img(r.id, { dpi: 90 })} className="mt-6 w-full rounded-lg ring-1 ring-slate-200" alt="Artwork" />
        {groups.filter(([, fs]) => fs.length).map(([s, fs]) => (
          <section key={s} className="mt-8">
            <h2 className={cx('mb-3 text-sm font-semibold uppercase tracking-wider', STATUS[s].text)}>{STATUS[s].label} ({fs.length})</h2>
            <table className="w-full text-left text-xs">
              <thead className="text-xs uppercase tracking-wider text-slate-500"><tr><th className="pb-1.5 pr-2">Rule</th><th className="pr-2">Finding</th><th className="pr-2">Where</th><th>Source</th></tr></thead>
              <tbody>{fs.map(f => (
                <tr key={f.rule_id} className="break-inside-avoid border-t border-slate-100 align-top">
                  <td className="w-[180px] py-2 pr-2"><div className="font-medium text-slate-900">{f.title}</div><div className="mt-0.5 flex items-center gap-1"><SeverityTag severity={f.severity} /><span className="font-mono text-xs text-slate-400">{f.rule_id}</span></div></td>
                  <td className="py-2 pr-2 text-slate-700">{f.message}{f.status !== 'pass' && f.fix?.suggestion && <div className="mt-1 text-slate-500"><b>Fix:</b> {f.fix.suggestion}</div>}{f.review && <div className="mt-1 text-xs text-link">Reviewer: {f.review.verdict.replace('_', ' ')}{f.review.note && ` · ${f.review.note}`}</div>}</td>
                  <td className="w-[110px] py-2 pr-2 text-slate-500">{[...new Set(f.evidence.map(e => e.panel).filter(Boolean))].join(', ') || '—'}</td>
                  <td className="w-[150px] py-2 text-xs text-slate-500">{f.source.doc}{f.source.clause && ` · ${f.source.clause}`}<div>{f.method === 'ai' ? 'AI (2 passes)' : 'Code check'}</div></td>
                </tr>))}</tbody>
            </table>
          </section>
        ))}
        <footer className="mt-10 border-t border-slate-200 pt-4 text-xs text-slate-400">Code checks are deterministic measurements on the PDF. AI checks are advisory and never fail an artwork on their own. Final release decisions are made by a person.</footer>
      </article>
    </div>
  )
}
