import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CHUNK, CHUNKS, bend, live } from './live'
import { PRESETS } from './presets'
import { usePbr } from './Road'
import { useModel } from './models'
import { glowTexture } from './glow'
import { liteMaterial } from './lite'
import { useQ } from './context'

// Matte surfaces: full reflections in High, plain sunlight and skylight in Balanced.
function matte(q, { envMapIntensity = 1, roughness, metalness, ...rest }) {
  return q.post ? new THREE.MeshStandardMaterial({ ...rest, envMapIntensity, roughness }) : new THREE.MeshLambertMaterial(rest)
}

function rng(seed) {
  let a = seed
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Ground height, periodic along the road so chunks tile without a seam.
const TAU = Math.PI * 2
const wave = (z, n, p) => Math.sin((z / CHUNK) * TAU * n + p)
export function groundHeight(x, z) {
  const d = x > 0 ? x - 10.6 : -21.4 - x
  if (d <= 0) return -0.06
  const ditch = -0.75 * Math.exp(-(((d - 3.6) / 2.1) ** 2))
  const rise = THREE.MathUtils.smoothstep(d, 7, 90)
  const hills = rise * (7 + 5 * wave(z, 1, x * 0.021) + 3 * wave(z, 2, x * 0.05 + 1) + (x > 0 ? 5 : 1) * (d / 60))
  const bumps = Math.min(1, d / 5) * (0.16 * wave(z, 9, x * 0.6) + 0.1 * wave(z, 21, x * 1.3))
  return -0.06 + ditch + hills + bumps
}

const slots = Array.from({ length: CHUNKS }, (_, i) => i - 1)

function Ground({ tod }) {
  const grass = usePbr('grass')
  const meadow = usePbr('meadow')
  const gravel = usePbr('gravel')
  const geos = useMemo(() => [1, -1].map((side) => {
    const cols = [0, 0.6, 1.4, 2.4, 3.6, 4.8, 6, 8, 11, 15, 20, 27, 36, 48, 64, 85, 115, 155, 210, 290]
    const rows = 96
    const pos = []
    const idx = []
    for (let r = 0; r <= rows; r++) {
      const z = -(r / rows) * CHUNK
      for (const c of cols) {
        const x = side > 0 ? 10.1 + c : -20.9 - c
        pos.push(x, groundHeight(x, z), z)
      }
    }
    const w = cols.length
    for (let r = 0; r < rows; r++) for (let c = 0; c < w - 1; c++) {
      const a = r * w + c
      if (side > 0) idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w)
      else idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2))
    g.setIndex(idx)
    // Analytic normals keep lighting continuous across chunk borders.
    const nrm = []
    for (let i = 0; i < pos.length; i += 3) {
      const [x, , z] = [pos[i], 0, pos[i + 2]]
      const e = 0.4
      const n = new THREE.Vector3(groundHeight(x - e, z) - groundHeight(x + e, z), 2 * e, groundHeight(x, z - e) - groundHeight(x, z + e)).normalize()
      nrm.push(n.x, n.y, n.z)
    }
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
    return g
  }), [])

  const q = useQ()
  const material = useMemo(() => {
    if (q.lite) return liteMaterial({
      map: grass.map, vPars: 'varying vec2 vG;', vMain: 'vG = position.xz; vU = vG / 3.;', fPars: 'varying vec2 vG; uniform sampler2D tGravel;', uniforms: { tGravel: { value: gravel.map } },
      fMain: 'float d = vG.x > 0. ? vG.x - 10.1 : -20.9 - vG.x; float pw = .5 + .5 * sin(vG.y * .0785398 + vG.x * .09); alb *= mix(vec3(.62, .82, .36), vec3(1., .84, .5), pw); if (d < 1.4) alb = mix(texture2D(tGravel, vG / 2.5).rgb * .75, alb, smoothstep(.6, 1.4, d));',
    })
    const m = matte(q, { map: grass.map, normalMap: q.post ? grass.normalMap : null, roughness: 0.95, envMapIntensity: 0.5, normalScale: new THREE.Vector2(0.9, 0.9) })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uBend: bend, tMeadow: { value: meadow.map }, tGravel: { value: gravel.map } })
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vG;')
        .replace('#include <uv_vertex>', 'vG = position.xz; vMapUv = vG / 3.0;\n          #ifdef USE_NORMALMAP\n            vNormalMapUv = vMapUv;\n          #endif')
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vG; uniform sampler2D tMeadow, tGravel;
          float wv(float n, float p){ return sin(vG.y / ${CHUNK.toFixed(1)} * 6.2831853 * n + p); }`)
        .replace('#include <map_fragment>', `
          float d = vG.x > 0. ? vG.x - 10.1 : -20.9 - vG.x;
          vec3 ga = texture2D(map, vMapUv).rgb, gb = texture2D(map, vG / 13.333).rgb;
          vec3 gr = mix(ga, gb, .45);
          ${q.post ? 'vec3 me = texture2D(tMeadow, vG / 10.).rgb;' : 'vec3 me = gb;'}
          float patchy = .5 + .25 * wv(3., vG.x * .09) + .25 * wv(7., vG.x * .21 + 2.);
          vec3 lush = gr * vec3(.62, .82, .36);
          vec3 dry = mix(gr * vec3(1., .86, .5), me * vec3(.85, .8, .55), .5);
          vec3 col = mix(lush, dry, smoothstep(.35, .85, patchy));
          vec3 gv = texture2D(tGravel, vG / 2.5).rgb * .75;
          col = mix(gv, col, smoothstep(.5, 1.5, d + (ga.g - .3) * 1.8));
          col *= .82 + .3 * (.5 + .5 * wv(2., vG.x * .03));
          diffuseColor.rgb *= col;`)
    }
    return m
  }, [grass, meadow, gravel, q])
  if (q.post) material.envMapIntensity = PRESETS[tod].night ? 0.3 : 0.6

  return slots.map((k) => (
    <group key={k} position-z={-k * CHUNK}>
      {geos.map((g, i) => <mesh key={i} geometry={g} material={material} receiveShadow={!q.lite} renderOrder={3} />)}
    </group>
  ))
}

// Keep a fraction of leaf cards, enlarged, for trees far from the camera.
function thinLeaves(geometry, keep, grow) {
  const p = geometry.attributes.position
  const src = geometry.index.array
  const pos = Float32Array.from({ length: p.count * 3 }, (_, i) => p.array[i])
  if (p.isInterleavedBufferAttribute || p.normalized || !(p.array instanceof Float32Array)) {
    for (let i = 0; i < p.count; i++) { pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i) }
  }
  const idx = []
  for (let q = 0; q + 5 < src.length; q += 6 * keep) {
    const v = [...new Set(src.slice(q, q + 6))]
    const c = [0, 1, 2].map((a) => v.reduce((s, i) => s + pos[i * 3 + a], 0) / v.length)
    v.forEach((i) => { for (let a = 0; a < 3; a++) pos[i * 3 + a] = c[a] + (pos[i * 3 + a] - c[a]) * grow })
    for (let i = 0; i < 6; i++) idx.push(src[q + i])
  }
  const g = geometry.clone()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setIndex(idx)
  return g
}

// A tree drawn once into a small picture. Past a certain distance the picture
// is indistinguishable from the model and costs two triangles.
function impostor(gl, parts) {
  const box = new THREE.Box3()
  parts.forEach(([g]) => { g.computeBoundingBox(); box.union(g.boundingBox) })
  const h = box.max.y - Math.min(0, box.min.y)
  const w = 2 * Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z)
  const H = 384
  const W = Math.max(64, Math.round((H * w) / h))
  const scene = new THREE.Scene()
  const mats = parts.map(([g, map, color, alphaTest]) => {
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { map: { value: map }, col: { value: new THREE.Color(color) }, cut: { value: alphaTest } },
      vertexShader: 'varying vec2 vU; varying vec3 vN; void main(){ vU = uv; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'uniform sampler2D map; uniform vec3 col; uniform float cut; varying vec2 vU; varying vec3 vN; void main(){ vec4 t = texture2D(map, vU); if (t.a < cut) discard; gl_FragColor = vec4(sqrt(t.rgb * col * (.62 + .5 * smoothstep(-.6, .9, vN.y))), 1.); }',
    })
    m.onBeforeCompile = () => {}
    const mesh = new THREE.Mesh(g, m)
    mesh.frustumCulled = false
    scene.add(mesh)
    return m
  })
  const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h, 0, 0.1, 200)
  cam.position.set(0, 0, 100)
  const rt = new THREE.WebGLRenderTarget(W, H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, samples: 4 })
  rt.texture.anisotropy = 2
  const old = { t: gl.getRenderTarget(), c: gl.getClearColor(new THREE.Color()), a: gl.getClearAlpha(), s: gl.shadowMap.autoUpdate, auto: gl.autoClear }
  gl.setRenderTarget(rt)
  gl.setClearColor('#2f3a1c', 0)
  gl.autoClear = true
  gl.shadowMap.autoUpdate = false
  gl.clear()
  gl.render(scene, cam)
  gl.setRenderTarget(old.t)
  gl.setClearColor(old.c, old.a)
  gl.shadowMap.autoUpdate = old.s
  gl.autoClear = old.auto
  mats.forEach((m) => m.dispose())
  const card = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0)
  const n = card.attributes.normal
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 0.8, 0.6)
  return { card, map: rt.texture, rt }
}
// Cards turn to face the camera around their trunk, and store square-root colour.
const FACE = `
  vec3 org = (modelMatrix * instanceMatrix[3]).xyz; vec2 to = normalize(cameraPosition.xz - org.xz);
  float sc = length(instanceMatrix[1].xyz); vec3 off = vec3(to.y, 0., -to.x) * position.x * sc + vec3(0., position.y * sc, 0.);
  transformed = inverse(mat3(instanceMatrix)) * off;`

const SPECIES = {
  oak_a: ['#7f9350', 1], ash_a: ['#6f8c4c', 1], aspen_a: ['#c0a447', 1], oak_b: ['#8a9a55', 1], pine_a: ['#5d7a56', 1],
  bush_a: ['#6f8547', 1], bush_b: ['#8c9450', 1],
}

function Trees({ tod }) {
  const q = useQ()
  const quality = q.trees
  const { scene } = useModel('trees')
  const gl = useThree((s) => s.gl)
  const { species, windUniform } = useMemo(() => {
    const windUniform = { value: 0 }
    scene.updateMatrixWorld(true)
    const baked = (name) => {
      const o = scene.getObjectByName(name)
      const src = o.geometry
      const g = new THREE.BufferGeometry()
      for (const k of ['position', 'normal', 'uv']) {
        const a = src.attributes[k]
        const out = new Float32Array(a.count * a.itemSize)
        for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(i, c)
        g.setAttribute(k, new THREE.BufferAttribute(out, a.itemSize))
      }
      g.setIndex([...src.index.array])
      g.applyMatrix4(o.matrixWorld)
      return { g, m: o.material }
    }
    const species = Object.entries(SPECIES).map(([name, [tint]]) => {
      const bark = baked(`${name}_bark`)
      const leaf = baked(`${name}_leaf`)
      // Normals puffed outward from the crown give soft, natural shading.
      leaf.g.computeBoundingBox()
      const c = leaf.g.boundingBox.getCenter(new THREE.Vector3())
      const P = leaf.g.attributes.position
      const N = leaf.g.attributes.normal
      const v = new THREE.Vector3()
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).sub(c).normalize()
        v.y += 0.35
        v.normalize()
        N.setXYZ(i, v.x, v.y, v.z)
      }
      const cut = impostor(gl, [[bark.g, bark.m.map, '#ffffff', 0], [thinLeaves(leaf.g, 2, 1.7), leaf.m.map, tint, 0.45]])
      const cardMat = q.lite
        ? liteMaterial({ map: cut.map, alphaTest: 0.45, upNormals: true, vMain: FACE, fMain: 'alb *= tx.rgb;' })
        : matte(q, { map: cut.map, alphaTest: 0.45, alphaToCoverage: true, roughness: 1, envMapIntensity: 0.6 })
      if (!q.lite) cardMat.onBeforeCompile = (s) => {
        s.uniforms.uBend = bend
        s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${FACE}`)
          .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalize(mat3(viewMatrix) * vec3(0., .8, .6));')
        s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec4 card = texture2D(map, vMapUv); card.rgb *= card.rgb; diffuseColor *= card;')
          .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      }
      const card = [cut.card, cardMat]
      if (q.lite) {
        const mats = [liteMaterial({ map: bark.m.map, side: THREE.DoubleSide }), liteMaterial({ map: leaf.m.map, color: tint, alphaTest: 0.4, side: THREE.DoubleSide })]
        const thin = bark.g.clone()
        thin.setIndex([...bark.g.index.array].slice(0, Math.floor(bark.g.index.count * 0.3 / 3) * 3))
        const g = [thin, thinLeaves(leaf.g, 6, 2.7)]
        return { name, near: g, far: g, mats, card }
      }
      const leafMat = matte(q, { map: leaf.m.map, color: tint, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.72, envMapIntensity: 0.7 })
      leafMat.onBeforeCompile = (s) => {
        s.uniforms.uBend = bend
        s.uniforms.uTime = windUniform
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            float ph = instanceMatrix[3].x * 3.7 + instanceMatrix[1].y * 9.;
            transformed.xz += vec2(sin(uTime * 1.3 + ph + position.y * .5), cos(uTime * 1.1 + ph)) * .035 * position.y * .35;
            transformed.y += sin(uTime * 3.1 + position.x * 2. + ph) * .018;`)
        // Light glowing through leaves when the sun is behind them.
        s.fragmentShader = s.fragmentShader
          .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
            #if NUM_DIR_LIGHTS > 0
              float thru = pow(clamp(dot(-directionalLights[0].direction, normalize(vViewPosition)), 0., 1.), 3.);
              reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * thru * .13;
              reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * .05;
            #endif`)
      }
      const barkMat = matte(q, { map: bark.m.map, normalMap: bark.m.normalMap, roughness: 0.95, envMapIntensity: 1 })
      const farBark = bark.g.clone()
      farBark.setIndex([...bark.g.index.array].slice(0, Math.floor(bark.g.index.count * 0.25 / 3) * 3))
      const farther = [farBark, thinLeaves(leaf.g, quality >= 1 ? 4 : 6, quality >= 1 ? 2.3 : 2.7)]
      const midBark = bark.g.clone()
      midBark.setIndex([...bark.g.index.array].slice(0, Math.floor(bark.g.index.count * 0.6 / 3) * 3))
      return { name, near: quality >= 1 ? [bark.g, thinLeaves(leaf.g, 1, 1.3)] : [midBark, thinLeaves(leaf.g, 2, 1.75)], far: farther, mats: [barkMat, leafMat], card }
    })
    return { species, windUniform }
  }, [scene, quality, q, gl])

  const placement = useMemo(() => {
    const r = rng(42)
    const out = Object.fromEntries(species.map((s) => [s.name, []]))
    const put = (name, x, z, s) => out[name].push([x, groundHeight(x, z) - 0.12, z, s, r() * TAU])
    const tall = ['oak_a', 'ash_a', 'oak_b', 'aspen_a', 'pine_a', 'oak_a', 'ash_a']
    for (const side of [1, -1]) {
      const X = (d) => (side > 0 ? 10.6 + d : -21.4 - d)
      for (let i = 0; i < 19; i++) put(tall[Math.floor(r() * tall.length)], X(11 + r() * 12), -(i + r() * 0.8) * (CHUNK / 19), 0.8 + r() * 0.55)
      for (let i = 0; i < 62 * quality; i++) put(tall[Math.floor(r() * tall.length)], X(24 + r() ** 1.4 * 110), -r() * CHUNK, 0.9 + r() * 0.7)
      for (let i = 0; i < 26; i++) put(r() > 0.5 ? 'bush_a' : 'bush_b', X(6 + r() * 16), -r() * CHUNK, 0.6 + r() * 0.9)
    }
    return out
  }, [species, quality])

  useFrame(({ clock }) => { windUniform.value = clock.elapsedTime })
  const dim = PRESETS[tod].night

  return species.map((s) => (
    <Belt key={s.name} items={placement[s.name]} near={q.nearTrees} mid={q.midTrees} far={820} card={s.card}
      parts={s.near.map((g, i) => ({ near: g, far: s.far[i], material: s.mats[i] }))} cast={!dim && q.shadow > 0} receive={q.shadow > 0} />
  ))
}

