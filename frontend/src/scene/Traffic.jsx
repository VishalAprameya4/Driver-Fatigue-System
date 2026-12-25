import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { live } from './live'
import { PRESETS } from './presets'
import { glowTexture } from './glow'
import { useModel } from './models'

const SPECS = {
  sedan: { model: 'sedan', half: 2.3, w: 0.72, ty: 0.92, hy: 0.7 },
  hatch: { model: 'hatch', half: 2.0, w: 0.72, ty: 0.95, hy: 0.72 },
  suv: { model: 'suv', half: 2.45, w: 0.95, ty: 1.05, hy: 1.05 },
  truck: { model: 'truck', half: 3.3, w: 1.0, ty: 0.62, hy: 0.85 },
}
const PAINT = ['#c9ced3', '#1b1f26', '#7d1a1f', '#23406b', '#e9e7e0', '#5a6068', '#2c4a3e', '#9a7a4a']

// Mirrors the simulator's footprint so a rendered body never touches ours.
const SIDE_GAP = 2.9
const GAP = { truck: 7.0, sedan: 6.2, suv: 6.2, hatch: 6.2 }

function hash(id) {
  let h = 7
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return h
}

function useVehicle(type, color) {
  const spec = SPECS[type]
  const { scene } = useModel(spec.model)
  return useMemo(() => {
    const model = scene.clone(true)
    const spin = []
    const mats = {}
    model.traverse((o) => {
      if (/^spin_/.test(o.name)) spin.push(o)
      if (!o.isMesh) return
      o.castShadow = true
      o.receiveShadow = true
      const key = o.material.name
      o.material = mats[key] ??= (() => {
        const base = o.material
        if (key === 'glass') return new THREE.MeshPhysicalMaterial({ color: '#0b1115', roughness: 0.04, transparent: true, opacity: 0.6, envMapIntensity: 1.5, side: THREE.DoubleSide })
        const isBody = key === 'body' && type !== 'truck'
        const m = new THREE.MeshPhysicalMaterial({
          map: base.map, metalness: isBody ? 0.35 : 0.1, roughness: isBody ? 0.3 : 0.62,
          clearcoat: isBody ? 1 : 0, clearcoatRoughness: 0.06, side: THREE.DoubleSide, envMapIntensity: 1.1,
        })
        if (key === 'body') m.color.set(color)
        return m
      })()
    })
    return { model, spin }
  }, [scene, color, type])
}

function Vehicle({ type, color, api, night, oncoming }) {
  const { model, spin } = useVehicle(type, color)
  const s = SPECS[type]
  const tail = useRef([])
  const head = useRef([])
  const streak = useRef()
  api.current = (braking, speed, dt) => {
    for (const w of spin) w.rotation.x -= ((speed / 3.6) * dt) / 0.34
    tail.current.forEach((t) => { if (t) t.material.opacity = THREE.MathUtils.damp(t.material.opacity, (braking ? 0.85 : 0.18 + night * 0.4) * (type === 'truck' ? 0.6 : 1), 12, dt) })
    if (streak.current) streak.current.material.opacity = THREE.MathUtils.damp(streak.current.material.opacity, braking ? 0.45 : night * 0.2, 12, dt)
  }
  return (
    <>
      <primitive object={model} />
      {[-1, 1].map((k, i) => (
        <group key={k}>
          <sprite ref={(r) => { tail.current[i] = r }} position={[k * s.w, s.ty, s.half + 0.04]} scale={[0.85, 0.85, 1]}>
            <spriteMaterial map={glowTexture()} color="#ff2015" transparent opacity={0.2} blending={THREE.AdditiveBlending} depthWrite={false} />
          </sprite>
          {night > 0 && (
            <sprite ref={(r) => { head.current[i] = r }} position={[k * s.w, s.hy, -s.half - 0.05]} scale={oncoming ? [2.3, 2.3, 1] : [1.3, 1.3, 1]}>
              <spriteMaterial map={glowTexture()} color="#f2ecd9" transparent opacity={night} blending={THREE.AdditiveBlending} depthWrite={false} />
            </sprite>
          )}
        </group>
      ))}
      <mesh ref={streak} rotation-x={-Math.PI / 2} position={[0, 0.025, s.half + 1.6]} scale={[2.6, 4.2, 1]}>
        <planeGeometry />
        <meshBasicMaterial map={glowTexture()} color="#ff2a18" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      {night > 0 && (
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.025, -s.half - 6]} scale={[5, 15, 1]}>
          <planeGeometry />
          <meshBasicMaterial map={glowTexture()} color="#cdbf9b" transparent opacity={night * 0.22} blending={THREE.AdditiveBlending} depthWrite={false} />
        </mesh>
      )}
    </>
  )
}

