import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js'
import { live, straight } from './live'
import { PRESETS } from './presets'
import { useQ } from './context'
import { noiseTexture } from './noise'
import { LITE_TONE, sky } from './lite'

// Rotates a captured sky so its sun lands on the direction we light from.
function skyShift(preset) {
  const [x, , z] = preset.sunDir
  return preset.sunU - (Math.atan2(z, x) / (2 * Math.PI) + 0.5)
}

function rollAndClamp(tex, shift, max) {
  const { data, width, height } = tex.image
  const out = new Uint16Array(data.length)
  const limit = THREE.DataUtils.toHalfFloat(max)
  const offset = Math.round((((shift % 1) + 1) % 1) * width)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + ((x + offset) % width)) * 4
      const to = (y * width + x) * 4
      for (let c = 0; c < 4; c++) out[to + c] = Math.min(limit, data[from + c])
    }
  }
  const rolled = new THREE.DataTexture(out, width, height, THREE.RGBAFormat, THREE.HalfFloatType)
  rolled.mapping = THREE.EquirectangularReflectionMapping
  rolled.colorSpace = THREE.LinearSRGBColorSpace
  rolled.minFilter = rolled.magFilter = THREE.LinearFilter
  rolled.flipY = tex.flipY
  rolled.needsUpdate = true
  return rolled
}

function Sky({ tod }) {
  const { lite } = useQ()
  const p = PRESETS[tod]
  const tex = useLoader(THREE.TextureLoader, `/assets/sky/${tod}.webp`)
  const mat = useMemo(() => {
    tex.wrapS = THREE.RepeatWrapping
    tex.colorSpace = THREE.NoColorSpace
    tex.generateMipmaps = false
    tex.minFilter = THREE.LinearFilter
    const uniforms = {
      map: { value: tex }, shift: { value: skyShift(p) }, gain: { value: p.sky * p.cap },
      haze: { value: new THREE.Color(p.fog) }, night: { value: p.night },
    }
    // CPU mode reads the sky straight from the sphere's own coordinates.
    if (lite) return new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { ...uniforms, uExp: sky.uExp },
      vertexShader: 'varying vec2 vU; uniform float shift; void main(){ vU = vec2(1. - uv.x + shift, uv.y); vec4 q = viewMatrix * vec4(position + cameraPosition, 1.); gl_Position = projectionMatrix * q; gl_Position.z = gl_Position.w; }',
      fragmentShader: `uniform sampler2D map; uniform float gain, night, uExp; uniform vec3 haze; varying vec2 vU; ${LITE_TONE}
        void main(){ vec3 c = texture2D(map, vU).rgb; c *= c * gain; c = mix(c, c.g * vec3(.42, .62, 1.25), night * .8);
          gl_FragColor = vec4(lt(mix(c, haze, exp(-max(vU.y - .5, 0.) * 53.) * .75)), 1.); }`,
    })
    return new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms,
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 q = viewMatrix * vec4(position + cameraPosition, 1.); gl_Position = projectionMatrix * q; gl_Position.z = gl_Position.w; }`,
      fragmentShader: `
        uniform sampler2D map; uniform float shift, gain, night; uniform vec3 haze; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          float u = atan(d.z, d.x) / 6.2831853 + .5 + shift;
          float up = max(d.y, .004);
          float v = asin(clamp(up, -1., 1.)) / 3.14159265 + .5;
          vec3 c = pow(textureLod(map, vec2(u, v), 0.).rgb, vec3(2.2)) * gain;
          c = mix(c, dot(c, vec3(.3, .6, .1)) * vec3(.42, .62, 1.25), night * .8);
          float h = exp(-max(d.y, 0.) * 17.);
          c = mix(c, haze, h * mix(.72, .9, night));
          float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          gl_FragColor = vec4(c + (n - .5) * .006 * gain, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
  }, [tex, p, lite])
  return (
    <mesh material={mat} frustumCulled={false} renderOrder={100}>
      <sphereGeometry args={[1000, 48, 32]} />
    </mesh>
  )
}

// Ridged fractal terrain on the horizon, lit by the same sun as the road.
function hash2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s) }
function noise2(x, y) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g)
  return (hash2(i, j) * (1 - u) + hash2(i + 1, j) * u) * (1 - v) + (hash2(i, j + 1) * (1 - u) + hash2(i + 1, j + 1) * u) * v
}
function mountainGeometry() {
  const nx = 420, nz = 70
  const g = new THREE.PlaneGeometry(4200, 640, nx, nz).rotateX(-Math.PI / 2)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i)
    let h = 0, amp = 1, f = 1 / 330, w = 1
    for (let o = 0; o < 6; o++) {
      const r = (1 - Math.abs(noise2(x * f + 11 * o, z * f + 7 * o + 40) * 2 - 1)) ** 2 * w
      h += r * amp; w = Math.min(1, r * 1.6); amp *= 0.5; f *= 2.05
    }
    const back = (320 - z) / 640
    const valley = 0.55 + 0.45 * Math.min(1, Math.abs(x) / 620)
    p.setY(i, -34 + h * 150 * THREE.MathUtils.smoothstep(back, 0, 0.75) * valley * (0.6 + back * 0.75))
  }
  g.computeVertexNormals()
  return g
}

