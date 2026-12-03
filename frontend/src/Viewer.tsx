import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Eye, EyeOff, Layers, Maximize, Minus, PenLine, Plus, ScanEye } from 'lucide-react'
import { img, type Block, type Box, type Finding, type Report } from './api'
import { STATUS, cx } from './ui'

export interface ViewerHandle { focus: (b: Box | null) => void }

interface Props {
  report: Report
  findings: Finding[]
  selected: string | null
  onSelect: (ruleId: string) => void
  focusBox: { box: Box | null; n: number }
  which: 'original' | 'fixed'
  extraTop?: React.ReactNode
  highlight?: { box: Box; label: string }[]
  edit?: { on: boolean; toggle: () => void; blocks: Block[]; active: Block | null; onPick: (b: Block) => void; popover?: React.ReactNode }
}

export default function Viewer({ report, findings, selected, onSelect, focusBox, which, extraTop, highlight, edit }: Props) {
  const W = report.artwork.width, H = report.artwork.height
  const wrap = useRef<HTMLDivElement>(null)
  const [v, setV] = useState({ z: 0.5, x: 0, y: 0 })
  const [anim, setAnim] = useState(false)
  const [dieline, setDieline] = useState(true)
  const [allBoxes, setAllBoxes] = useState(true)
  const [xray, setXray] = useState(false)
  const [layers, setLayers] = useState<'print' | 'all'>('print')
  const [tile, setTile] = useState<{ box: Box; url: string } | null>(null)
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null)

  const size = () => {
    const r = wrap.current?.getBoundingClientRect()
    return { cw: r?.width ?? 800, ch: r?.height ?? 600 }
  }
  const animate = () => { setAnim(true); window.setTimeout(() => setAnim(false), 420) }

  const fit = useCallback((animated = true) => {
    const { cw, ch } = size()
    const z = Math.min(cw / W, ch / H) * 0.94
    if (animated) animate()
    setV({ z, x: (cw - W * z) / 2, y: (ch - H * z) / 2 })
  }, [W, H])

  const lastFocus = useRef<Box | null>(null)
  const focus = useCallback((b: Box | null) => {
    lastFocus.current = b
    if (!b) return fit()
    const { cw, ch } = size()
    const bw = Math.max(b[2] - b[0], 20), bh = Math.max(b[3] - b[1], 14)
    const fitZ = Math.min(cw / W, ch / H) * 0.94
    const z = Math.max(fitZ, Math.min(cw / (bw * 1.9), ch / (bh * 2.4), 4.5))
    const cx_ = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2
    animate()
    setV({ z, x: cw / 2 - cx_ * z, y: ch / 2 - cy * z })
  }, [fit, W, H])

  useLayoutEffect(() => { fit(false) }, [fit])
  useEffect(() => { if (focusBox.n) focus(focusBox.box) }, [focusBox, focus])
  useEffect(() => {   // keep the same thing in view when the side panels open or close
    let t = 0
    const ro = new ResizeObserver(() => { window.clearTimeout(t); t = window.setTimeout(() => focus(lastFocus.current), 60) })
    if (wrap.current) ro.observe(wrap.current)
    return () => { ro.disconnect(); window.clearTimeout(t) }
  }, [focus])

  // sharp tile for the visible area when zoomed in
  useEffect(() => {
    const dpr = window.devicePixelRatio || 1
    if (v.z * dpr < 1.6) { setTile(null); return }   // base image is 150 dpi = 2.08 px per pt
    const t = window.setTimeout(() => {
      const { cw, ch } = size()
      const b: Box = [Math.max(0, -v.x / v.z), Math.max(0, -v.y / v.z), Math.min(W, (cw - v.x) / v.z), Math.min(H, (ch - v.y) / v.z)]
      const w = b[2] - b[0], h = b[3] - b[1]
      const box: Box = [Math.max(0, b[0] - w * 0.15), Math.max(0, b[1] - h * 0.15), Math.min(W, b[2] + w * 0.15), Math.min(H, b[3] + h * 0.15)]
      const dpi = Math.min(600, Math.max(150, Math.round((v.z * 72 * dpr) / 50) * 50))
      const url = img(report.id, { dpi, which, layers, clip: box })
      const im = new Image()
      im.onload = () => setTile({ box, url })
      im.src = url
    }, 280)
    return () => window.clearTimeout(t)
  }, [v, which, layers, report.id, W, H])
  useEffect(() => { setTile(null) }, [which, layers])

  const onWheel = (e: React.WheelEvent) => {
    const r = wrap.current!.getBoundingClientRect()
    const mx = e.clientX - r.left, my = e.clientY - r.top
    const zoomGesture = e.ctrlKey || e.metaKey || (Math.abs(e.deltaY) >= 40 && e.deltaX === 0)
    if (!zoomGesture) { setV(s => ({ ...s, x: s.x - e.deltaX, y: s.y - e.deltaY })); return }
    const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018))
    setV(s => {
      const z = Math.min(8, Math.max(0.15, s.z * k))
      return { z, x: mx - ((mx - s.x) * z) / s.z, y: my - ((my - s.y) * z) / s.z }
    })
  }
  const zoomBy = (k: number) => {
    const { cw, ch } = size()
    animate()
    setV(s => { const z = Math.min(8, Math.max(0.15, s.z * k)); return { z, x: cw / 2 - ((cw / 2 - s.x) * z) / s.z, y: ch / 2 - ((ch / 2 - s.y) * z) / s.z } })
  }

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea')) return
      if (e.key === '0' || e.key === 'f') fit()
      if (e.key === '=' || e.key === '+') zoomBy(1.25)
      if (e.key === '-') zoomBy(0.8)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  const sel = findings.find(f => f.rule_id === selected)
  const editing = !!edit?.on
  const shown = (allBoxes && !editing ? findings.filter(f => f.status !== 'pass' && f.status !== 'pending') : []).filter(f => f.rule_id !== selected)
  const bw = 1.6 / v.z
  const fs = 11 / v.z

  return (
    <div ref={wrap} className="checker relative h-full w-full touch-none overflow-hidden bg-slate-100 select-none"
      onWheel={onWheel}
      onPointerDown={e => { drag.current = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y, moved: false } }}
      onPointerMove={e => {
        const d = drag.current
        if (!d || e.buttons !== 1) return
        const dx = e.clientX - d.x, dy = e.clientY - d.y
        if (Math.abs(dx) + Math.abs(dy) > 4) { d.moved = true; (e.currentTarget as HTMLElement).style.cursor = 'grabbing' }
        if (d.moved) setV(s => ({ ...s, x: d.vx + dx, y: d.vy + dy }))
      }}
      onPointerUp={e => { (e.currentTarget as HTMLElement).style.cursor = ''; window.setTimeout(() => { drag.current = null }, 0) }}
      onClickCapture={e => { if (drag.current?.moved) { e.stopPropagation(); e.preventDefault() } }}>
      <div className="absolute left-0 top-0 origin-top-left will-change-transform"
        style={{ width: W, height: H, transform: `translate(${v.x}px,${v.y}px) scale(${v.z})`, transition: anim ? 'transform .4s cubic-bezier(.2,.7,.2,1)' : 'none' }}>
        <img src={img(report.id, { dpi: 150, which, layers })} draggable={false} className="absolute inset-0 h-full w-full bg-surface shadow-[0_8px_40px_rgba(20,33,61,.18)]" alt="Artwork" />
        {tile && <img src={tile.url} draggable={false} alt="" className="absolute"
          style={{ left: tile.box[0], top: tile.box[1], width: tile.box[2] - tile.box[0], height: tile.box[3] - tile.box[1] }} />}

        {dieline && report.artwork.panels.map(p => (
          <div key={p.name} className="pointer-events-none absolute" style={{ left: p.rect[0], top: p.rect[1], width: p.rect[2] - p.rect[0], height: p.rect[3] - p.rect[1], outline: `${bw}px dashed rgba(59,66,87,.5)` }}>
            <span className="absolute left-0 top-0 whitespace-nowrap rounded-br bg-ink/85 font-medium text-white" style={{ fontSize: fs, padding: `${1 / v.z}px ${5 / v.z}px` }}>
              {p.name}{p.name === report.artwork.info_panel ? ' · info panel' : ''}
            </span>
          </div>
        ))}

        {xray && report.artwork.hidden.map((h, i) => (
          <div key={i} title={`Hidden: ${h.text}`} className="absolute"
            style={{ left: h.bbox[0], top: h.bbox[1], width: h.bbox[2] - h.bbox[0], height: h.bbox[3] - h.bbox[1], background: 'repeating-linear-gradient(45deg,rgba(192,38,211,.35) 0 3px,rgba(192,38,211,.12) 3px 6px)', outline: `${bw}px solid #c026d3` }}>
            {i === 0 && <span className="absolute bottom-full left-0 mb-0.5 whitespace-nowrap rounded bg-fuchsia-600 font-medium text-white" style={{ fontSize: fs, padding: `${1 / v.z}px ${5 / v.z}px` }}>Hidden text under artwork</span>}
          </div>
        ))}

        {shown.map(f => f.evidence.map((e, i) => (
          <button key={f.rule_id + i} onClick={() => onSelect(f.rule_id)} title={`${f.title}: ${f.message}`}
            className="absolute rounded-[1px] transition-opacity hover:opacity-100"
            style={{ left: e.bbox[0], top: e.bbox[1], width: e.bbox[2] - e.bbox[0], height: e.bbox[3] - e.bbox[1], opacity: sel ? 0.45 : 0.85,
              outline: `${bw}px solid ${STATUS[f.status].hex}`, background: `${STATUS[f.status].hex}14` }} />
        )))}

        {highlight?.map((h, i) => (
          <div key={'h' + i} className="pointer-events-none absolute" style={{ left: h.box[0], top: h.box[1], width: h.box[2] - h.box[0], height: h.box[3] - h.box[1], outline: `${2.2 / v.z}px solid #2E3D28`, boxShadow: `0 0 0 ${3.4 / v.z}px rgba(255,253,248,.9)`, background: 'rgba(20,33,61,.08)' }}>
            <span className="absolute bottom-full left-0 whitespace-nowrap rounded bg-olive font-medium text-on-brand" style={{ fontSize: fs, padding: `${1 / v.z}px ${5 / v.z}px`, marginBottom: 2 / v.z }}>{h.label}</span>
          </div>
        ))}

        {sel && sel.evidence.map((e, i) => (
          <div key={'s' + i} title={e.label ? `${e.label}${e.text ? ': ' + e.text : ''}` : undefined} className={cx('absolute pop', editing && 'pointer-events-none')} style={{ left: e.bbox[0], top: e.bbox[1], width: e.bbox[2] - e.bbox[0], height: e.bbox[3] - e.bbox[1],
            outline: `${2.4 / v.z}px solid ${STATUS[sel.status].hex}`, boxShadow: `0 0 0 ${5 / v.z}px ${STATUS[sel.status].hex}30`, background: `${STATUS[sel.status].hex}18` }}>
            {e.label && sel.evidence.length <= 3 && v.z > 0.9 && (
              <span className="absolute bottom-full left-0 max-w-[60ch] truncate whitespace-nowrap rounded font-medium text-white shadow"
                style={{ background: STATUS[sel.status].hex, fontSize: fs, padding: `${1 / v.z}px ${5 / v.z}px`, marginBottom: 3 / v.z }}>
                {e.label}{e.text && e.label !== e.text ? `: ${e.text.slice(0, 40)}` : ''}
              </span>
            )}
          </div>
        ))}
        {editing && edit!.blocks.map(b => {
          const on = edit!.active?.runs[0] === b.runs[0]
          return (
            <button key={b.runs[0]} onClick={() => b.editable && edit!.onPick(b)} title={b.editable ? (b.edited_text ? 'Edited · click to change again' : 'Click to edit this text') : b.why_not ?? ''}
              className={cx('absolute rounded-[1px] transition-colors', b.editable ? 'cursor-text hover:bg-brand-500/10' : 'cursor-not-allowed')}
              style={{ left: b.bbox[0] - 1.5, top: b.bbox[1] - 1.5, width: b.bbox[2] - b.bbox[0] + 3, height: b.bbox[3] - b.bbox[1] + 3,
                outline: on ? `${2.2 / v.z}px solid #2E3D28` : `${1 / v.z}px dashed ${b.edited_text ? 'rgba(55,125,77,.85)' : b.editable ? 'rgba(20,33,61,.6)' : 'rgba(104,100,89,.3)'}`,
                background: on ? 'rgba(20,33,61,.08)' : b.edited_text ? 'rgba(55,125,77,.08)' : undefined }} />
          )
        })}
      </div>

      {editing && edit!.active && edit!.popover && (() => {
        const b = edit!.active!.bbox, { cw, ch } = size(), PW = 400
        const left = Math.max(12, Math.min(cw - PW - 12, v.x + b[0] * v.z))
        const below = v.y + b[3] * v.z + 10
        const top = below + 250 < ch ? below : Math.max(12, v.y + b[1] * v.z - 260)
        return <div className="absolute z-20" style={{ left, top, width: PW }} onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>{edit!.popover}</div>
      })()}

      {editing && !edit!.active && (
        <div className={cx('pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink/85 px-3 py-1.5 text-xs font-medium text-white shadow-lg', extraTop ? 'top-12' : 'top-3')}>
          Click any text to edit it in its original font. Every rule is re-checked after the edit.
        </div>
      )}

      {extraTop && <div className="absolute left-3 top-3 z-10">{extraTop}</div>}

      <div className="no-print absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-slate-200 bg-surface/95 p-1 shadow-lg shadow-slate-900/10 backdrop-blur">
        <TB onClick={() => zoomBy(0.8)} title="Zoom out (-)"><Minus className="h-4 w-4" /></TB>
        <span className="w-12 text-center font-mono text-xs text-slate-600">{Math.round(v.z * 100)}%</span>
        <TB onClick={() => zoomBy(1.25)} title="Zoom in (+)"><Plus className="h-4 w-4" /></TB>
        <TB onClick={() => fit()} title="Fit to screen (0)"><Maximize className="h-4 w-4" /></TB>
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <TB on={dieline} onClick={() => setDieline(!dieline)} title="Show dieline panels"><Layers className="h-4 w-4" /><span className="text-xs">Panels</span></TB>
        <TB on={allBoxes} onClick={() => setAllBoxes(!allBoxes)} title="Show every issue on the artwork">{allBoxes ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}<span className="text-xs">All issues</span></TB>
        <TB on={xray} onClick={() => setXray(!xray)} title="X-ray: reveal text hidden under other artwork"><ScanEye className="h-4 w-4" /><span className="text-xs">X-ray</span>
          {report.artwork.hidden.length > 0 && <span className="rounded-full bg-fuchsia-100 px-1.5 text-xs font-semibold text-fuchsia-700">{report.artwork.hidden.length}</span>}
        </TB>
        <TB on={layers === 'all'} onClick={() => setLayers(layers === 'all' ? 'print' : 'all')} title="Include non-printing layers (cut, crease, dimensions)"><span className="text-xs">Tech layers</span></TB>
        {edit && <>
          <span className="mx-1 h-5 w-px bg-slate-200" />
          <TB on={edit.on} onClick={edit.toggle} title="Edit text on the artwork (E)"><PenLine className="h-4 w-4" /><span className="text-xs">Edit text</span></TB>
        </>}
      </div>
    </div>
  )
}

function TB({ on, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return <button {...p} className={cx('flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900',
    on && 'bg-brand-50 text-link hover:bg-brand-100 hover:text-link')}>{children}</button>
}
