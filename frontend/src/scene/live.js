import * as THREE from 'three'

export { LANES } from '../lanes'
export const CHUNK = 240
export const CHUNKS = 5

// Mutable frame state. Telemetry arrives at 20 Hz; the scene eases between
// snapshots every frame without re-rendering React.
export const live = {
  active: false,
  v: {},
  npcs: new Map(),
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
// z and w carry the streetlight position and brightness for modes that fake them.
export const bend = { value: new THREE.Vector4() }

const BEND = /* glsl */ `
  { float bz = mvPosition.z; mvPosition.x += uBend.x * bz * bz; mvPosition.y += uBend.y * bz * bz; }
`
THREE.ShaderChunk.common += `
uniform vec4 uBend;
vec3 lampGlow(vec3 w) {
  float a = .5 + .5 * cos((w.z - uBend.z) * .15707963);
  float dx = (w.x + 6.85) / 13.;
  float across = exp(-dx * dx);
  return vec3(1., .66, .36) * (uBend.w * (.22 + .78 * a * a) * across / (1. + .02 * w.y * w.y));
}
`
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
// Shadows fade out at the edge of their area instead of stopping at a line.
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  'return mix( 1.0, shadow, shadowIntensity );',
  'vec2 eg = abs( shadowCoord.xy - 0.5 ) * 2.0; return mix( 1.0, shadow, shadowIntensity * ( 1.0 - smoothstep( 0.82, 0.98, max( eg.x, eg.y ) ) ) );'
)
THREE.Material.prototype.onBeforeCompile = function (shader) {
  shader.uniforms.uBend = bend
}
THREE.ShaderChunk.lights_fragment_end += `
  if (uBend.w > 0.) reflectedLight.indirectDiffuse += diffuseColor.rgb * lampGlow(cameraPosition - transpose(mat3(viewMatrix)) * vViewPosition);
`
// One invalid pixel would be spread across the whole picture by the bloom.
THREE.ShaderChunk.opaque_fragment = `if (!(dot(outgoingLight, vec3(1.)) < 1e5)) outgoingLight = vec3(0.);
${THREE.ShaderChunk.opaque_fragment}`
export const straight = () => {}

export const bendPoint = (p) => {
  const q = p.z * p.z
  p.x += bend.value.x * q
  p.y += bend.value.y * q
  return p
}