function Npc({ npc, night }) {
  const group = useRef()
  const api = useRef(null)
  const state = useRef(null)
  const h = hash(npc.id)
  const type = npc.vehicle_type === 'sedan' && h % 3 === 0 ? 'hatch' : SPECS[npc.vehicle_type] ? npc.vehicle_type : 'sedan'
  const color = npc.vehicle_type === 'truck' ? '#eef0f2' : npc.color || PAINT[h % PAINT.length]
  useFrame(({ camera }, delta) => {
    const n = live.v.npc_vehicles?.find((x) => x.id === npc.id)
    if (!n || !group.current) return
    const dt = Math.min(delta, 0.05)
    const s = (state.current ??= { x: n.x, z: -n.rel_z })
    const tz = -n.rel_z
    if (Math.abs(tz - s.z) > 35) { s.z = tz; s.x = n.x }
    const a = Math.min(1, dt * 14)
    s.z += (tz - s.z) * a
    s.x += (n.x - s.x) * a
    let z = s.z
    const gap = GAP[type]
    if (Math.abs(s.x - live.x) < SIDE_GAP && Math.abs(z) < gap) z = z <= 0 ? -gap : gap
    group.current.position.set(s.x, 0, z)
    // Tailgaters would fill the lens of a camera riding behind the car.
    const c = camera.position
    group.current.visible = !(z > 2.5 && c.y < 6 && Math.abs(s.x - c.x) < 2.6 && z < c.z + 5.5 && z > Math.min(c.z, 4) - 1.5)
    api.current?.(n.braking, n.speed_kmh, dt)
  })
  return (
    <group ref={group} visible={false}>
      <Vehicle type={type} color={color} api={api} night={night} />
    </group>
  )
}

// Cosmetic flow on the opposite carriageway; not part of the simulation.
const ONCOMING = [
  { type: 'sedan', lane: -8.7, off: 40, speed: 96, color: '#d5d9dc' },
  { type: 'truck', lane: -15.8, off: 150, speed: 72, color: '#f1f1ee' },
  { type: 'suv', lane: -12.2, off: 260, speed: 88, color: '#23262c' },
  { type: 'hatch', lane: -8.7, off: 370, speed: 101, color: '#8c1c20' },
  { type: 'sedan', lane: -12.2, off: 470, speed: 90, color: '#2b4c78' },
  { type: 'truck', lane: -15.8, off: 560, speed: 74, color: '#d9dee3' },
]
const SPAN = 660

function Oncoming({ spec, night }) {
  const group = useRef()
  const api = useRef(null)
  const z = useRef(-spec.off)
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    z.current += ((spec.speed + live.speed) / 3.6) * dt
    if (z.current > 50) z.current -= SPAN
    group.current.position.z = z.current
    api.current?.(false, spec.speed, dt)
  })
  return (
    <group ref={group} position-x={spec.lane} rotation-y={Math.PI}>
      <Vehicle type={spec.type} color={spec.color} api={api} night={night} oncoming />
    </group>
  )
}

export default function Traffic({ npcs, tod }) {
  const night = PRESETS[tod].lamps
  return (
    <>
      {npcs.map((n) => <Npc key={`${n.id}-${n.vehicle_type}`} npc={n} night={night} />)}
      {ONCOMING.map((s) => <Oncoming key={s.off} spec={s} night={night} />)}
    </>
  )
}
