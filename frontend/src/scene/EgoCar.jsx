import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { damp, live } from './live'
import { PRESETS } from './presets'
import { glowTexture } from './glow'
import { useModel } from './models'

export const EGO_SCALE = 1.05

function Flare({ position, color, size, innerRef }) {
  return (
    <sprite position={position} scale={[size, size, 1]} ref={innerRef} renderOrder={5}>
      <spriteMaterial map={glowTexture()} color={color} transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} fog={false} />
    </sprite>
  )
}

export default function EgoCar({ tod, view }) {
  const { scene: source } = useModel('ego')
  const body = useRef()
  const root = useRef()
  const beamL = useRef()
  const beamR = useRef()
  const brakeFlares = [useRef(), useRef()]
  const headFlares = [useRef(), useRef()]
  const pool = useRef()
  const motion = useRef({ pitch: 0, roll: 0, spin: 0 })
  const night = PRESETS[tod].lamps

  const car = useMemo(() => {
    const model = source.clone(true)
    const mats = {}
    const own = (m) => (mats[m.name || m.uuid] ??= m.clone())
    model.traverse((o) => {
      if (!o.isMesh) return
      o.material = own(o.material)
      o.castShadow = true
      o.receiveShadow = true
      const n = o.material.name
      if (n === 'Glass') {
        o.castShadow = false
        o.renderOrder = 3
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
      g.font = '700 86px "Saira Variable", Arial, sans-serif'; g.fillText('KA 05 CPS 26', 256, 68, 480)
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      if (mats.License.map) { t.repeat.copy(mats.License.map.repeat); t.offset.copy(mats.License.map.offset); t.rotation = mats.License.map.rotation; t.channel = mats.License.map.channel }
      mats.License.map = t
    }
    if (mats['Paint 2 Carmine']) Object.assign(mats['Paint 2 Carmine'], { roughness: 0.32, envMapIntensity: 1.2 })

    const wheels = []
    for (const id of ['FrontL', 'FrontR', 'RearL', 'RearR']) {
      const hub = model.getObjectByName(`Wheel${id}`)
      if (!hub) continue
      const spinner = new THREE.Group()
      const keep = hub.children.filter((c) => !/BrakePad/.test(c.name) && !c.getObjectByName(`Wheel${id}BrakePad`))
      keep.forEach((c) => spinner.add(c))
      hub.add(spinner)
      wheels.push({ hub, spinner, front: id.startsWith('Front'), base: hub.rotation.clone() })
    }
    const steering = model.getObjectByName('InteriorSteeringCylinder')
    return { model, mats, wheels, gauge, steering, steerBase: steering?.quaternion.clone() }
  }, [source])

  useEffect(() => () => Object.values(car.mats).forEach((m) => m.dispose()), [car])

  const targetL = useMemo(() => new THREE.Object3D(), [])
  const targetR = useMemo(() => new THREE.Object3D(), [])
  const twist = useMemo(() => new THREE.Quaternion(), [])
  const axis = useMemo(() => new THREE.Vector3(0, 1, 0), [])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const v = live.v
    const m = motion.current
    root.current.position.x = live.x
    root.current.rotation.y = -THREE.MathUtils.degToRad(live.heading)

    // Suspension: dive under braking, squat under power, lean in corners.
    m.pitch = damp(m.pitch, THREE.MathUtils.clamp(live.accel * 0.0062, -0.042, 0.022), 6, dt)
    m.roll = damp(m.roll, THREE.MathUtils.clamp(live.heading * 0.006 * Math.min(1, live.speed / 40), -0.035, 0.035), 6, dt)
    const hum = live.speed > 4 ? Math.sin(live.scroll * 1.7) * 0.0016 + Math.sin(live.scroll * 0.43) * 0.0024 : 0
    body.current.rotation.set(m.pitch, 0, m.roll)
    body.current.position.y = hum

    m.spin += ((live.speed / 3.6) * dt) / (0.38 * EGO_SCALE)
    for (const w of car.wheels) {
      w.spinner.rotation.x = m.spin
      if (w.front) w.hub.rotation.z = w.base.z - THREE.MathUtils.degToRad(THREE.MathUtils.clamp(live.steer * 0.28, -28, 28))
    }
    if (car.steering) {
      twist.setFromAxisAngle(axis, THREE.MathUtils.degToRad(live.steer))
      car.steering.quaternion.copy(car.steerBase).multiply(twist)
    }

    car.gauge?.draw(Math.round(live.speed))
    const braking = !!v.brake_lights
    const hazard = !!v.hazard_lights
    const blink = live.blink
    const M = car.mats
    if (M.Brakelight) M.Brakelight.emissiveIntensity = braking ? 9 : 1.1 + night * 1.4
    if (M.Signallight) M.Signallight.emissiveIntensity = blink && (hazard || v.left_blinker || v.right_blinker) ? 9 : 0.15
    if (M.Headlight) M.Headlight.emissiveIntensity = 1.6 + night * 7
    brakeFlares.forEach((f) => { if (f.current) f.current.material.opacity = damp(f.current.material.opacity, braking ? 0.75 : night * 0.2, 14, dt) })
    headFlares.forEach((f) => { if (f.current) f.current.material.opacity = night * 0.5 })
    if (pool.current) pool.current.material.opacity = damp(pool.current.material.opacity, braking ? 0.42 : night * 0.1, 14, dt)
  })

  return (
    <group ref={root}>
      <group ref={body}>
        <primitive object={car.model} rotation-y={Math.PI} scale={EGO_SCALE} />
        <Flare innerRef={brakeFlares[0]} position={[-0.72, 0.72, 2.12]} color="#ff1a12" size={1.15} />
        <Flare innerRef={brakeFlares[1]} position={[0.72, 0.72, 2.12]} color="#ff1a12" size={1.15} />
        <Flare innerRef={headFlares[0]} position={[-0.76, 0.62, -2.35]} color="#cfe2ff" size={0.9} />
        <Flare innerRef={headFlares[1]} position={[0.76, 0.62, -2.35]} color="#cfe2ff" size={0.9} />
        <Indicators />
        {view === 'cockpit' && <pointLight position={[0, 1.05, -0.5]} color="#ffe6cc" intensity={0.35} distance={2.2} decay={2} />}
      </group>
      <mesh ref={pool} rotation-x={-Math.PI / 2} position={[0, 0.02, 3.6]} scale={[3.4, 4.4, 1]}>
        <planeGeometry />
        <meshBasicMaterial map={glowTexture()} color="#ff2a18" transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      {night > 0 && [[-0.7, beamL, targetL, -1.6], [0.7, beamR, targetR, 1.6]].map(([x, ref, target, tx]) => (
        <group key={x}>
          <primitive object={target} position={[tx, 0, -34]} />
          <spotLight ref={ref} target={target} position={[x, 0.68, -2.2]} color="#e8f0ff" intensity={420 * night} distance={120} angle={0.42} penumbra={0.75} decay={1.55} />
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
