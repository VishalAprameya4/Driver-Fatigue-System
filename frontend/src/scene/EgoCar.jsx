import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { damp, live } from './live'
import { PRESETS } from './presets'
import { glowTexture } from './glow'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { useModel, useVehicleModel, vehicleMaterials } from './models'
import { Contact } from './Traffic'
import { useQ } from './context'

export const EGO_SCALE = 1.05

function Flare({ position, color, size, innerRef }) {
  return (
    <sprite position={position} scale={[size, size, 1]} ref={innerRef} renderOrder={5}>
      <spriteMaterial map={glowTexture()} color={color} transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} fog={false} />
    </sprite>
  )
}

// Joins meshes that share a material, so the car needs a handful of draw calls instead of 109.
function joinByMaterial(root, stop) {
  root.updateMatrixWorld(true)
  const inv = root.matrixWorld.clone().invert()
  const bins = new Map()
  const visit = (o) => {
    for (const c of [...o.children]) if (!stop.has(c)) visit(c)
    if (!o.isMesh) return
    const src = o.geometry
    const g = new THREE.BufferGeometry()
    for (const k of ['position', 'normal', 'uv']) {
      const a = src.attributes[k]
      const n = k === 'uv' ? 2 : 3
      const out = new Float32Array(src.attributes.position.count * n)
      if (a) for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = a.getComponent(i, c)
      g.setAttribute(k, new THREE.BufferAttribute(out, n))
    }
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(src.index ? src.index.array : { length: src.attributes.position.count }, (x, i) => x ?? i), 1))
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld))
    if (!bins.has(o.material)) bins.set(o.material, [])
    bins.get(o.material).push(g)
  }
  visit(root)
  for (const c of [...root.children]) if (![...stop].some((s) => s === c || c.getObjectById(s.id))) root.remove(c)
  const out = new THREE.Group()
  for (const [m, list] of bins) out.add(new THREE.Mesh(list.length > 1 ? mergeGeometries(list) : list[0], m))
  return out
}

// Same, for a moving part: geometry stays in that part's own space.
function joinLocal(part, keep) {
  const home = part.parent
  const at = [part.position.clone(), part.quaternion.clone(), part.scale.clone()]
  part.removeFromParent()
  part.position.set(0, 0, 0); part.quaternion.identity(); part.scale.set(1, 1, 1)
  const g = joinByMaterial(part, keep)
  part.position.copy(at[0]); part.quaternion.copy(at[1]); part.scale.copy(at[2])
  home.add(part)
  return g
}

// CPU mode: the whole car as one mesh, front wheels steered in the shader.
function LiteEgo({ night }) {
  const q = useQ()
  const model = useVehicleModel('ego')
  const { body, u } = useMemo(() => vehicleMaterials(model, '#a3101c', q), [model, q])
  useEffect(() => () => body.dispose(), [body])
  useFrame((_, delta) => {
    const v = live.v
    u.uSpin.value = (u.uSpin.value + ((live.speed / 3.6) * Math.min(delta, 0.05)) / 0.4) % (Math.PI * 2)
    u.uSteer.value = -THREE.MathUtils.degToRad(THREE.MathUtils.clamp(live.steer * 0.28, -28, 28))
    const on = live.blink ? 4 : 0
    u.uLamp.value.set(v.brake_lights ? 6 : 0.4 + night, 0, 0.8 + night * 4)
    u.uTurn.value.set(v.hazard_lights || v.left_blinker ? on : 0, v.hazard_lights || v.right_blinker ? on : 0)
  })
  return <mesh geometry={model.near} material={body} scale={EGO_SCALE} />
}

