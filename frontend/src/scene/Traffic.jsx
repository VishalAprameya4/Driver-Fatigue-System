import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { live } from './live'
import { PRESETS } from './presets'
import { glowTexture } from './glow'
import { useVehicleModel, vehicleMaterials } from './models'
import { useQ } from './context'

const TYPES = { sedan: ['tesla', 'corolla', 'v60'], suv: ['tucson', 'ioniq'], truck: ['truck'] }
const PAINT = ['#b9bec2', '#15181c', '#6d0d12', '#12305c', '#d9d9d4', '#474d54', '#20392f', '#7d8790']
const WHITE = ['#dfe1e0', '#c9d3da']

function hash(id) {
  let h = 7
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return h
}
const damp = THREE.MathUtils.damp

function Vehicle({ name, color, api, night, oncoming }) {
  const q = useQ()
  const model = useVehicleModel(name)
  const mats = useMemo(() => vehicleMaterials(model, color, q), [model, color, q])
  useEffect(() => () => { mats.body.dispose(); mats.glass?.dispose() }, [mats])
  const body = useRef()
  const glass = useRef()
  const spill = useRef()
  const tails = useRef([])
  const [w, h, len] = model.size
  const y = name === 'truck' ? 1.05 : h * 0.6
  api.current = (o, dt, camera, z) => {
    const u = mats.u
    u.uSpin.value = (u.uSpin.value + ((o.speed / 3.6) * dt) / model.axles[0][0]) % (Math.PI * 2)
    u.uLamp.value.x = damp(u.uLamp.value.x, o.braking ? 7 : night * 1.2, 14, dt)
    u.uLamp.value.y = 0.5 + night * 1.6 + (o.braking ? 3 : 0)
    u.uLamp.value.z = 0.9 + night * 6
    const near = Math.abs(z - camera.position.z) < q.lod && !q.lite
    if (body.current) {
      const g = near ? model.near : model.far
      if (body.current.geometry !== g) body.current.geometry = g
    }
    if (glass.current) glass.current.visible = near
    tails.current.forEach((t) => { if (t) t.material.opacity = damp(t.material.opacity, o.braking ? 0.6 : night * 0.35, 12, dt) })
    if (spill.current) spill.current.material.opacity = damp(spill.current.material.opacity, o.braking ? 0.3 : night * 0.16, 12, dt)
  }
  return (
    <>
      <mesh ref={body} geometry={model.far} material={mats.body} castShadow={!q.lite} receiveShadow={!q.lite} />
      {mats.glass && <mesh ref={glass} geometry={model.glass} material={mats.glass} renderOrder={3} visible={false} />}
      <Contact w={w} len={len} />
      {[-1, 1].map((k, i) => (
        <group key={k}>
          <sprite ref={(r) => { tails.current[i] = r }} position={[k * w * 0.36, y, len / 2 + 0.05]} scale={[0.7, 0.7, 1]}>
            <spriteMaterial map={glowTexture()} color="#ff2015" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
          </sprite>
          {night > 0.5 && (
            <sprite position={[k * w * 0.36, name === 'truck' ? 0.85 : 0.68, -len / 2 - 0.05]} scale={oncoming ? [1.9, 1.9, 1] : [1.1, 1.1, 1]}>
              <spriteMaterial map={glowTexture()} color="#f2ecd9" transparent opacity={night} blending={THREE.AdditiveBlending} depthWrite={false} />
            </sprite>
          )}
        </group>
      ))}
      <mesh ref={spill} rotation-x={-Math.PI / 2} position={[0, 0.025, len / 2 + 1.5]} scale={[2.6, 4.2, 1]}>
        <planeGeometry />
        <meshBasicMaterial map={glowTexture()} color="#ff2a18" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      {night > 0.5 && (
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.03, -len / 2 - 6]} scale={[5, 15, 1]}>
          <planeGeometry />
          <meshBasicMaterial map={glowTexture()} color="#cdbf9b" transparent opacity={0.22} blending={THREE.AdditiveBlending} depthWrite={false} />
        </mesh>
      )}
    </>
  )
}

// Soft darkening where a body sits on the road.
export function Contact({ w, len }) {
  const { lite } = useQ()
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, 0.015, 0]} scale={[w * 1.55, len * 1.28, 1]} renderOrder={1}>
      <planeGeometry />
      <meshBasicMaterial map={glowTexture()} color="#000" transparent opacity={lite ? 0.95 : 0.7} depthWrite={false} />
    </mesh>
  )
}

// Vehicles enter and leave the simulation far away: ease them in and out of the haze.
const ease = (z, born, now) => Math.min(THREE.MathUtils.smoothstep(158 - Math.abs(z), 0, 26), Math.min(1, (now - born) / 0.7))

function Npc({ npc, night }) {
  const group = useRef()
  const api = useRef(null)
  const h = hash(npc.id)
  const set = TYPES[npc.vehicle_type] ?? TYPES.sedan
  const name = set[h % set.length]
  const color = npc.vehicle_type === 'truck' ? WHITE[h % 2] : PAINT[h % PAINT.length]
  useFrame(({ camera, clock }, delta) => {
    const o = live.npcs.get(npc.id)
    const g = group.current
    if (!o) { g.visible = false; return }
    const s = ease(o.z, o.born, clock.elapsedTime)
    g.position.set(o.x, 0, o.z)
    g.scale.setScalar(Math.max(0.001, s))
    // Never let a body swallow the camera.
    const c = camera.position
    const half = npc.vehicle_type === 'truck' ? 3.7 : 2.9
    g.visible = s > 0.01 && !(Math.abs(o.x - c.x) < 1.6 && Math.abs(o.z - c.z) < half && c.y < (npc.vehicle_type === 'truck' ? 4 : 2.2))
    api.current?.(o, Math.min(delta, 0.05), camera, o.z)
  })
  return (
    <group ref={group} visible={false}>
      <Vehicle name={name} color={color} api={api} night={night} />
    </group>
  )
}

// Cosmetic flow on the opposite carriageway; not part of the simulation.
const ONCOMING = [
  { name: 'corolla', lane: -8.7, off: 40, speed: 96, color: '#b9bec2' },
  { name: 'truck', lane: -15.8, off: 150, speed: 72, color: '#dfe1e0' },
  { name: 'tucson', lane: -12.2, off: 260, speed: 88, color: '#1b1f24' },
  { name: 'tesla', lane: -8.7, off: 370, speed: 101, color: '#6d0d12' },
  { name: 'v60', lane: -12.2, off: 470, speed: 90, color: '#12305c' },
  { name: 'van', lane: -15.8, off: 560, speed: 74, color: '#d9d9d4' },
]
const SPAN = 660

function Oncoming({ spec, night }) {
  const group = useRef()
  const api = useRef(null)
  const st = useMemo(() => ({ z: -spec.off, speed: spec.speed, braking: false }), [spec])
  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.05)
    st.z += ((spec.speed + live.speed) / 3.6) * dt
    if (st.z > 50) st.z -= SPAN
    group.current.position.z = st.z
    api.current?.(st, dt, camera, st.z)
  })
  return (
    <group ref={group} position-x={spec.lane} rotation-y={Math.PI}>
      <Vehicle name={spec.name} color={spec.color} api={api} night={night} oncoming />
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
