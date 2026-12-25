import { useMemo } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { CHUNK, bend, live } from './live'
import { PRESETS } from './presets'

export function usePbr(name, repeat) {
  const gl = useThree((s) => s.gl)
  const maps = useLoader(THREE.TextureLoader, ['diff', 'nor_gl', 'rough'].map((k) => `/assets/tex/${name}_${k}.webp`))
  return useMemo(() => {
    maps.forEach((t, i) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.anisotropy = gl.capabilities.getMaxAnisotropy()
      if (repeat) t.repeat.set(...repeat)
      t.colorSpace = i === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace
      t.needsUpdate = true
    })
    return { map: maps[0], normalMap: maps[1], roughnessMap: maps[2] }
  }, [maps, gl, repeat])
}

// One surface for both carriageways. Lane paint, tyre wear, tar seams, rumble
// strips and standing water are drawn in the shader so they stay crisp.
export default function Road({ tod }) {
  const pbr = usePbr('asphalt')
  const uniforms = useMemo(() => ({ uScroll: { value: 0 }, uWet: { value: 0 } }), [])
  uniforms.uWet.value = PRESETS[tod].wet

  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ ...pbr, normalScale: new THREE.Vector2(1.1, 1.1), envMapIntensity: 0.9 })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms, { uBend: bend })
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uScroll; varying vec2 vRoad;')
        .replace('#include <uv_vertex>', `
          vRoad = vec2(position.x, position.z - uScroll);
          vMapUv = vNormalMapUv = vRoughnessMapUv = vRoad / 5.0;`)
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vRoad; uniform float uWet; float gPaint, gPuddle;
          float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
          float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
            return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
          // z-periodic noise so the pattern never pops when the scroll wraps
          float pn(vec2 p, float s){ float n = ${CHUNK.toFixed(1)} * s; vec2 q = vec2(p.x * s, mod(p.y * s, n)); float a = vn(q), b = vn(q - vec2(0., n));
            return mix(a, b, smoothstep(n - 1., n, q.y)); }
          float line(float x, float c, float w){ float a = fwidth(x) * .9 + .004; return 1. - smoothstep(w - a, w + a, abs(x - c)); }
          float dash(float z, float len){ float m = mod(z, 12.); float a = fwidth(z) + .02; return smoothstep(0., a, m) * (1. - smoothstep(len, len + a, m)); }`)
        .replace('#include <map_fragment>', `
          float X = vRoad.x, Z = vRoad.y;
          vec3 a1 = texture2D(map, vMapUv).rgb, a2 = texture2D(map, vMapUv * .37 + .31).rgb;
          vec3 tar = mix(a1, a2, .4);
          float macro = pn(vRoad, .1) * .6 + pn(vRoad, .5) * .4;
          tar *= .62 + macro * .5;
          float own = step(-6.2, X);
          float lx = own > .5 ? mod(X + 1.8 + 7.2, 3.6) - 1.8 : mod(X + 8.6 + 1.8 + 7.2, 3.6) - 1.8;
          float onLane = own > .5 ? step(abs(X), 5.35) : step(-17.5, X);
          float wear = exp(-pow((abs(lx) - .82) / .34, 2.)) * onLane;
          tar *= 1. - wear * .2;
          tar *= 1. - onLane * exp(-lx * lx / .06) * .13 * pn(vRoad, .25);
          float shoulder = smoothstep(5.5, 5.7, X) * own;
          tar = mix(tar, tar * vec3(1.22, 1.2, 1.17) + .012, shoulder * .75);
          float seam = line(X + .22 * sin(Z * .21) * pn(vRoad, .1), 1.78, .022) + line(X, -5.42, .02);
          seam += line(X + .5 * pn(vRoad, .5) + .3 * sin(Z * .13), -2.9, .025) * step(.62, pn(vec2(0., Z), .05));
          tar *= 1. - clamp(seam, 0., 1.) * .5;
          float joint = 1. - smoothstep(.0, .03, abs(mod(Z, 60.) - 30.) - .02);
          tar *= 1. - joint * .4;
          float rumble = step(5.62, X) * step(X, 6.02) * smoothstep(.35, .5, abs(fract(Z * 2.5) - .5) * 2.);
          tar *= 1. - rumble * .45;
          float w = line(X, -5.2, .075) + line(X, 9.35, .075) + line(X, -17.6, .075);
          float y = line(X, 5.4, .085) + line(X, -7.45, .075);
          w += (line(X, -1.8, .07) + line(X, 1.8, .07) + line(X, -10.4, .07) + line(X, -14., .07)) * dash(Z, 4.);
          float chipped = smoothstep(.18, .5, a1.g * 1.8 + pn(vRoad, 4.) * .45 + pn(vRoad, .5) * .25);
          w = clamp(w, 0., 1.) * chipped; y = clamp(y, 0., 1.) * chipped;
          gPaint = max(w, y);
          vec3 col = mix(tar, vec3(.74, .75, .74), w * .92);
          col = mix(col, vec3(.8, .52, .07), y * .92);
          gPuddle = uWet * smoothstep(.5, .86, pn(vRoad * vec2(1., .3), .5) * .55 + pn(vRoad, 2.) * .2 + wear * .3);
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
  }, [pbr, uniforms])

  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(31.2, 760, 8, 300)
    g.rotateX(-Math.PI / 2)
    g.translate(-5.4, 0, -330)
    return g
  }, [])

  useFrame(() => { uniforms.uScroll.value = live.scroll % CHUNK })
  return <mesh geometry={geometry} material={material} receiveShadow frustumCulled={false} />
}
