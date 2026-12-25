import * as THREE from 'three'

export { LANES } from '../lanes'
export const CHUNK = 240
export const CHUNKS = 5

// Mutable frame state. Telemetry arrives at 20 Hz; the scene eases between
// snapshots every frame without re-rendering React.
export const live = {
  active: false,
  v: {},
  x: 0,
  heading: 0,
  steer: 0,
  speed: 62,
  accel: 0,
  scroll: 0,
  blink: false,
  lead: null,
  view: 'chase',
  orbit: { yaw: 0, pitch: 0, dragging: false },
}

const AUTO_MODES = new Set(['SLEEP_ASSIST', 'AUTONOMOUS_BRAKE', 'SAFE_PARK_SCAN', 'SAFE_PARK_MERGE', 'PARKED_SAFE'])
export const isAutonomous = (v) => AUTO_MODES.has(v?.control_mode)

export const damp = THREE.MathUtils.damp

// ── Road curvature ───────────────────────────────────────────────────────────
// The simulator drives a straight road. The renderer bends distant geometry so
// the highway sweeps and rolls, while everything beside the car stays exact.
export const bend = { value: new THREE.Vector2() }

const BEND = /* glsl */ `
  { float bz = mvPosition.z; mvPosition.x += uBend.x * bz * bz; mvPosition.y += uBend.y * bz * bz; }
`
THREE.ShaderChunk.common += '\nuniform vec2 uBend;\n'
THREE.ShaderChunk.project_vertex = /* glsl */ `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelMatrix * mvPosition;
${BEND}
mvPosition = viewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
`
THREE.ShaderChunk.worldpos_vertex = THREE.ShaderChunk.worldpos_vertex.replace(
  'worldPosition = modelMatrix * worldPosition;',
  'worldPosition = modelMatrix * worldPosition;' + BEND.replaceAll('mvPosition', 'worldPosition')
)
THREE.Material.prototype.onBeforeCompile = function (shader) {
  shader.uniforms.uBend = bend
}
export const straight = () => {}

export const bendPoint = (p) => {
  const q = p.z * p.z
  p.x += bend.value.x * q
  p.y += bend.value.y * q
  return p
}
