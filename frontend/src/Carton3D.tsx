import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Box as BoxIcon, Loader2 } from 'lucide-react'
import { img, type Box, type Finding, type Report } from './api'
import { cx } from './ui'

const S = 1 / 100                        // 100 pt = 1 scene unit
const ease = (x: number) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x) }
const near = (a: number, b: number) => Math.abs(a - b) < 12

type Part = { name: string; r: Box; kind: 'main' | 'top' | 'bottom'; mesh?: THREE.Mesh; pivot?: THREE.Group }
type Pin = { f: Finding; n: number; part: Part; local: THREE.Vector3; el?: HTMLButtonElement | null }

/** The dieline as a hinge tree: the main panels in one row, each flap hinged to the panel it touches. */
function layout(report: Report): Part[] | null {
  const ps = report.artwork.panels
  const pdp = ps.find(p => p.name === report.artwork.pdp)
  if (!pdp) return null
  const [, y0, , y1] = pdp.rect
  const main = ps.filter(p => near(p.rect[1], y0) && near(p.rect[3], y1)).sort((a, b) => a.rect[0] - b.rect[0])
  if (main.length < 4) return null
  const flaps = ps.filter(p => !main.includes(p)).map(p => ({
    name: p.name, r: p.rect, kind: (near(p.rect[3], y0) ? 'top' : near(p.rect[1], y1) ? 'bottom' : null) as Part['kind'] | null,
  })).filter((p): p is Part => !!p.kind)
  return [...main.map(p => ({ name: p.name, r: p.rect, kind: 'main' as const })), ...flaps]
}

function host(parts: Part[], flap: Part) {   // the main panel a flap shares the longest edge with
  const main = parts.filter(p => p.kind === 'main')
  const ov = (p: Part) => Math.min(p.r[2], flap.r[2]) - Math.max(p.r[0], flap.r[0])
  return main.reduce((a, b) => (ov(b) > ov(a) ? b : a))
}

// page point -> point in the part's own frame (origin at its hinge corner, y up)
const toLocal = (p: Part, x: number, y: number) => p.kind === 'bottom'
  ? new THREE.Vector3((x - p.r[0]) * S, (p.r[1] - y) * S, 0.004)
  : new THREE.Vector3((x - p.r[0]) * S, (p.r[3] - y) * S, 0.004)

const inside = (r: Box, x: number, y: number) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]

