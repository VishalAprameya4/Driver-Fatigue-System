import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { bend, damp, live } from './live'

export const VIEWS = [
  { id: 'chase', label: 'Chase' },
  { id: 'cockpit', label: 'Cockpit' },
  { id: 'cinema', label: 'Cinematic' },
  { id: 'top', label: 'Top' },
]

// Reads the latest telemetry snapshot and eases the scene toward it.
export function Simulation({ stateRef }) {
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const s = stateRef.current
    const v = s?.vehicle ?? {}
    live.active = !!s?.session_active
    live.v = v
    const prev = live.speed
    const speed = live.active ? (v.speed_kmh ?? 0) : 74
    live.speed = damp(live.speed, speed, 7, dt)
    live.accel = damp(live.accel, dt > 0 ? (live.speed - prev) / 3.6 / dt : 0, 8, dt)
    const a = Math.min(1, dt * 14)
    live.x += ((live.active ? v.x_m ?? 0 : 0) - live.x) * a
    live.heading += ((live.active ? v.heading_deg ?? 0 : 0) - live.heading) * a
    live.steer += ((live.active ? v.steering_wheel_deg ?? 0 : 0) - live.steer) * a
    live.scroll += (live.speed / 3.6) * dt
    live.blink = (performance.now() / 380) % 2 < 1
    bend.value.set(Math.sin(live.scroll / 1100) * 0.000085, Math.sin(live.scroll / 800 + 1) * 0.000022 - 0.000012)
  }, -2)
  return null
}

const CAMS = {
  chase: (m) => { m.pos.set(live.x * 0.86, 2.55, 7.9 + live.speed * 0.008); m.look.set(live.x * 0.94, 0.1, -9); m.fov = 47 + live.speed * 0.09 },
  cockpit: (m) => { m.pos.set(live.x, 0.985, -0.26); m.look.set(live.x + Math.sin(THREE.MathUtils.degToRad(live.heading)) * 12, -1.5, -12); m.fov = 66 },
  top: (m) => { m.pos.set(1.6, 50, 2); m.look.set(1.6, 0, -7); m.fov = 46 },
}

function cinema(m, t) {
  const shot = Math.floor(t / 9) % 4
  const k = (t % 9) / 9
  if (shot === 0) { m.pos.set(live.x + 4.6, 0.75 + k * 0.5, -5.6 + k * 2.2); m.look.set(live.x, 0.75, 0.2); m.fov = 38 }
  else if (shot === 1) { m.pos.set(live.x - 3.4 - k, 1.5, 6.2 - k * 2.5); m.look.set(live.x + 0.2, 0.75, -2.4); m.fov = 42 }
  else if (shot === 2) { m.pos.set(live.x + 2.1, 0.52, 4.4 - k * 1.2); m.look.set(live.x + 0.3, 0.72, -4); m.fov = 48 }
  else { m.pos.set(live.x + 6 - k * 3, 5.8 - k * 1.6, 11); m.look.set(live.x, 0.8, -8); m.fov = 40 }
  m.shot = shot
}

export function CameraRig({ view }) {
  const { camera, gl } = useThree()
  const m = useMemo(() => ({ pos: new THREE.Vector3(3.2, 1.2, -6), look: new THREE.Vector3(0, 0.7, 0), fov: 40, curPos: new THREE.Vector3(3.2, 1.2, -6), curLook: new THREE.Vector3(0, 0.7, 0), last: '', settle: 0, shot: 0 }), [])

  useEffect(() => { live.view = view; live.orbit.yaw = live.orbit.pitch = 0 }, [view])

  useEffect(() => {
    const el = gl.domElement
    let px = 0
    let py = 0
    const down = (e) => { live.orbit.dragging = true; px = e.clientX; py = e.clientY; el.setPointerCapture?.(e.pointerId) }
    const move = (e) => {
      if (!live.orbit.dragging) return
      live.orbit.yaw -= (e.clientX - px) * 0.005
      live.orbit.pitch = THREE.MathUtils.clamp(live.orbit.pitch + (e.clientY - py) * 0.003, -0.22, 0.9)
      px = e.clientX; py = e.clientY
    }
    const up = () => { live.orbit.dragging = false }
    const reset = () => { live.orbit.yaw = live.orbit.pitch = 0 }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('dblclick', reset)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('dblclick', reset)
    }
  }, [gl])

  const offset = useMemo(() => new THREE.Vector3(), [])
  const sph = useMemo(() => new THREE.Spherical(), [])
  const start = useMemo(() => performance.now() / 1000, [])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const t = performance.now() / 1000 - start
    const mode = live.active ? view : 'cinema'
    const before = `${mode}${mode === 'cinema' ? m.shot : ''}`
    if (mode === 'cinema') cinema(m, t)
    else CAMS[mode](m)
    const key = `${mode}${mode === 'cinema' ? m.shot : ''}`
    const cut = key !== before && mode === 'cinema'
    if (key !== m.last) { m.settle = 0; if (cut || !m.last || mode === 'cockpit' || m.last === 'cockpit') { m.curPos.copy(m.pos); m.curLook.copy(m.look); camera.fov = m.fov } m.last = key }
    m.settle += dt
    const lambda = mode === 'cockpit' ? 40 : 3 + Math.min(1, m.settle) * 6

    if (mode !== 'cockpit' && mode !== 'top' && (live.orbit.yaw || live.orbit.pitch)) {
      const px = live.x
      offset.set(m.pos.x - px, m.pos.y - 0.8, m.pos.z)
      sph.setFromVector3(offset)
      sph.theta += live.orbit.yaw
      sph.phi = THREE.MathUtils.clamp(sph.phi - live.orbit.pitch, 0.2, 1.52)
      offset.setFromSpherical(sph)
      m.pos.set(px + offset.x, Math.max(0.35, 0.8 + offset.y), offset.z)
      const w = Math.min(1, Math.abs(live.orbit.yaw) + Math.abs(live.orbit.pitch))
      m.look.lerp(offset.set(px, 0.8, 0), w)
    }
    for (const a of ['x', 'y', 'z']) {
      m.curPos[a] = damp(m.curPos[a], m.pos[a], lambda, dt)
      m.curLook[a] = damp(m.curLook[a], m.look[a], lambda, dt)
    }
    const shake = mode === 'top' ? 0 : Math.min(1, live.speed / 90) * 0.006
    camera.position.copy(m.curPos)
    camera.position.y += Math.sin(live.scroll * 0.9) * shake
    camera.position.x += Math.sin(live.scroll * 0.37) * shake
    if (mode === 'cockpit') camera.position.z += live.accel * -0.004
    camera.up.set(0, mode === 'top' ? 0.2 : 1, mode === 'top' ? -1 : 0)
    camera.lookAt(m.curLook)
    camera.fov = damp(camera.fov, m.fov, 5, dt)
    camera.near = mode === 'cockpit' ? 0.05 : 0.15
    camera.updateProjectionMatrix()
  }, -1)
  return null
}