function FullEgo({ api, night }) {
  const { scene: source } = useModel('ego')
  const proxy = useVehicleModel('ego')
  const car = useMemo(() => {
    const model = source.clone(true)
    const mats = {}
    const own = (m) => (mats[m.name || m.uuid] ??= m.clone())
    model.traverse((o) => {
      if (!o.isMesh) return
      o.material = own(o.material)
      const n = o.material.name
      if (n === 'Glass') {
        o.material = mats.GlassDark ??= new THREE.MeshPhysicalMaterial({
          name: 'GlassDark', color: '#0a1013', metalness: 0, roughness: 0.02, transparent: true, opacity: 0.42, envMapIntensity: 1.7, depthWrite: false,
        })
      }
    })
    const paint = mats['Paint 1 Carmine']
    if (paint) Object.assign(paint, { roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.35 })
    paint?.color.set('#8d0710')
    mats['Interior 3 Carmine']?.color.set('#33100d')
    // The instrument cluster shows the real speed.
    const dash = mats.Dashboard
    let gauge = null
    if (dash?.emissiveMap?.image) {
      const old = dash.emissiveMap
      const c = document.createElement('canvas')
      c.width = old.image.width; c.height = old.image.height
      const t = old.clone()
      t.source = new THREE.Source(c)
      dash.emissiveMap = t
      const g = c.getContext('2d')
      gauge = { last: -1, draw(speed) {
        if (speed === this.last) return
        this.last = speed
        g.drawImage(old.image, 0, 0)
        g.fillStyle = '#000'; g.fillRect(c.width * 0.44, c.height * 0.1, c.width * 0.29, c.height * 0.68)
        g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'
        g.font = `600 ${c.height * 0.7}px "Saira Variable", Arial, sans-serif`
        g.fillText(String(speed), c.width * 0.584, c.height * 0.47)
        t.needsUpdate = true
      } }
    }
    if (mats.License) {
      const c = document.createElement('canvas')
      c.width = 512; c.height = 128
      const g = c.getContext('2d')
      g.fillStyle = '#eef0ee'; g.fillRect(0, 0, 512, 128)
      g.fillStyle = '#14181b'; g.textAlign = 'center'; g.textBaseline = 'middle'
      g.font = '700 78px "Saira Variable", Arial, sans-serif'; g.fillText('KA 05 CPS 26', 256, 68, 400)
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      if (mats.License.map) { t.repeat.copy(mats.License.map.repeat); t.offset.copy(mats.License.map.offset); t.rotation = mats.License.map.rotation; t.channel = mats.License.map.channel }
      mats.License.map = t
    }
    if (mats['Paint 2 Carmine']) Object.assign(mats['Paint 2 Carmine'], { roughness: 0.32, envMapIntensity: 1.2 })

    const wheels = []
    const stop = new Set()
    for (const id of ['FrontL', 'FrontR', 'RearL', 'RearR']) {
      const hub = model.getObjectByName(`Wheel${id}`)
      if (hub) { stop.add(hub); wheels.push({ hub, front: id.startsWith('Front'), base: hub.quaternion.clone() }) }
    }
    const steering = model.getObjectByName('InteriorSteeringCylinder')
    if (steering) stop.add(steering)

    const root = new THREE.Group()
    root.add(model)
    const shell = joinByMaterial(root, stop)
    root.add(shell)
    for (const w of wheels) {
      // The brake caliper stays put while everything else turns with the wheel.
      const pad = new Set(w.hub.children.filter((c) => /BrakePad/.test(c.name) || c.getObjectByName(`${w.hub.name}BrakePad`)))
      w.spinner = joinLocal(w.hub, pad)
      w.hub.add(w.spinner)
    }
    if (steering) steering.add(joinLocal(steering, new Set()))
    root.traverse((o) => {
      if (!o.isMesh) return
      o.receiveShadow = o.material.name !== 'GlassDark'
      o.renderOrder = o.material.name === 'GlassDark' ? 3 : 0
    })
    return { model: root, mats, wheels, gauge, steering, steerBase: steering?.quaternion.clone() }
  }, [source])

  useEffect(() => () => Object.values(car.mats).forEach((m) => m.dispose()), [car])

  const caster = useMemo(() => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), [])
  const twist = useMemo(() => new THREE.Quaternion(), [])
  const up = useMemo(() => new THREE.Vector3(0, 0, 1), [])
  const column = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const spin = useRef(0)

  api.current = (dt) => {
    const v = live.v
    spin.current = (spin.current + ((live.speed / 3.6) * dt) / (0.38 * EGO_SCALE)) % (Math.PI * 2)
    const angle = -THREE.MathUtils.degToRad(THREE.MathUtils.clamp(live.steer * 0.28, -28, 28))
    for (const w of car.wheels) {
      w.spinner.rotation.x = spin.current
      // Steer about the car's vertical axis first, then the wheel's own pose, so it never leans.
      if (w.front) w.hub.quaternion.setFromAxisAngle(up, angle).multiply(w.base)
    }
    if (car.steering) car.steering.quaternion.copy(car.steerBase).multiply(twist.setFromAxisAngle(column, -THREE.MathUtils.degToRad(live.steer)))
    car.gauge?.draw(Math.round(live.speed))
    const M = car.mats
    if (M.Brakelight) M.Brakelight.emissiveIntensity = v.brake_lights ? 4.5 : 1.1 + night * 1.2
    if (M.Signallight) M.Signallight.emissiveIntensity = live.blink && (v.hazard_lights || v.left_blinker || v.right_blinker) ? 9 : 0.15
    if (M.Headlight) M.Headlight.emissiveIntensity = 1.6 + night * 7
  }
  return (
    <>
      <primitive object={car.model} rotation-y={Math.PI} scale={EGO_SCALE} />
      <mesh geometry={proxy.far} material={caster} scale={EGO_SCALE} castShadow />
    </>
  )
}

