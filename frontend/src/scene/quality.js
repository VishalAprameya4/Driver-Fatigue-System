export const QUALITY = {
  high: { label: 'High', dpr: 1.5, shadow: 4096, trees: 1, ao: true },
  medium: { label: 'Medium', dpr: 1, shadow: 2048, trees: 0.6, ao: false },
  low: { label: 'Low', dpr: 0.75, shadow: 1024, trees: 0.25, ao: false },
}

// Laptops often hand the browser their integrated GPU, so start where it can keep up.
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
export const startingQuality = () => (/nvidia|geforce|radeon rx|apple m/i.test(gpu()) ? 'high' : 'medium')