function Mountains({ tod }) {
  const p = PRESETS[tod]
  const ref = useRef()
  const geo = useMemo(mountainGeometry, [])
  const mat = useMemo(() => {
    const m = new THREE.ShaderMaterial({
      fog: false,
      uniforms: {
        rock: { value: new THREE.Color(p.rock) }, haze: { value: new THREE.Color(p.fog) }, sun: { value: new THREE.Vector3(...p.sunDir).normalize() },
        sunC: { value: new THREE.Color(p.sunColor).multiplyScalar(p.sunIntensity * 0.42) }, amb: { value: new THREE.Color(p.hemi[0]).multiplyScalar(p.night ? 0.25 : 0.55) }, k: { value: p.haze }, tNoise: { value: noiseTexture() },
      },
      vertexShader: 'varying vec3 vN, vP; void main(){ vN = normal; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform vec3 rock, haze, sun, sunC, amb; uniform float k; uniform sampler2D tNoise; varying vec3 vN, vP;
        void main(){ vec3 t1 = texture2D(tNoise, vP.xz / 260.).rgb, t2 = texture2D(tNoise, (vP.xy + vP.z) / 90.).rgb;
          vec3 n = normalize(vN + vec3(t2.r - .5, 0., t2.g - .5) * 1.1 + vec3(t1.b - .5, 0., t1.g - .5) * .5); float l = max(dot(n, sun), 0.);
          vec3 c = mix(rock * (.8 + .5 * t2.b), rock * vec3(.72, .82, .62), smoothstep(.45, .8, vN.y + (t1.r - .5) * .5) * step(vP.y, 90.)) * (sunC * l + amb * (.55 + .45 * n.y));
          float d = clamp((300. - vP.z) / 640., 0., 1.);
          float h = k + (1. - k) * exp(-max(vP.y + 12., 0.) / 46.) + d * .16;
          gl_FragColor = vec4(mix(c, haze, clamp(h, 0., .96)), 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
 }`,
    })
    m.onBeforeCompile = straight
    return m
  }, [p])
  useFrame(() => { ref.current.position.x = Math.sin(live.scroll / 4200) * 160 })
  return <mesh ref={ref} geometry={geo} material={mat} position-z={-980} frustumCulled={false} renderOrder={90} />
}

export default function Atmosphere({ tod }) {
  const q = useQ()
  const shadowSize = q.shadow || 512
  const p = PRESETS[tod]
  const { scene, gl } = useThree()
  const hdr = useLoader(RGBELoader, `/assets/sky/${tod}.hdr`)
  const sun = useRef()
  const target = useMemo(() => new THREE.Object3D(), [])

  useEffect(() => {
    if (q.lite) return undefined
    const env = rollAndClamp(hdr, skyShift(p), 24)
    const pmrem = new THREE.PMREMGenerator(gl)
    const rt = pmrem.fromEquirectangular(env)
    scene.environment = rt.texture
    scene.environmentIntensity = p.env
    scene.fog = new THREE.FogExp2(p.fog, p.fogDensity)
    env.dispose()
    pmrem.dispose()
    return () => {
      scene.environment = null
      rt.dispose()
    }
  }, [hdr, p, scene, gl, q])

  // Slide the shadow grid with the road by whole-texel remainders. Without this
  // every shadow edge crawls while driving.
  const grid = useMemo(() => {
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(...p.sunDir), new THREE.Vector3(), new THREE.Vector3(0, 1, 0))
    return { r: new THREE.Vector3().setFromMatrixColumn(m, 0), u: new THREE.Vector3().setFromMatrixColumn(m, 1), o: new THREE.Vector3() }
  }, [p])
  useFrame(() => {
    if (!sun.current) return
    const { r, u, o } = grid
    const cz = 26 - q.area[1]
    const tx = (2 * q.area[0]) / shadowSize
    const ty = (2 * q.area[1]) / shadowSize
    o.copy(r).multiplyScalar((live.scroll * r.z) % tx).addScaledVector(u, (live.scroll * u.z) % ty)
    target.position.set(o.x, o.y, cz + o.z)
    sun.current.position.set(p.sunDir[0] * 160 + o.x, p.sunDir[1] * 160 + o.y, cz + p.sunDir[2] * 160 + o.z)
  })

  const [sx, sy, sz] = p.sunDir
  return (
    <>
      <Sky tod={tod} />
      <Mountains tod={tod} />
      <hemisphereLight args={[p.hemi[0], p.hemi[1], q.post ? p.hemi[2] : p.hemiFlat]} />
      <primitive object={target} position={[0, 0, -34]} />
      <directionalLight
        ref={sun}
        target={target}
        position={[sx * 160, sy * 160, -34 + sz * 160]}
        color={p.sunColor}
        intensity={p.sunIntensity}
        castShadow={q.shadow > 0}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-camera-left={-q.area[0]}
        shadow-camera-right={q.area[0]}
        shadow-camera-top={q.area[1]}
        shadow-camera-bottom={-q.area[1]}
        shadow-camera-near={10}
        shadow-camera-far={340}
        shadow-bias={-0.0004}
        shadow-normalBias={0.05}
        shadow-radius={2.5}
      />
    </>
  )
}
