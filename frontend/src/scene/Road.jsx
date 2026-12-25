import { useMemo } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { CHUNK, bend, live } from './live'
import { PRESETS } from './presets'
import { noiseTexture } from './noise'
import { liteMaterial } from './lite'
import { useQ } from './context'

export function usePbr(name, repeat) {
  const gl = useThree((s) => s.gl)
  const { aniso } = useQ()
  const maps = useLoader(THREE.TextureLoader, ['diff', 'nor_gl', 'rough'].map((k) => `/assets/tex/${name}_${k}.webp`))
  return useMemo(() => {
    maps.forEach((t, i) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.anisotropy = Math.min(aniso, gl.capabilities.getMaxAnisotropy())
      if (repeat) t.repeat.set(...repeat)
      t.colorSpace = i === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace
      t.needsUpdate = true
    })
    return { map: maps[0], normalMap: maps[1], roughnessMap: maps[2] }
  }, [maps, gl, repeat, aniso])
}

// CPU mode paints the markings once into a texture that repeats every 12 m.
function liteRoad(map, uniforms) {
  const W = 2048
  const H = 512
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')
  const X = (x) => ((x + 21) / 31.2) * W
  g.fillStyle = '#7d7d7d'; g.fillRect(0, 0, W, H)
  for (const l of [-15.8, -12.2, -8.7, -3.6, 0, 3.6]) for (const s of [-0.82, 0.82]) {
    const gr = g.createLinearGradient(X(l + s - 0.5), 0, X(l + s + 0.5), 0)
    gr.addColorStop(0, '#0000'); gr.addColorStop(0.5, '#0004'); gr.addColorStop(1, '#0000')
    g.fillStyle = gr; g.fillRect(X(l + s - 0.5), 0, X(1) - X(0), H)
  }
  const bar = (x, w, col, from = 0, to = 12) => { g.fillStyle = col; g.fillRect(X(x - w), (from / 12) * H, X(2 * w) - X(0), ((to - from) / 12) * H) }
  for (const x of [-5.2, 9.35, -17.6]) bar(x, 0.075, '#f4f4f0')
  for (const x of [5.4, -7.45]) bar(x, 0.085, '#eab53c')
  for (const x of [-1.8, 1.8, -10.4, -14]) bar(x, 0.07, '#f4f4f0', 0, 4)
  const t = new THREE.CanvasTexture(c)
  t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.flipY = false
  t.anisotropy = 4
  const m = liteMaterial({
    map, gloss: 0, uniforms: { ...uniforms, tMark: { value: t } },
    vPars: 'uniform float uScroll; varying vec2 vR;', vMain: 'vR = vec2((position.x + 21.) / 31.2, (position.z - uScroll) / 12.); vU = vec2(position.x, position.z - uScroll) / 5.;',
    fPars: 'uniform sampler2D tMark; varying vec2 vR;', fMain: 'vec3 mk = texture2D(tMark, vR).rgb; alb = mix(alb * (.7 + mk * 2.2), mk * .85, smoothstep(.34, .6, mk.r));',
  })
  return m
}

