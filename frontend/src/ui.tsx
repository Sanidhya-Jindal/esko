import { AlertOctagon, AlertTriangle, CheckCircle2, CircleHelp, Cpu, Loader2, Sparkles } from 'lucide-react'
import type { ReactNode, ButtonHTMLAttributes } from 'react'
import type { Finding, Severity, Status, Summary } from './api'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export const STATUS: Record<Status, { label: string; short: string; text: string; bg: string; ring: string; dot: string; hex: string; Icon: any }> = {
  fail: { label: 'Must fix', short: 'Fail', text: 'text-rose-700', bg: 'bg-rose-50', ring: 'ring-rose-200', dot: 'bg-rose-500', hex: '#B23A28', Icon: AlertOctagon },
  review: { label: 'Needs review', short: 'Review', text: 'text-amber-700', bg: 'bg-amber-50', ring: 'ring-amber-200', dot: 'bg-amber-500', hex: '#A9791B', Icon: AlertTriangle },
  unverified: { label: "Can't verify", short: 'Unverified', text: 'text-sky-700', bg: 'bg-sky-50', ring: 'ring-sky-200', dot: 'bg-sky-500', hex: '#6B5CA5', Icon: CircleHelp },
  pass: { label: 'Passed', short: 'Pass', text: 'text-emerald-700', bg: 'bg-emerald-50', ring: 'ring-emerald-200', dot: 'bg-emerald-500', hex: '#1F7A5C', Icon: CheckCircle2 },
  pending: { label: 'Running', short: 'Running', text: 'text-slate-500', bg: 'bg-slate-50', ring: 'ring-slate-200', dot: 'bg-slate-400', hex: '#948C7C', Icon: Loader2 },
}

export const VERDICT = {
  NOT_READY: { hex: '#C2604E', text: 'text-rose-700', title: 'Not ready to launch', tone: 'from-rose-600 to-rose-500', soft: 'bg-rose-50 text-rose-700 ring-rose-200', Icon: AlertOctagon },
  NEEDS_REVIEW: { hex: '#D5B160', text: 'text-amber-700', title: 'Ready after review', tone: 'from-amber-700 to-amber-600', soft: 'bg-amber-50 text-amber-700 ring-amber-200', Icon: AlertTriangle },
  READY: { hex: '#6FB095', text: 'text-emerald-700', title: 'Ready to launch', tone: 'from-emerald-600 to-emerald-500', soft: 'bg-emerald-50 text-emerald-700 ring-emerald-200', Icon: CheckCircle2 },
} as const

