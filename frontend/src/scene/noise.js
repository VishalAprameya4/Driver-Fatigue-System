import * as THREE from 'three'

// Tileable value noise. Sampling a mipmapped texture is far cheaper than
// computing noise per pixel, and it stays calm in the distance.
let tex
export function noiseTexture() {
  if (tex) return tex
  const S = 256
  const data = new Uint8Array(S * S * 4)
  let seed = 9
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 8) & 0xffff) / 0xffff }
  ;[16, 32, 64, 128].forEach((n, c) => {
    const g = Float32Array.from({ length: n * n }, rnd)
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = (x / S) * n, v = (y / S) * n
      const i = Math.floor(u), j = Math.floor(v)
      let f = u - i, h = v - j
      f = f * f * (3 - 2 * f); h = h * h * (3 - 2 * h)
      const at = (a, b) => g[(b % n) * n + (a % n)]
      data[(y * S + x) * 4 + c] = 255 * ((at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - h) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * h)
    }
  })
  tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}