// Plants along an endless road. Every few metres each plant is sorted by its
// real distance, so detail always surrounds the car.
const STEP = 4
function Belt({ items, parts, near, mid, far, card, cast, receive }) {
  const group = useRef()
  const state = useMemo(() => {
    const base = items.map(([x, y, z, s = 1, ry = 0]) => ({ x, y, z, s, c: Math.cos(ry) * s, n: Math.sin(ry) * s }))
    const fits = (from, to) => items.length * (Math.ceil((to - from + 30) / CHUNK) + 1)
    const mk = (geometry, material, count) => {
      const m = new THREE.InstancedMesh(geometry, material, count)
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      m.frustumCulled = false
      m.count = 0
      return m
    }
    const levels = []
    if (near > 0) levels.push({ to: near, shade: true, meshes: parts.map((p) => mk(p.near, p.material, fits(0, near))) })
    levels.push({ to: mid ?? far, shade: !card, meshes: parts.map((p) => mk(p.far, p.material, fits(near, mid ?? far))) })
    if (card) levels.push({ to: far, shade: false, meshes: [mk(card[0], card[1], fits(mid, far))] })
    return { base, copies: Math.ceil(far / CHUNK) + 1, levels, at: null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, parts[0].near, parts[0].far, parts[0].material, near, mid, far, card])
  useEffect(() => () => state.levels.forEach((l) => l.meshes.forEach((m) => m.dispose())), [state])
  state.levels.forEach((l, i) => l.meshes.forEach((m) => { m.castShadow = !!cast && l.shade && i === 0; m.receiveShadow = !!receive && l.shade }))

  useFrame(() => {
    const cell = Math.floor(live.scroll / STEP)
    if (cell !== state.at) {
      state.at = cell
      const phase = (cell * STEP) % CHUNK
      const { levels } = state
      for (const l of levels) { l.n = 0; l.a = l.meshes[0].instanceMatrix.array }
      for (let c = 0; c < state.copies; c++) for (const o of state.base) {
        const z = o.z + phase - c * CHUNK
        if (z > 22 || z < -far) continue
        const l = levels.find((k) => z > -k.to)
        const m = l.a
        const i = l.n++ * 16
        m[i] = o.c; m[i + 1] = 0; m[i + 2] = -o.n; m[i + 3] = 0
        m[i + 4] = 0; m[i + 5] = o.s; m[i + 6] = 0; m[i + 7] = 0
        m[i + 8] = o.n; m[i + 9] = 0; m[i + 10] = o.c; m[i + 11] = 0
        m[i + 12] = o.x; m[i + 13] = o.y; m[i + 14] = z; m[i + 15] = 1
      }
      for (const l of levels) l.meshes.forEach((mesh, k) => {
        if (k) mesh.instanceMatrix.array.set(l.a.subarray(0, l.n * 16))
        mesh.count = l.n
        mesh.instanceMatrix.clearUpdateRanges()
        mesh.instanceMatrix.addUpdateRange(0, l.n * 16)
        mesh.instanceMatrix.needsUpdate = true
      })
    }
    group.current.position.z = live.scroll - cell * STEP
  })
  return <group ref={group}>{state.levels.flatMap((l, i) => l.meshes.map((m, k) => <primitive key={`${i}-${k}-${m.uuid}`} object={m} />))}</group>
}

export function Instances({ geometry, material, items, cast, receive }) {
  const mesh = useMemo(() => {
    const m = new THREE.InstancedMesh(geometry, material, items.length)
    const o = new THREE.Object3D()
    items.forEach(([x, y, z, s = 1, ry = 0], i) => {
      o.position.set(x, y, z)
      o.scale.setScalar(s)
      o.rotation.y = ry
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
    })
    m.computeBoundingSphere()
    m.boundingSphere.radius += 60
    return m
  }, [geometry, material, items])
  mesh.castShadow = !!cast
  mesh.receiveShadow = !!receive
  return <primitive object={mesh} />
}

const TUFT_RANGE = 84
function GrassTufts({ tod }) {
  const q = useQ()
  const { trees: quality, lite, shadow } = q
  const { scene } = useModel('grass')
  const { geometry, material, uTime } = useMemo(() => {
    let mesh
    scene.traverse((o) => { if (o.isMesh) mesh = o })
    const geometry = mesh.geometry.clone()
    geometry.scale(0.3, 0.24, 0.3)
    const n = geometry.attributes.normal
    for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0)
    const uTime = { value: 0 }
    const material = matte(q, { map: mesh.material.map, color: '#c3c987', alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.5 })
    material.onBeforeCompile = (s) => {
      s.uniforms.uBend = bend
      s.uniforms.uTime = uTime
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed.x += sin(uTime * 2.2 + instanceMatrix[3].x * 5.) * .09 * position.y;
          transformed *= 1. - smoothstep(${(TUFT_RANGE - 26).toFixed(1)}, ${(TUFT_RANGE - 4).toFixed(1)}, -(modelMatrix * instanceMatrix[3]).z);`)
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
    }
    return { geometry, material, uTime }
  }, [scene, q])
  const items = useMemo(() => {
    const r = rng(7)
    return Array.from({ length: Math.round(6500 * quality) }, (_, i) => {
      const d = 1.2 + r() ** 1.7 * 26
      const x = i % 4 ? 10.6 + d : -21.4 - d
      const z = -r() * CHUNK
      return [x, groundHeight(x, z) - 0.03, z, 0.6 + r() * 1.1, r() * TAU]
    })
  }, [quality])
  useFrame(({ clock }) => { uTime.value = clock.elapsedTime })
  const parts = useMemo(() => [{ near: geometry, far: geometry, material }], [geometry, material])
  if (lite) return null
  return <Belt items={items} parts={parts} near={0} far={TUFT_RANGE} receive={shadow > 0 && !PRESETS[tod].night} />
}

const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)
function extrudeZ(points, length) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth: length, bevelEnabled: false, steps: Math.ceil(length / 12) })
  g.translate(0, 0, -length)
  return g
}

function Furniture({ tod }) {
  const concrete = usePbr('concrete')
  const p = PRESETS[tod]
  const parts = useMemo(() => {
    // Jersey barrier
    const barrier = extrudeZ([[-0.31, 0], [0.31, 0], [0.31, 0.09], [0.13, 0.34], [0.09, 0.96], [-0.09, 0.96], [-0.13, 0.34], [-0.31, 0.09]], CHUNK)
    // W-beam guardrail profile
    const w = []
    for (let i = 0; i <= 16; i++) { const t = i / 16; w.push([-0.04 - 0.045 * Math.cos(t * TAU * 2), 0.5 + t * 0.32]) }
    const rail = extrudeZ([...w, ...w.map(([x, y]) => [x + 0.012, y]).reverse()], CHUNK)
    const post = mergeGeometries([box(0.1, 0.92, 0.06, 0.09, 0.36, 0), box(0.12, 0.2, 0.09, 0.02, 0.66, 0)])
    const reflector = box(0.02, 0.09, 0.06, -0.12, 0.66, 0)
    // Twin-arm lamp on the median
    const pole = new THREE.CylinderGeometry(0.07, 0.13, 11, 12).translate(0, 5.5 + 0.9, 0)
    const arm = (s) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 11.6], [0.5 * s, 12.15], [1.7 * s, 12.4], [3.1 * s, 12.5]].map(([x, y]) => new THREE.Vector3(x, y, 0))), 14, 0.05, 8)
    const lamp = mergeGeometries([pole, arm(1), arm(-1), box(0.95, 0.1, 0.3, 3.3, 12.5, 0), box(0.95, 0.1, 0.3, -3.3, 12.5, 0)].map((g) => { const n = g.index ? g.toNonIndexed() : g; return n }))
    const led = mergeGeometries([box(0.75, 0.03, 0.22, 3.3, 12.44, 0), box(0.75, 0.03, 0.22, -3.3, 12.44, 0)])
    // Soft-tipped delineator posts on the far shoulder
    const marker = box(0.1, 1.05, 0.05, 0, 0.5, 0)
    return { barrier, rail, post, reflector, lamp, led, marker }
  }, [])
  const q = useQ()
  const mats = useMemo(() => {
    if (q.lite) return { conc: liteMaterial({ map: concrete.map, color: '#c9c5bd' }), steel: liteMaterial({ color: '#8f979c', gloss: 0.5, side: THREE.DoubleSide }), pole: liteMaterial({ color: '#7f878d', gloss: 0.4 }), amber: liteMaterial({ color: '#ff9a1f', emissive: '#5a2a00' }), led: liteMaterial({ color: '#fff', emissive: '#ffd9a0' }), white: liteMaterial({ color: '#e8e8e4' }) }
    const conc = matte(q, { map: concrete.map, normalMap: concrete.normalMap, roughness: 1, color: '#c9c5bd', envMapIntensity: 0.6 })
    const steel = new THREE.MeshStandardMaterial({ color: '#a9b0b5', metalness: 0.85, roughness: 0.38 })
    const pole = new THREE.MeshStandardMaterial({ color: '#7f878d', metalness: 0.75, roughness: 0.45 })
    const amber = new THREE.MeshStandardMaterial({ color: '#ff9a1f', emissive: '#ff7a00', emissiveIntensity: 0.5 })
    const led = new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#ffd9a0', emissiveIntensity: 0 })
    const white = new THREE.MeshStandardMaterial({ color: '#e8e8e4', roughness: 0.6 })
    return { conc, steel, pole, amber, led, white }
  }, [concrete, q])
  if (!q.lite) {
    mats.led.emissiveIntensity = p.lamps * 14
    mats.amber.emissiveIntensity = 0.35 + p.night * 2.2
  }

  const at = useMemo(() => {
    const every = (step, x, y = 0, ry = 0) => Array.from({ length: CHUNK / step }, (_, i) => [x, y, -i * step - step / 2, 1, ry])
    return {
      posts: [...every(4, 10.0), ...every(4, -20.95, 0, Math.PI)],
      refl: [...every(12, 10.0), ...every(12, -20.95, 0, Math.PI)],
      lamps: every(40, -6.85),
      markers: every(48, 10.75, -0.05),
    }
  }, [])

  return slots.map((k) => (
    <group key={k} position-z={-k * CHUNK}>
      <mesh geometry={parts.barrier} material={mats.conc} position-x={-6.85} castShadow={k < 2 && !q.lite} receiveShadow />
      <mesh geometry={parts.rail} material={mats.steel} position-x={10.0} castShadow={k < 2 && !q.lite} receiveShadow />
      <mesh geometry={parts.rail} material={mats.steel} position={[-20.95, 0, -CHUNK]} rotation-y={Math.PI} />
      <Instances geometry={parts.post} material={mats.steel} items={at.posts} cast={k < 2 && !q.lite} />
      <Instances geometry={parts.reflector} material={mats.amber} items={at.refl} />
      <Instances geometry={parts.marker} material={mats.white} items={at.markers} />
      <Instances geometry={parts.lamp} material={mats.pole} items={at.lamps} cast={k < 2 && !q.lite} />
      <Instances geometry={parts.led} material={mats.led} items={at.lamps} />
    </group>
  ))
}

// Real lights ride along with the nearest lamp heads after dark.
function LampLights({ tod }) {
  const g = useRef()
  const on = PRESETS[tod].lamps > 0.5 ? 1 : 0
  const { lamps } = useQ()
  const targets = useMemo(() => Array.from({ length: 5 }, () => new THREE.Object3D()), [])
  useFrame(() => {
    bend.value.w = on && !lamps ? 0.85 : 0
    if (g.current) g.current.position.z = (live.scroll % 40) - 20
  })
  if (!on) return null
  return (
    <group ref={g}>
      {targets.map((t, i) => (
        <group key={i} position={[-3.1, 0, 20 - i * 40 + 20]}>
          <primitive object={t} position={[3.4, 0, 0]} />
          {lamps && <spotLight target={t} position={[0, 12.4, 0]} color="#ffc98a" intensity={900} distance={48} angle={1.12} penumbra={0.9} decay={1.7} />}
          <sprite position={[0, 12.35, 0]} scale={[4.5, 4.5, 1]}>
            <spriteMaterial map={glowTexture()} color="#ffbe78" transparent opacity={0.6 * on} blending={THREE.AdditiveBlending} depthWrite={false} />
          </sprite>
        </group>
      ))}
    </group>
  )
}

function signTexture(draw, w, h, bg) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')
  g.fillStyle = bg; g.fillRect(0, 0, w, h)
  g.strokeStyle = '#fff'; g.lineWidth = 10
  g.beginPath(); g.roundRect(16, 16, w - 32, h - 32, 26); g.stroke()
  g.fillStyle = '#fff'; g.textBaseline = 'middle'
  draw(g)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 16
  return t
}
const F = '"Saira Variable", "Arial Narrow", Arial, sans-serif'

function Rare({ period, offset, children }) {
  const ref = useRef()
  useFrame(() => { ref.current.position.z = ((live.scroll + offset) % period) - period + 60 })
  return <group ref={ref}>{children}</group>
}

function Signs({ tod }) {
  const conc = usePbr('concrete')
  const lit = PRESETS[tod].night ? 0.55 : 0.06
  const tex = useMemo(() => ({
    a: signTexture((g) => {
      g.font = `600 96px ${F}`; g.fillText('Bengaluru', 70, 130); g.fillText('Mysuru', 70, 260)
      g.textAlign = 'right'; g.fillText('24', 954, 130); g.fillText('118', 954, 260)
      g.font = `600 58px ${F}`; g.textAlign = 'left'; g.fillText('NH 275', 70, 370)
    }, 1024, 440, '#0b5d3b'),
    b: signTexture((g) => {
      g.font = `600 92px ${F}`; g.fillText('Rest area', 70, 130)
      g.font = `600 78px ${F}`; g.fillText('Tired? Take a break', 70, 270); g.font = `600 58px ${F}`; g.fillText('2 km', 70, 372)
    }, 1024, 440, '#12488f'),
    s: signTexture((g) => { g.textAlign = 'center'; g.font = `700 150px ${F}`; g.fillText('SOS', 180, 150); g.font = `600 58px ${F}`; g.fillText('Emergency bay', 180, 270, 300) }, 360, 360, '#d2571a'),
  }), [])
  const { lite } = useQ()
  const steel = useMemo(() => (lite ? liteMaterial({ color: '#7d858b', gloss: 0.4 }) : new THREE.MeshStandardMaterial({ color: '#8b9298', metalness: 0.8, roughness: 0.42 })), [lite])
  const face = (map) => lite ? <meshBasicMaterial map={map} color={PRESETS[tod].night ? '#888' : '#ddd'} /> : <meshStandardMaterial map={map} emissiveMap={map} emissive="#fff" emissiveIntensity={lit} roughness={0.5} />
  const Panel = ({ x, y, w, h, map }) => (
    <group position={[x, y, 0]}>
      <mesh castShadow position-z={-0.05}><boxGeometry args={[w + 0.06, h + 0.06, 0.07]} /><primitive object={steel} attach="material" /></mesh>
      <mesh><planeGeometry args={[w, h]} />{face(map)}</mesh>
    </group>
  )
  return (
    <>
      <Rare period={960} offset={760}>
        {[[-6.85, 8.1], [11.1, 8.1]].map(([x, h]) => <mesh key={x} position={[x, h / 2, 0]} material={steel} castShadow><boxGeometry args={[0.36, h, 0.36]} /></mesh>)}
        {[7.0, 8.1].map((y) => <mesh key={y} position={[2.35, y, -0.3]} material={steel} castShadow><boxGeometry args={[17.8, 0.14, 0.14]} /></mesh>)}
        {Array.from({ length: 17 }, (_, i) => <mesh key={i} position={[-5.7 + i * 1.02, 7.55, -0.3]} rotation-z={i % 2 ? 0.75 : -0.75} material={steel}><boxGeometry args={[0.07, 1.5, 0.07]} /></mesh>)}
        <Panel x={-1.7} y={7.6} w={5.6} h={2.4} map={tex.a} />
        <Panel x={5.4} y={7.6} w={5.6} h={2.4} map={tex.b} />
      </Rare>
      <Rare period={480} offset={110}>
        <mesh position={[11.3, 1.3, 0]} material={steel} castShadow><cylinderGeometry args={[0.05, 0.05, 2.7, 10]} /></mesh>
        <Panel x={11.3} y={2.9} w={0.95} h={0.95} map={tex.s} />
        <mesh position={[11.3, 1.15, 0.1]} castShadow><boxGeometry args={[0.36, 0.55, 0.24]} /><meshStandardMaterial color="#e0671c" roughness={0.5} /></mesh>
      </Rare>
      <Rare period={1440} offset={260}>
        <Overpass conc={conc} />
      </Rare>
    </>
  )
}

function Overpass({ conc }) {
  const q = useQ()
  const { lite } = q
  const mat = useMemo(() => (lite ? liteMaterial({ map: conc.map, color: '#bdb8ae' }) : matte(q, { map: conc.map, normalMap: conc.normalMap, roughness: 0.95, color: '#bdb8ae' })), [conc, lite, q])
  return (
    <group>
      <mesh position={[-5.4, 7.6, 0]} material={mat} castShadow receiveShadow><boxGeometry args={[92, 1.1, 10]} /></mesh>
      {[-5.2, 5.2].map((z) => <mesh key={z} position={[-5.4, 8.6, z * 0.95]} material={mat} castShadow><boxGeometry args={[92, 0.95, 0.24]} /></mesh>)}
      {[-3.4, 0, 3.4].map((z) => <mesh key={z} position={[-5.4, 6.75, z]} material={mat} castShadow><boxGeometry args={[60, 0.7, 0.7]} /></mesh>)}
      {[13.2, -24].map((x) => [-3, 0, 3].map((z) => <mesh key={`${x}${z}`} position={[x, 3.2, z]} material={mat} castShadow><cylinderGeometry args={[0.48, 0.48, 6.9, 20]} /></mesh>))}
      {[-3, 3].map((z) => <mesh key={z} position={[-6.85, 3.7, z]} material={mat} castShadow><cylinderGeometry args={[0.4, 0.4, 5.6, 20]} /></mesh>)}
    </group>
  )
}

export default function Scenery({ tod }) {
  const moving = useRef()
  useFrame(() => { moving.current.position.z = live.scroll % CHUNK })
  return (
    <>
      <group ref={moving}>
        <Ground tod={tod} />
        <Furniture tod={tod} />
      </group>
      <Trees tod={tod} />
      <GrassTufts tod={tod} />
      <LampLights tod={tod} />
      <Signs tod={tod} />
    </>
  )
}