export default function Carton3D({ report, findings, selected, onSelect, which }: {
  report: Report; findings: Finding[]; selected: string | null; onSelect: (rule: string) => void; which: 'original' | 'fixed'
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const target = useRef(1)
  const [folded, setFolded] = useState(true)
  const [ready, setReady] = useState(false)
  const parts = useRef<Part[] | null>(null)
  if (!parts.current) parts.current = layout(report)

  // one pin per open finding, at the centre of its first evidence box that sits on a panel
  const pins = useRef<Pin[]>([])
  pins.current = []
  findings.filter(f => f.status !== 'pass' && f.status !== 'pending').forEach(f => {
    for (const e of f.evidence) {
      const x = (e.bbox[0] + e.bbox[2]) / 2, y = (e.bbox[1] + e.bbox[3]) / 2
      const part = parts.current?.find(p => inside(p.r, x, y))
      if (part) { pins.current.push({ f, n: pins.current.length + 1, part, local: toLocal(part, x, y) }); break }
    }
  })

  useEffect(() => {
    const el = wrap.current, P = parts.current
    if (!el || !P) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    el.prepend(renderer.domElement)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.autoRotate = true
    controls.autoRotateSpeed = 0.8
    controls.minDistance = 4; controls.maxDistance = 45
    controls.addEventListener('start', () => { controls.autoRotate = false })
    scene.add(new THREE.HemisphereLight(0xffffff, 0xa9b887, 2.2))
    const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(4, 8, 6); scene.add(sun)

    let loaded = false   // the fold starts once the artwork texture is in
    const tex = new THREE.TextureLoader().load(img(report.id, { dpi: 150, which }), () => { loaded = true; setReady(true) })
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy()
    const W = report.artwork.width, H = report.artwork.height
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75, side: THREE.FrontSide })
    const board = new THREE.MeshStandardMaterial({ color: 0xd9ccb4, roughness: 0.95, side: THREE.BackSide })
    const disposables: { dispose: () => void }[] = [tex, face, board]

    const panel = (p: Part) => {
      const [x0, y0, x1, y1] = p.r, w = (x1 - x0) * S, h = (y1 - y0) * S
      const g = new THREE.PlaneGeometry(w, h)
      g.translate(w / 2, p.kind === 'bottom' ? -h / 2 : h / 2, 0)
      const uv = g.attributes.uv as THREE.BufferAttribute   // TL, TR, BL, BR
      const u0 = x0 / W, u1 = x1 / W, vt = 1 - y0 / H, vb = 1 - y1 / H
      uv.setXY(0, u0, vt); uv.setXY(1, u1, vt); uv.setXY(2, u0, vb); uv.setXY(3, u1, vb)
      const m = new THREE.Mesh(g, face)
      m.add(new THREE.Mesh(g, board))
      disposables.push(g)
      return m
    }

    // hinge tree: main panels chained left to right, flaps hinged on their host panel
    const root = new THREE.Group(); scene.add(root)
    const main = P.filter(p => p.kind === 'main')
    let parent: THREE.Object3D = root, prevW = 0
    main.forEach((p, i) => {
      const pivot = new THREE.Group()
      pivot.position.x = i ? prevW : 0
      parent.add(pivot)
      p.pivot = pivot; p.mesh = panel(p); pivot.add(p.mesh)
      parent = pivot; prevW = (p.r[2] - p.r[0]) * S
    })
    const pdpName = report.artwork.pdp, pdp = P.find(p => p.name === pdpName)!, pdpW = pdp.r[2] - pdp.r[0]
    P.filter(p => p.kind !== 'main').forEach(f => {
      const h = host(P, f), pivot = new THREE.Group()
      pivot.position.set((f.r[0] - h.r[0]) * S, f.kind === 'top' ? (h.r[3] - h.r[1]) * S : 0, 0)
      h.pivot!.add(pivot)
      f.pivot = pivot; f.mesh = panel(f); pivot.add(f.mesh)
      // stack the folded flaps: the one on the front panel outermost, side dust flaps innermost
      const rank = h.name === pdpName ? 0 : near(f.r[2] - f.r[0], pdpW) ? 1 : 2
      f.mesh.position.z = -0.008 * rank
    })

    const Wd = (main[0].r[2] - main[0].r[0]) * S, D = (main[1].r[2] - main[1].r[0]) * S
    const Ht = (main[0].r[3] - main[0].r[1]) * S
    const total = main.reduce((s, p) => s + (p.r[2] - p.r[0]) * S, 0)
    // while folding, the camera swings from head-on (flat dieline) round to the front panel and info panel
    const fit = (w: number, h: number) => 1.15 * Math.max(w / 2 / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect), h / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
    const shoot = (k: number) => {
      const az = THREE.MathUtils.lerp(0, Math.PI + 0.55, k), el = THREE.MathUtils.lerp(0.06, 0.34, k)
      const d = THREE.MathUtils.lerp(fit(total, Ht + 2 * D), fit(Math.hypot(Wd, D), Ht + D) + D, k)
      camera.position.set(Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d)
    }

    let t = 0, raf = 0
    const clock = new THREE.Clock()
    const ray = new THREE.Raycaster(), v = new THREE.Vector3(), meshes = P.map(p => p.mesh!)
    const frame = () => {
      raf = requestAnimationFrame(frame)
      const moving = loaded && t !== target.current
      const dt = Math.min(0.1, clock.getDelta())   // time-based, so slow machines fold at the same speed
      if (moving) t += (target.current - t) * (1 - Math.exp(-2.8 * dt))
      if (Math.abs(target.current - t) < 0.001) t = target.current
      const tp = ease(t / 0.65), tf = ease((t - 0.45) / 0.55)
      if (moving || !loaded) shoot(tp)
      main.forEach((p, i) => { if (i) p.pivot!.rotation.y = (Math.PI / 2) * tp })
      P.forEach(p => {
        if (p.kind === 'top') p.pivot!.rotation.x = -(Math.PI / 2) * tf
        if (p.kind === 'bottom') p.pivot!.rotation.x = (Math.PI / 2) * tf
      })
      root.position.set(-THREE.MathUtils.lerp(total / 2, Wd / 2, tp), -Ht / 2, THREE.MathUtils.lerp(0, D / 2, tp))
      controls.update()
      renderer.render(scene, camera)
      // pins follow their panel; hidden when another surface is in front of them
      const { clientWidth: cw, clientHeight: ch } = el
      for (const pin of pins.current) {
        if (!pin.el || !pin.part.mesh) continue
        v.copy(pin.local); pin.part.mesh.localToWorld(v)
        const dist = v.distanceTo(camera.position)
        ray.set(camera.position, v.clone().sub(camera.position).normalize())
        const hit = ray.intersectObjects(meshes, true)[0]
        const seen = !!hit && (hit.object === pin.part.mesh || hit.distance > dist - 0.03)
        v.project(camera)
        pin.el.style.transform = `translate(${(v.x + 1) / 2 * cw}px, ${(1 - v.y) / 2 * ch}px) translate(-50%, -50%)`
        pin.el.style.opacity = seen ? '1' : '0'
        pin.el.style.pointerEvents = seen ? 'auto' : 'none'
      }
    }
    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el
      renderer.setSize(w, h); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(resize); ro.observe(el); resize()
    frame()
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); controls.dispose()
      disposables.forEach(d => d.dispose()); renderer.dispose(); renderer.domElement.remove()
    }
  }, [report.id, which])   // eslint-disable-line react-hooks/exhaustive-deps -- geometry comes from the dieline, which never changes

  if (!parts.current) return (
    <div className="grid h-full place-items-center text-sm text-slate-500">The 3D view needs a dieline with a front panel and four side panels.</div>
  )
  const fold = (on: boolean) => { target.current = on ? 1 : 0; setFolded(on) }
  return (
    <div ref={wrap} className="relative h-full w-full overflow-hidden bg-[radial-gradient(ellipse_at_center,#F5F6EF_0%,#DFE3D2_75%)]">
      {pins.current.map(p => (
        <button key={p.f.rule_id} ref={el => { p.el = el }} onClick={() => onSelect(p.f.rule_id)} title={`${p.f.title}: ${p.f.message}`}
          className={cx('absolute left-0 top-0 grid place-items-center rounded-full font-semibold text-white shadow-lg ring-2 ring-surface transition-[opacity,width,height] duration-200',
            p.f.status === 'fail' ? 'bg-rose-600' : 'bg-amber-500', selected === p.f.rule_id ? 'z-10 h-8 w-8 text-sm ring-4 ring-brand-400' : 'h-6 w-6 text-xs')}
          style={{ opacity: 0 }}>{p.n}</button>
      ))}
      {!ready && <div className="absolute inset-0 grid place-items-center"><Loader2 className="h-6 w-6 animate-spin text-link" /></div>}
      <div className="absolute left-3 top-3 rounded-lg bg-surface/90 px-3 py-2 text-xs text-slate-600 shadow ring-1 ring-slate-200">
        <div className="flex items-center gap-1.5 font-medium text-slate-800"><BoxIcon className="h-3.5 w-3.5 text-link" />Folded from the dieline</div>
        <div className="mt-0.5">{pins.current.length} issues pinned where they print · drag to turn · scroll to zoom</div>
      </div>
      <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 rounded-xl bg-surface p-1 text-xs font-medium shadow-lg ring-1 ring-slate-200">
        {([[true, 'Folded carton'], [false, 'Flat dieline']] as const).map(([on, l]) => (
          <button key={l} onClick={() => fold(on)} className={cx('rounded-lg px-3 py-1.5', folded === on ? 'bg-sel text-on-sel' : 'text-slate-600 hover:bg-slate-100')}>{l}</button>
        ))}
      </div>
    </div>
  )
}
