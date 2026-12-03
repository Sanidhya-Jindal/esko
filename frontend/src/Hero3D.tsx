import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/** Hero centrepiece: a frosted glass approval seal with an olive check, small shapes orbiting it.
 *  Transparent canvas, sits below the headline, ignores the pointer. */
export default function Hero3D({ centerY = 0.68, heightFrac = 0.42 }: { centerY?: number; heightFrac?: number }) {
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = wrap.current!
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100)
    camera.position.set(0, 0, 18)
    scene.add(new THREE.HemisphereLight(0xffffff, 0xa9b887, 0.8))
    const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(-5, 8, 9); scene.add(sun)
    const rim = new THREE.DirectionalLight(0xdfe8cf, 1.2); rim.position.set(6, -3, -6); scene.add(rim)

    // seal body: scalloped disc, radius 2 (24 scallops), bevelled
    const R = 2, shape = new THREE.Shape()
    for (let i = 0; i <= 240; i++) {
      const a = (i / 240) * Math.PI * 2, r = R * (1 + 0.03 * Math.cos(a * 20))
      i ? shape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : shape.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    const bodyGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.36, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.14, bevelSegments: 8, curveSegments: 240 })
    bodyGeo.center()
    const frost = new THREE.MeshPhysicalMaterial({ color: 0xaebd8a, roughness: 0.18, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05,
      transparent: true, opacity: 0.86, iridescence: 0.35, iridescenceIOR: 1.3, envMapIntensity: 1.3, sheen: 1, sheenColor: new THREE.Color(0xffffff) })
    const body = new THREE.Mesh(bodyGeo, frost)

    // inner ring and check mark in deep olive, slightly raised off the front face
    const olive = new THREE.MeshPhysicalMaterial({ color: 0x2e3d28, roughness: 0.28, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.1 })
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.8, 0.05, 16, 160), olive); ring.position.z = 0.36
    const seal = new THREE.Group(); seal.add(body, ring)
    const pts = [new THREE.Vector2(-0.95, 0.05), new THREE.Vector2(-0.3, -0.62), new THREE.Vector2(1.0, 0.8)]
    for (let i = 0; i < 2; i++) {
      const a = pts[i], b = pts[i + 1], d = b.clone().sub(a)
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, d.length(), 8, 24), olive)
      leg.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, 0.42); leg.rotation.z = Math.atan2(d.y, d.x) - Math.PI / 2
      seal.add(leg)
    }

    // orbiting shapes on a tilted path: [radius, speed, phase, size, kind]
    const glass = new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.3, depthWrite: false, roughness: 0.04, clearcoat: 1, color: 0xdfe8cf, envMapIntensity: 1.7, iridescence: 0.7 })
    const sage = new THREE.MeshStandardMaterial({ color: 0xa9b887, roughness: 0.35 })
    const geos = [new THREE.SphereGeometry(1, 48, 32), new THREE.TorusGeometry(0.7, 0.3, 24, 64), new THREE.IcosahedronGeometry(0.9, 0), new THREE.CapsuleGeometry(0.4, 0.8, 8, 24)]
    const orb: [number, number, number, number, number, THREE.Material][] = [
      [3.4, 0.45, 0, 0.42, 0, glass], [3.0, 0.45, 1.7, 0.22, 2, sage], [3.8, 0.45, 3.1, 0.3, 1, sage],
      [3.2, 0.45, 4.4, 0.55, 0, glass], [3.6, 0.45, 5.5, 0.2, 3, olive], [4.3, -0.3, 0.9, 0.34, 0, glass], [4.1, -0.3, 3.6, 0.24, 2, glass]]
    const orbit = new THREE.Group(); orbit.rotation.set(1.18, 0, -0.32)
    const orbiters = orb.map(([, , , s, k, m]) => { const o = new THREE.Mesh(geos[k], m); o.scale.setScalar(s); orbit.add(o); return o })
    const root = new THREE.Group(); root.add(seal, orbit); scene.add(root)

    const fit = () => {
      const w = el.clientWidth, h = el.clientHeight
      renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix()
      const H = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), W = H * camera.aspect
      root.scale.setScalar(Math.min((heightFrac * H) / (2 * R), (0.36 * W) / (2 * R)))
      root.position.y = (0.5 - centerY) * H
    }
    const ro = new ResizeObserver(fit); ro.observe(el); fit()

    const mouse = new THREE.Vector2()
    const onMove = (e: PointerEvent) => mouse.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5)
    addEventListener('pointermove', onMove)

    const clock = new THREE.Clock()
    let raf = 0
    const frame = () => {
      const t = still ? 2.4 : clock.getElapsedTime()
      const intro = 1 - Math.pow(1 - Math.min(t / 1.6, 1), 4)
      seal.rotation.y = Math.sin(t * 0.5) * 0.42 + mouse.x * 0.5 + (1 - intro) * -1.2
      seal.rotation.x = 0.08 + mouse.y * 0.18
      seal.position.y = Math.sin(t * 0.9) * 0.1
      seal.scale.setScalar(0.85 + 0.15 * intro)
      orbiters.forEach((o, i) => {
        const [r, v, p] = orb[i], a = p + t * v
        o.position.set(Math.cos(a) * r, Math.sin(a) * r, Math.sin(t * 0.8 + i) * 0.25)
        o.rotation.set(t * 0.6 + i, t * 0.4, 0)
        o.visible = t > 0.3 + i * 0.1
      })
      renderer.render(scene, camera)
      if (!still || t < 2.4) raf = requestAnimationFrame(frame)
    }
    frame()
    if (still) setTimeout(() => renderer.render(scene, camera), 600)

    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); removeEventListener('pointermove', onMove)
      const mats = new Set<THREE.Material>(), gs = new Set<THREE.BufferGeometry>()
      scene.traverse(o => { if (o instanceof THREE.Mesh) { gs.add(o.geometry); mats.add(o.material as THREE.Material) } })
      gs.forEach(g => g.dispose()); mats.forEach(m => m.dispose()); pmrem.dispose(); renderer.dispose(); renderer.domElement.remove()
    }
  }, [centerY, heightFrac])

  return <div ref={wrap} aria-hidden className="pointer-events-none absolute inset-0" />
}