export function StatusPill({ status, size = 'sm' }: { status: Status; size?: 'sm' | 'md' }) {
  const s = STATUS[status]
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full font-medium ring-1 ring-inset', s.bg, s.text, s.ring,
      size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs')}>
      <s.Icon className={cx(size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5', status === 'pending' && 'animate-spin')} />
      {s.label}
    </span>
  )
}

const SEV: Record<Severity, string> = {
  critical: 'bg-rose-600 text-white ring-1 ring-inset ring-rose-400/40',
  major: 'bg-slate-300 text-slate-900',
  minor: 'bg-slate-200 text-slate-700',
}
export function SeverityTag({ severity }: { severity: Severity }) {
  return <span className={cx('rounded-full px-2 py-px text-xs font-medium capitalize', SEV[severity])}>{severity}</span>
}

export function MethodTag({ f }: { f: Finding }) {
  return f.method === 'ai' ? (
    <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-px text-xs font-medium text-violet-700 ring-1 ring-inset ring-violet-200" title="Checked by AI: two independent passes must agree, and AI can never fail an artwork on its own">
      <Sparkles className="h-3 w-3" /> AI × 2
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-px text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-200" title="Deterministic code check on the PDF itself: text, geometry, arithmetic">
      <Cpu className="h-3 w-3" /> Code
    </span>
  )
}

export function Button({ variant = 'secondary', size = 'md', className, children, loading, ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  const v = {
    primary: 'bg-brand-600 text-on-brand hover:bg-brand-700 shadow-[0_8px_24px_-8px] shadow-brand-600/60 disabled:bg-slate-100 disabled:text-slate-500 disabled:shadow-none',
    secondary: 'bg-slate-50 text-slate-800 ring-1 ring-inset ring-slate-200 hover:bg-slate-100 hover:ring-slate-300 disabled:opacity-50',
    ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50',
    danger: 'bg-surface text-rose-700 ring-1 ring-inset ring-rose-200 hover:bg-rose-50 disabled:opacity-50',
    success: 'bg-surface text-emerald-700 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-50 disabled:opacity-50',
  }[variant]
  const s = { sm: 'h-7 px-3 text-xs gap-1.5', md: 'h-9 px-4 text-sm gap-2', lg: 'h-12 px-6 text-base gap-2' }[size]
  return (
    <button {...p} disabled={p.disabled || loading}
      className={cx('inline-flex items-center justify-center rounded-full font-medium transition-all duration-300 ease-[cubic-bezier(.16,1,.3,1)] active:scale-[.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral focus-visible:ring-offset-1 disabled:cursor-not-allowed', v, s, className)}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-slate-200 bg-surface px-1 font-mono text-xs text-slate-500 shadow-[0_1px_0_var(--color-slate-200)]">{children}</kbd>
}

export function Section({ title, icon, children, right }: { title: string; icon?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="border-t border-slate-100 px-5 py-4">
      <div className="mb-2.5 flex items-center justify-between">
        <h4 className="flex items-center gap-1.5 text-[13px] font-medium text-slate-500">{icon}{title}</h4>
        {right}
      </div>
      {children}
    </section>
  )
}

/** Verdict after reviewer decisions: false alarms / accepted risks no longer block. */
export function adjusted(findings: Finding[], reviews: Record<string, string>): Summary['verdict'] {
  const live = findings.filter(f => !['false_alarm', 'accepted_risk'].includes(reviews[f.rule_id] ?? ''))
  if (live.some(f => f.status === 'fail')) return 'NOT_READY'
  if (live.some(f => f.status === 'review' || f.status === 'unverified' || f.status === 'pending')) return 'NEEDS_REVIEW'
  return 'READY'
}

export const ago = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString()
}

/** Background: blueprint grid with light travelling along its lines, plus soft sage glows. */
const LINES: ['x' | 'y', number, number, number][] = [['x', 1, 4, -1], ['x', 2, 5.5, -3], ['x', 4, 3.5, -2], ['x', 5, 6, -5], ['x', 7, 4.5, -1.5], ['x', 8, 5, -4],
  ['y', 2, 3.5, -2], ['y', 3, 5, -0.5], ['y', 6, 4, -3], ['y', 8, 6, -1], ['y', 10, 3.8, -2.5], ['y', 12, 5.2, -4], ['y', 14, 4.4, -1.2]]
export function Atmos({ cell = 96, lines = true }: { cell?: number; lines?: boolean }) {
  return (
    <div className="atmos" aria-hidden>
      <div className="blob" style={{ width: 520, height: 520, left: '-8%', top: '8%', background: '#C9D4AE' }} />
      <div className="blob" style={{ width: 460, height: 460, right: '-6%', top: '38%', background: '#D8DECB' }} />
      <div className="grid" style={{ '--cell': `${cell}px` } as any} />
      {lines && LINES.map(([ax, k, d, delay]) => (
        <span key={ax + k} className={ax === 'x' ? 'tx' : 'ty'} style={{ '--p': `${k * cell}px`, '--d': `${d}s`, '--delay': `${delay}s` } as any} />
      ))}
    </div>
  )
}

/** Floating glass bubbles: purely decorative depth around a focal element. */
export function Bubbles({ items }: { items: [string, string, number, number][] }) {
  return <>{items.map(([left, top, s, d], i) => (
    <span key={i} aria-hidden className="bubble" style={{ left, top, '--s': `${s}px`, '--d': `${d}s`, '--delay': `${-i * 1.3}s` } as any} />
  ))}</>
}
