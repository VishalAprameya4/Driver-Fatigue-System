import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { LANES, bend, damp, live } from './live'
import { BRAKE_GAP } from '../lanes'

// What the car is thinking, painted onto the road: a guidance ribbon while it
// steers, a bracket on whatever it is braking for, a sweep while it checks the
// shoulder. Everything fades out when no assist is acting.
const TINT = { steer: new THREE.Color('#38d6ff'), brake: new THREE.Color('#ff4a3a'), pilot: new THREE.Color('#38d6ff'), park: new THREE.Color('#ffb02e') }

export default function AssistOverlay() {
  const N = 60
  const ribbon = useRef()
  const bracket = useRef()
  const sweep = useRef()
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N + 1) * 6), 3))
    const uv = []
    const idx = []
    for (let i = 0; i <= N; i++) {
      uv.push(0, i / N, 1, i / N)
      if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    return g
  }, [])
  const mk = (frag) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4,
    uniforms: { uBend: bend, uColor: { value: TINT.steer.clone() }, uOn: { value: 0 }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; uniform vec4 uBend; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); float q = w.z * w.z; w.x += uBend.x * q; w.y += uBend.y * q; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec2 vUv; uniform vec3 uColor; uniform float uOn, uTime; void main(){ ${frag}\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }`,
  })
  const ribbonMat = useMemo(() => mk(`
    float e = abs(vUv.x - .5) * 2.;
    float edge = smoothstep(.86, .95, e) * (1. - smoothstep(.97, 1., e));
    float chev = fract(vUv.y * 9. + e * .22 - uTime * 1.1);
    float arrow = smoothstep(.0, .06, chev) * (1. - smoothstep(.2, .3, chev)) * (1. - smoothstep(.55, .8, e));
    float fade = smoothstep(0., .07, vUv.y) * pow(clamp(1. - vUv.y, 0., 1.), 1.3);
    gl_FragColor = vec4(uColor * 1.5, (edge * .85 + arrow * .38 + .07) * fade * uOn);`), [])
  const sweepMat = useMemo(() => mk(`
    float s = fract(uTime * .55); float d = (vUv.y - s) * 9.; float band = exp(-d * d);
    float grid = step(.94, fract(vUv.y * 16.)) * .35; float e = smoothstep(.94, .99, abs(vUv.x - .5) * 2.);
    float fade = smoothstep(0., .1, vUv.y) * (1. - smoothstep(.75, 1., vUv.y));
    gl_FragColor = vec4(uColor * 1.4, (band * .5 + grid + e * .7 + .05) * fade * uOn);`), [])
  const bracketMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ff4a3a', transparent: true, opacity: 0, depthTest: false, toneMapped: false }), [])
  const corner = useMemo(() => {
    const s = new THREE.Shape()
    const w = 1.35; const h = 0.95; const l = 0.42; const t = 0.055
    const shapes = []
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const c = new THREE.Shape([[0, 0], [-l, 0], [-l, -t], [-t, -t], [-t, -l], [0, -l]].map(([x, y]) => new THREE.Vector2(sx * (w + x), sy * (h + y))))
      shapes.push(c)
    }
    return new THREE.ShapeGeometry(shapes, 1, s)
  }, [])

  useFrame(({ clock, camera }, delta) => {
    const dt = Math.min(delta, 0.05)
    const v = live.v
    const on = live.active
    const mode = v.control_mode
    const parking = mode === 'SAFE_PARK_MERGE' || mode === 'SAFE_PARK_SCAN'
    const steering = on && (v.lka_active || parking || mode === 'SLEEP_ASSIST' || mode === 'DEGRADED_ASSIST')
    const braking = on && v.aeb_active && (v.front_clearance_m ?? 0) < BRAKE_GAP

    const target = LANES[v.target_lane] ?? 0
    const show = steering && mode !== 'PARKED_SAFE'
    ribbonMat.uniforms.uOn.value = damp(ribbonMat.uniforms.uOn.value, show && live.view !== 'cockpit' ? 0.85 : show ? 0.5 : 0, 5, dt)
    ribbonMat.uniforms.uColor.value.lerp(parking ? TINT.park : braking ? TINT.brake : TINT.steer, Math.min(1, dt * 6))
    ribbonMat.uniforms.uTime.value = clock.elapsedTime
    ribbon.current.visible = ribbonMat.uniforms.uOn.value > 0.01
    if (ribbon.current.visible) {
      const p = geo.attributes.position
      const len = 26 + Math.min(34, live.speed * 0.45)
      for (let i = 0; i <= N; i++) {
        const t = i / N
        const z = -2.6 - t * len
        const k = THREE.MathUtils.smoothstep(t, 0, 0.62)
        const x = live.x + (target - live.x) * k
        p.setXYZ(i * 2, x - 0.92, 0.035, z)
        p.setXYZ(i * 2 + 1, x + 0.92, 0.035, z)
      }
      p.needsUpdate = true
    }

    sweepMat.uniforms.uTime.value = clock.elapsedTime
    sweepMat.uniforms.uOn.value = damp(sweepMat.uniforms.uOn.value, on && mode === 'SAFE_PARK_SCAN' ? 0.9 : 0, 5, dt)
    sweep.current.visible = sweepMat.uniforms.uOn.value > 0.01
    const right = Math.min(3, (v.current_lane ?? 1) + 1)
    sweep.current.position.x = LANES[right]
    sweepMat.uniforms.uColor.value.set(v.right_lane_clear ? '#4ce0a0' : '#ffb02e')

    // Bracket the vehicle ahead whenever it is what the car is reacting to.
    let lead = null
    for (const n of live.npcs.values()) if (n.z < 0 && Math.abs(n.x - live.x) < 1.9 && (!lead || n.z > lead.z)) lead = n
    const hot = lead && on && braking
    bracketMat.opacity = damp(bracketMat.opacity, hot ? 0.95 : 0, 9, dt)
    bracketMat.color.set(braking ? '#ff4a3a' : '#ffffff')
    if (lead) {
      const half = lead.type === 'truck' ? 3.3 : 2.4
      const z = lead.z + half
      bracket.current.position.set(lead.x + bend.value.x * z * z, (lead.type === 'truck' ? 1.45 : 0.85) + bend.value.y * z * z, z)
      const s = Math.max(1, camera.position.distanceTo(bracket.current.position) / 26) * (lead.type === 'truck' ? 1.25 : 1)
      bracket.current.scale.setScalar(s)
    }
    bracket.current.visible = bracketMat.opacity > 0.02
  })

  return (
    <>
      <mesh ref={ribbon} geometry={geo} material={ribbonMat} frustumCulled={false} renderOrder={2} />
      <mesh ref={sweep} material={sweepMat} rotation-x={-Math.PI / 2} position={[7.4, 0.03, -8]} frustumCulled={false} renderOrder={2}>
        <planeGeometry args={[3.2, 64, 1, 40]} />
      </mesh>
      <mesh ref={bracket} geometry={corner} material={bracketMat} frustumCulled={false} renderOrder={9} />
    </>
  )
}
