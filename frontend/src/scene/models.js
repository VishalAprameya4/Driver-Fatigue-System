import * as THREE from 'three'
import { useGLTF } from '@react-three/drei'
import { useLoader } from '@react-three/fiber'
import { bend } from './live'
import { liteMaterial } from './lite'

export const MODEL = (n) => `/assets/models/${n}.glb`
// Draco off, meshopt on: every model ships in the bundle, nothing is fetched online.
export const useModel = (n) => useGLTF(MODEL(n), false, true)

// ── Traffic vehicles ─────────────────────────────────────────────────────────
// Each file holds two detail levels, each one opaque mesh and one glass mesh.
// Colour and finish live on the vertices, so bodywork is sharp at any size.
class VehicleLoader extends THREE.Loader {
  load(url, done, _progress, fail) {
    (async () => {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`${url}: ${res.status}`)
      const raw = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      const n = new DataView(raw).getUint32(0, true)
      const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, n)))
      let at = 4 + n
      const take = (Type, len) => { const a = new Type(raw.slice(at, at + len * Type.BYTES_PER_ELEMENT)); at += len * Type.BYTES_PER_ELEMENT; return a }
      const geos = head.lods.map(([v, i]) => {
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(take(Int16Array, v * 3), (x) => x / 6000), 3))
        const nrm = take(Int8Array, v * 3)
        const n4 = new Int8Array(v * 4)
        for (let k = 0; k < v; k++) { n4[k * 4] = nrm[k * 3]; n4[k * 4 + 1] = nrm[k * 3 + 1]; n4[k * 4 + 2] = nrm[k * 3 + 2] }
        g.setAttribute('normal', new THREE.BufferAttribute(n4, 4, true))
        // Stored with a square-root curve for precision in the darks.
        const c = take(Uint8Array, v * 4)
        g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from(c, (x, k) => (k % 4 === 3 ? x / 255 : (x / 255) ** 2)), 4))
        g.setAttribute('kind', new THREE.BufferAttribute(take(Uint8Array, v * 4), 4))
        g.setIndex(new THREE.BufferAttribute(take(Uint32Array, i), 1))
        g.computeBoundingSphere()
        return g
      })
      return { near: geos[0], glass: geos[1], far: geos[2], axles: head.axles, size: head.size }
    })().then(done, fail)
  }
}
export const VEHICLES = ['tesla', 'corolla', 'v60', 'tucson', 'ioniq', 'van', 'truck']
const veh = (n) => `/assets/vehicles/${n}.veh`
export const useVehicleModel = (n) => useLoader(VehicleLoader, veh(n))

export const preloadModels = () => {
  ['ego', 'trees', 'grass'].forEach((n) => useGLTF.preload(MODEL(n), false, true))
  VEHICLES.forEach((n) => useLoader.preload(VehicleLoader, veh(n)))
}

const SPIN_PARS = 'attribute vec4 kind; uniform float uSpin; uniform vec2 uAxle[3];'
// Wheels turn in the vertex shader, so a whole car stays one draw call.
const SPIN = (v, about) => `
  if (kind.w > .5) {
    vec2 ax = kind.w < 1.5 ? uAxle[0] : kind.w < 2.5 ? uAxle[1] : uAxle[2];
    float cs = cos(uSpin), sn = sin(uSpin); vec2 q = ${v}.yz${about ? ' - ax' : ''};
    ${v}.yz = vec2(q.x * cs + q.y * sn, -q.x * sn + q.y * cs)${about ? ' + ax' : ''};
  }`
const GLOW = `
  float kd = floor(vK.z + .5);
  float on = kd == 2. ? uLamp.x : kd == 3. ? uLamp.y : kd == 4. ? uLamp.z : kd == 5. ? uTurn.x : kd == 6. ? uTurn.y : 0.;
  vec3 lampC = kd == 4. ? vec3(1., .95, .86) : kd >= 5. ? vec3(1., .42, .03) : vec3(1., .045, .02);`

export function vehicleMaterials(model, paint, q) {
  const axles = Array.from({ length: 3 }, (_, i) => new THREE.Vector2(...(model.axles[i] ?? model.axles[0])))
  const u = { uSpin: { value: 0 }, uAxle: { value: axles }, uPaint: { value: new THREE.Color(paint) }, uLamp: { value: new THREE.Vector3() }, uTurn: { value: new THREE.Vector2() }, uSteer: { value: 0 } }
  if (q.lite) {
    const body = liteMaterial({
      vertexColors: true, gloss: 1, uniforms: u,
      vPars: `${SPIN_PARS} uniform float uSteer; varying vec4 vK; uniform vec3 uPaint;`,
      vMain: `${SPIN('transformed', true)} ${SPIN('nn', false)} if (uSteer != 0. && abs(kind.w - 1.) < .1) { float cs = cos(uSteer), sn = sin(uSteer); vec2 pv = vec2(sign(position.x) * .976, uAxle[0].y), q = transformed.xz - pv; transformed.xz = vec2(q.x * cs + q.y * sn, -q.x * sn + q.y * cs) + pv; nn.xz = vec2(nn.x * cs + nn.z * sn, -nn.x * sn + nn.z * cs); } vK = kind; if (abs(kind.z - 1.) < .1) vC.rgb = uPaint; gl0 = 1. - kind.x / 255.;`,
      fPars: 'varying vec4 vK; uniform vec3 uLamp; uniform vec2 uTurn;',
      fMain: `${GLOW} emit += lampC * on * .5;`,
    })
    return { body, glass: null, u }
  }
  const M = q.physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial
  const body = new M({ vertexColors: true, roughness: 1, metalness: 1, envMapIntensity: 1.15, ...(q.physical ? { clearcoat: 1, clearcoatRoughness: 0.04 } : {}) })
  body.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uBend: bend })
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${SPIN_PARS} varying vec4 vK;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${SPIN('objectNormal', false)} vK = kind;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SPIN('transformed', true)}`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vK; uniform vec3 uPaint, uLamp; uniform vec2 uTurn;')
      .replace('#include <color_fragment>', `#include <color_fragment>\n${GLOW} float isPaint = step(abs(kd - 1.), .1); diffuseColor.rgb *= mix(vec3(1.), uPaint, isPaint); diffuseColor.a = 1.;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vK.x / 255., .3, isPaint);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(vK.y / 255., .25, isPaint);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += lampC * on;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n material.clearcoat *= isPaint;\n#endif')
  }
  const glass = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.04, metalness: 0, envMapIntensity: 1.5, depthWrite: false })
  return { body, glass, u }
}