// One surface for both carriageways. Lane paint, tyre wear, tar seams, rumble
// strips and standing water are drawn in the shader so they stay crisp.
export default function Road({ tod }) {
  const pbr = usePbr('asphalt')
  const uniforms = useMemo(() => ({ uScroll: { value: 0 }, uWet: { value: 0 } }), [])
  uniforms.uWet.value = PRESETS[tod].wet

  const q = useQ()
  const material = useMemo(() => {
    if (q.lite) return liteRoad(pbr.map, uniforms)
    const m = q.post
      ? new THREE.MeshStandardMaterial({ ...pbr, normalScale: new THREE.Vector2(1.1, 1.1), envMapIntensity: 0.9 })
      : new THREE.MeshPhongMaterial({ map: pbr.map, normalMap: pbr.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), specular: '#4a4038', shininess: PRESETS[tod].wet ? 90 : 26 })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms, { uBend: bend, tNoise: { value: noiseTexture() } })
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uScroll; varying vec2 vRoad;')
        .replace('#include <uv_vertex>', `
          vRoad = vec2(position.x, position.z - uScroll);
          vMapUv = vNormalMapUv = vRoad / 5.0;
          #ifdef USE_ROUGHNESSMAP
            vRoughnessMapUv = vMapUv;
          #endif
`)
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vRoad; uniform float uWet; float gPaint, gPuddle;
          uniform sampler2D tNoise;
          // Every scale divides the ${CHUNK} m loop exactly, so nothing jumps when the road wraps.
          float big(vec2 p){ return texture2D(tNoise, p / 120.).r; }
          float mid(vec2 p){ return texture2D(tNoise, p / 40.).r; }
          float fine(vec2 p){ return texture2D(tNoise, p / 4.).r; }
          float aX;
          float line(float x, float c, float w){ float a = aX; return 1. - smoothstep(w - a, w + a, abs(x - c)); }
          float dash(float z, float len, float a){ float m = mod(z, 12.); return smoothstep(0., a, m) * (1. - smoothstep(len, len + a, m)); }`)
        .replace('#include <map_fragment>', `
          float X = vRoad.x, Z = vRoad.y; aX = fwidth(X) * .9 + .004; float aZ = fwidth(Z) + .02;
          vec3 a1 = texture2D(map, vMapUv).rgb;
          vec3 tar = ${q.post ? 'mix(a1, texture2D(map, vMapUv * .375 + .31).rgb, .4)' : 'a1'};
          float nM = mid(vRoad), nF = fine(vRoad);
          float macro = big(vRoad) * .6 + nM * .4;
          tar *= .62 + macro * .5;
          float own = step(-6.2, X);
          float lx = own > .5 ? mod(X + 1.8 + 7.2, 3.6) - 1.8 : mod(X + 8.6 + 1.8 + 7.2, 3.6) - 1.8;
          float onLane = own > .5 ? step(abs(X), 5.35) : step(-17.5, X);
          float wd = (abs(lx) - .82) / .34; float wear = exp(-wd * wd) * onLane;
          tar *= 1. - wear * .2;
          tar *= 1. - onLane * exp(-lx * lx / .06) * .13 * nM;
          float shoulder = smoothstep(5.5, 5.7, X) * own;
          tar = mix(tar, tar * vec3(1.22, 1.2, 1.17) + .012, shoulder * .75);
          float seam = line(X + .22 * sin(Z * .20943951) * macro, 1.78, .022) + line(X, -5.42, .02);
          seam += line(X + .5 * nM + .3 * sin(Z * .13089969), -2.9, .025) * step(.6, texture2D(tNoise, vec2(.5, Z / 240.)).r);
          tar *= 1. - clamp(seam, 0., 1.) * .5;
          float joint = 1. - smoothstep(.0, .03, abs(mod(Z, 60.) - 30.) - .02);
          tar *= 1. - joint * .4;
          float rumble = step(5.62, X) * step(X, 6.02) * smoothstep(.35, .5, abs(fract(Z * 2.5) - .5) * 2.);
          tar *= 1. - rumble * .45;
          // Paint only exists near its line; skip the maths elsewhere.
          float w = line(X, -5.2, .075) + line(X, 9.35, .075) + line(X, -17.6, .075);
          float y = line(X, 5.4, .085) + line(X, -7.45, .075);
          w += (line(X, -1.8, .07) + line(X, 1.8, .07) + line(X, -10.4, .07) + line(X, -14., .07)) * dash(Z, 4., aZ);
          float chipped = smoothstep(.18, .5, a1.g * 1.8 + nF * .45 + nM * .25);
          w = clamp(w, 0., 1.) * chipped; y = clamp(y, 0., 1.) * chipped;
          gPaint = max(w, y);
          vec3 col = mix(tar, vec3(.74, .75, .74), w * .92);
          col = mix(col, vec3(.8, .52, .07), y * .92);
          gPuddle = uWet * smoothstep(.5, .86, texture2D(tNoise, vRoad * vec2(1. / 32., 1. / 120.)).r * .55 + fine(vRoad / 2.) * .2 + wear * .3);
          col *= 1. - uWet * .28 - gPuddle * .25;
          diffuseColor.rgb *= col;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor * .95, .55, gPaint * .7);
          roughnessFactor = mix(roughnessFactor, .3, uWet * .8);
          roughnessFactor = mix(roughnessFactor, .13, gPuddle);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          normal = normalize(mix(normal, nonPerturbedNormal, max(gPuddle * .95, uWet * .35)));`)
    }
    return m
  }, [pbr, uniforms, q, tod])

  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(31.2, 760, 8, 300)
    g.rotateX(-Math.PI / 2)
    g.translate(-5.4, 0, -330)
    return g
  }, [])

  useFrame(() => { uniforms.uScroll.value = live.scroll % CHUNK })
  return <mesh geometry={geometry} material={material} receiveShadow={!q.lite} frustumCulled={false} renderOrder={2} />
}
