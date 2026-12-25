// Every mode draws at least 1080 lines. Modes trade lighting and detail, never resolution.
export const MIN_LINES = 1080
export const QUALITY = {
  high: { label: 'High', hint: 'Full lighting at your screen’s own resolution. Best on an NVIDIA or AMD card.', lines: 1600, post: true, shadow: 4096, area: [56, 60], trees: 1, nearTrees: 50, midTrees: 125, aniso: 16, lod: 42, physical: true, lamps: true },
  balanced: { label: 'Balanced', hint: '1080p with real shadows and simpler lighting. Best on built-in graphics.', lines: 1080, post: false, shadow: 2048, area: [38, 44], trees: 0.6, nearTrees: 30, midTrees: 62, aniso: 4, lod: 11, physical: false, lamps: false },
  cpu: { label: 'CPU', hint: 'Runs without a graphics card. Still 1080p, with basic lighting and no live shadows.', lines: 1080, post: false, shadow: 0, area: [38, 44], trees: 0.35, nearTrees: 0, midTrees: 22, aniso: 1, lod: 10, physical: false, lamps: false, lite: true },
}
export const QUALITY_IDS = Object.keys(QUALITY)

// Pixel ratio for a canvas of the given CSS height.
export function pixelRatio(q, cssHeight, deviceRatio) {
  const h = Math.max(1, cssHeight)
  return Math.max(MIN_LINES / h, Math.min(deviceRatio || 1, q.lines / h))
}

export function gpu() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' })
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return name
  } catch {
    return ''
  }
}
export function startingQuality() {
  const name = gpu()
  if (!name || /swiftshader|llvmpipe|basic render|warp/i.test(name)) return 'cpu'
  return /nvidia|geforce|radeon rx|apple m/i.test(name) ? 'high' : 'balanced'
}