export default function EgoCar({ tod, view }) {
  const q = useQ()
  const body = useRef()
  const root = useRef()
  const api = useRef(null)
  const brakeFlares = [useRef(), useRef()]
  const pool = useRef()
  const motion = useRef({ pitch: 0, roll: 0 })
  const night = PRESETS[tod].lamps
  const dark = night > 0.5
  const targetL = useMemo(() => new THREE.Object3D(), [])
  const targetR = useMemo(() => new THREE.Object3D(), [])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const v = live.v
    const m = motion.current
    root.current.position.x = live.x
    root.current.rotation.y = -THREE.MathUtils.degToRad(live.heading)
    // Suspension: dive under braking, squat under power, lean in corners.
    m.pitch = damp(m.pitch, THREE.MathUtils.clamp(live.accel * 0.0045, -0.03, 0.016), 5, dt)
    m.roll = damp(m.roll, THREE.MathUtils.clamp(live.heading * 0.004 * Math.min(1, live.speed / 40), -0.022, 0.022), 5, dt)
    body.current.rotation.set(m.pitch, 0, m.roll)
    api.current?.(dt)
    const braking = !!v.brake_lights
    brakeFlares.forEach((f) => { if (f.current) f.current.material.opacity = damp(f.current.material.opacity, braking ? 0.6 : night * 0.15, 14, dt) })
    if (pool.current) pool.current.material.opacity = damp(pool.current.material.opacity, braking ? 0.38 : night * 0.1, 14, dt)
  })

  return (
    <group ref={root}>
      <group ref={body}>
        {q.lite ? <LiteEgo night={night} /> : <FullEgo api={api} night={night} />}
        <Flare innerRef={brakeFlares[0]} position={[-0.6, 0.92, 2.1]} color="#ff1a12" size={0.95} />
        <Flare innerRef={brakeFlares[1]} position={[0.6, 0.92, 2.1]} color="#ff1a12" size={0.95} />
        <Indicators />
        {view === 'cockpit' && !q.lite && <pointLight position={[0, 1.05, -0.5]} color="#ffe6cc" intensity={0.35} distance={2.2} decay={2} />}
      </group>
      <Contact w={2.05} len={4.6} />
      <mesh ref={pool} rotation-x={-Math.PI / 2} position={[0, 0.02, 3.6]} scale={[3.4, 4.4, 1]}>
        <planeGeometry />
        <meshBasicMaterial map={glowTexture()} color="#ff2a18" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      {dark && !q.lite && (q.lamps ? [[-0.7, null, targetL, -1.6], [0.7, null, targetR, 1.6]] : [[0, null, targetL, 0]]).map(([x, , target, tx]) => (
        <group key={x}>
          <primitive object={target} position={[tx, 0, -34]} />
          <spotLight target={target} position={[x, 0.68, -2.2]} color="#e8f0ff" intensity={q.lamps ? 420 : 760} distance={120} angle={q.lamps ? 0.42 : 0.5} penumbra={0.75} decay={1.55} />
        </group>
      ))}
    </group>
  )
}

// Turn signals sit on the body corners so they read from every camera.
function Indicators() {
  const refs = useRef([])
  useFrame(() => {
    const v = live.v
    refs.current.forEach((s, i) => {
      if (!s) return
      const left = i % 2 === 0
      const on = live.blink && (v.hazard_lights || (left ? v.left_blinker : v.right_blinker))
      s.material.opacity = on ? 0.95 : 0
    })
  })
  return [[-0.94, 0.7, 1.98], [0.94, 0.7, 1.98], [-0.96, 0.55, -2.0], [0.96, 0.55, -2.0]].map((p, i) => (
    <sprite key={i} ref={(r) => { refs.current[i] = r }} position={p} scale={[0.8, 0.8, 1]} renderOrder={6}>
      <spriteMaterial map={glowTexture()} color="#ff8a00" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} fog={false} />
    </sprite>
  ))
}
