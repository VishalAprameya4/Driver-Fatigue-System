import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js'
import { live, straight } from './live'
import { PRESETS } from './presets'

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
  const p = PRESETS[tod]
  const tex = useLoader(THREE.TextureLoader, `/assets/sky/${tod}.webp`)
  const mat = useMemo(() => {
    tex.wrapS = THREE.RepeatWrapping
    tex.colorSpace = THREE.NoColorSpace
    tex.generateMipmaps = false
    tex.minFilter = THREE.LinearFilter
    return new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
      uniforms: {
        map: { value: tex }, shift: { value: skyShift(p) }, gain: { value: p.sky * p.cap },
        haze: { value: new THREE.Color(p.fog) }, night: { value: p.night },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 q = viewMatrix * vec4(position + cameraPosition, 1.); gl_Position = projectionMatrix * q; gl_Position.z = gl_Position.w; }`,
      fragmentShader: `
        uniform sampler2D map; uniform float shift, gain, night; uniform vec3 haze; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          float u = atan(d.z, d.x) / 6.2831853 + .5 + shift;
          float up = max(d.y, .004);
          float v = asin(up) / 3.14159265 + .5;
          vec3 c = pow(textureLod(map, vec2(u, v), 0.).rgb, vec3(2.2)) * gain;
          c = mix(c, dot(c, vec3(.3, .6, .1)) * vec3(.42, .62, 1.25), night * .8);
          float h = exp(-max(d.y, 0.) * 17.);
          c = mix(c, haze, h * mix(.72, .9, night));
          float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          gl_FragColor = vec4(c + (n - .5) * .006 * gain, 1.);
        }`,
    })
  }, [tex, p])
  return (
    <mesh material={mat} frustumCulled={false} renderOrder={-10}>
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
        sunC: { value: new THREE.Color(p.sunColor).multiplyScalar(p.sunIntensity * 0.42) }, amb: { value: new THREE.Color(p.hemi[0]).multiplyScalar(p.night ? 0.25 : 0.55) }, k: { value: p.haze },
      },
      vertexShader: 'varying vec3 vN, vP; void main(){ vN = normal; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform vec3 rock, haze, sun, sunC, amb; uniform float k; varying vec3 vN, vP;
        void main(){ vec3 n = normalize(vN); float l = max(dot(n, sun), 0.);
          vec3 c = rock * mix(1.25, .8, smoothstep(.55, .9, n.y)) * (sunC * l + amb * (.55 + .45 * n.y));
          float d = clamp((300. - vP.z) / 640., 0., 1.);
          float h = k + (1. - k) * exp(-max(vP.y + 12., 0.) / 46.) + d * .16;
          gl_FragColor = vec4(mix(c, haze, clamp(h, 0., .96)), 1.); }`,
    })
    m.onBeforeCompile = straight
    return m
  }, [p])
  useFrame(() => { ref.current.position.x = Math.sin(live.scroll / 4200) * 160 })
  return <mesh ref={ref} geometry={geo} material={mat} position-z={-980} frustumCulled={false} renderOrder={-9} />
}

export default function Atmosphere({ tod, shadowSize }) {
  const p = PRESETS[tod]
  const { scene, gl } = useThree()
  const hdr = useLoader(RGBELoader, `/assets/sky/${tod}.hdr`)
  const sun = useRef()
  const target = useMemo(() => new THREE.Object3D(), [])

  useEffect(() => {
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
  }, [hdr, p, scene, gl])

  useEffect(() => {
    const cam = sun.current.shadow.camera
    cam.updateProjectionMatrix()
  }, [])

  const [sx, sy, sz] = p.sunDir
  return (
    <>
      <Sky tod={tod} />
      <Mountains tod={tod} />
      <hemisphereLight args={p.hemi} />
      <primitive object={target} position={[0, 0, -34]} />
      <directionalLight
        ref={sun}
        target={target}
        position={[sx * 160, sy * 160, -34 + sz * 160]}
        color={p.sunColor}
        intensity={p.sunIntensity}
        castShadow
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-camera-left={-58}
        shadow-camera-right={58}
        shadow-camera-top={62}
        shadow-camera-bottom={-62}
        shadow-camera-near={10}
        shadow-camera-far={340}
        shadow-bias={-0.0004}
        shadow-normalBias={0.05}
        shadow-radius={2.5}
      />
    </>
  )
}
