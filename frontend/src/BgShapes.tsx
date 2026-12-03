import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/** Background layer: soft matte and glass 3D shapes drifting upward and turning.
 *  Fog fades far shapes into the page colour, so depth reads naturally. Ignores the pointer. */
export default function BgShapes({ count = 16 }: { count?: number }) {
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = wrap.current!
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.fog = new THREE.Fog(0xe8e9df, 14, 34)
    const pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60)
    camera.position.z = 18
    scene.add(new THREE.HemisphereLight(0xffffff, 0x7d8f5c, 1.1))
    const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(-4, 9, 8); scene.add(sun)

    const geos = [new THREE.TorusGeometry(0.7, 0.26, 32, 64), new THREE.IcosahedronGeometry(0.8, 0), new THREE.CapsuleGeometry(0.4, 0.9, 8, 24),
      new THREE.SphereGeometry(0.7, 48, 32), new THREE.OctahedronGeometry(0.75, 0), new THREE.CylinderGeometry(0.55, 0.55, 0.35, 48)]
    const mats = [0xa9b887, 0xc9d4ae, 0x5e7046, 0xf5f6ef].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.38, metalness: 0.05 }))
    mats.push(new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.28, depthWrite: false, roughness: 0.04, clearcoat: 1, color: 0xdfe8cf, envMapIntensity: 1.6, iridescence: 0.6 }))

    // deterministic layout so every load looks the same
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    let W = 30, H = 16
    const shapes = Array.from({ length: count }, (_, i) => {
      const m = new THREE.Mesh(geos[i % geos.length], mats[i % mats.length])
      const side = rnd(); m.userData = { x: i % 2 ? 0.66 + side * 0.36 : side * 0.34, y: rnd(), z: -rnd() * 14 + 2, s: 0.5 + rnd() * 0.9, v: 0.45 + rnd() * 0.75, r: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.6), w: rnd() * 6 }
      m.scale.setScalar(m.userData.s); m.rotation.set(rnd() * 6, rnd() * 6, 0); scene.add(m); return m
    })

    const fit = () => {
      const w = el.clientWidth, h = el.clientHeight
      renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix()
      H = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)); W = H * camera.aspect
    }
    const ro = new ResizeObserver(fit); ro.observe(el); fit()

    const clock = new THREE.Clock()
    let raf = 0, visible = true
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !still) { clock.getDelta(); loop() } })
    io.observe(el)
    const place = (t: number, dt: number) => shapes.forEach(m => {
      const u = m.userData, span = H + 8
      const y = ((u.y * span + t * u.v) % span) - span / 2   // rises, wraps from bottom
      m.position.set((u.x - 0.5) * W * 1.1 + Math.sin(t * 0.4 + u.w) * 0.6, y, u.z)
      m.rotation.x += u.r.x * dt; m.rotation.y += u.r.y * dt; m.rotation.z += u.r.z * dt
    })
    const loop = () => {
      cancelAnimationFrame(raf)
      if (!visible) return
      const dt = Math.min(clock.getDelta(), 0.05); place(clock.elapsedTime, dt); renderer.render(scene, camera)
      raf = requestAnimationFrame(loop)
    }
    if (still) { place(3, 0); renderer.render(scene, camera) } else loop()

    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect()
      geos.forEach(g => g.dispose()); mats.forEach(m => m.dispose()); pmrem.dispose(); renderer.dispose(); renderer.domElement.remove()
    }
  }, [count])

  return <div ref={wrap} aria-hidden className="pointer-events-none absolute inset-0" />
}
