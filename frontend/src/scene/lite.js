import * as THREE from 'three'
import { bend } from './live'

// One very cheap material for CPU mode: lighting and fog per vertex, one
// texture read and a tone curve per pixel.
export const sky = {
  uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color() }, uSkyC: { value: new THREE.Color() },
  uGndC: { value: new THREE.Color() }, uFogC: { value: new THREE.Color() }, uFogD: { value: 0.002 }, uExp: { value: 1 },
}
export function lightLite(p) {
  sky.uSun.value.set(...p.sunDir).normalize()
  sky.uSunC.value.set(p.sunColor).multiplyScalar(p.sunIntensity * 0.3)
  sky.uSkyC.value.set(p.hemi[0]).multiplyScalar(p.lite)
  sky.uGndC.value.set(p.hemi[1]).multiplyScalar(p.lite * 0.7)
  sky.uFogC.value.set(p.fog)
  sky.uFogD.value = p.fogDensity
  sky.uExp.value = p.exposure
}
export const LITE_TONE = 'vec3 lt(vec3 c){ c *= uExp; return sqrt(clamp(c * (2.51 * c * .36 + .03) / (c * .6 * (2.43 * c * .6 + .59) + .14), 0., 1.)); }'

export function liteMaterial({ map = null, color = '#fff', vertexColors = false, alphaTest = 0, side = THREE.FrontSide, gloss = 0, emissive = null, uniforms = {}, vPars = '', vMain = '', fPars = '', fMain = '', upNormals = false, repeat = [1, 1] }) {
  const m = new THREE.ShaderMaterial({
    side, vertexColors, fog: false,
    uniforms: { ...sky, uBend: bend, map: { value: map }, uCol: { value: new THREE.Color(color) }, uEmit: { value: new THREE.Color(emissive ?? '#000') }, uRep: { value: new THREE.Vector2(...repeat) }, ...uniforms },
    vertexShader: `#include <common>
      ${vertexColors ? '' : ''}uniform vec3 uSun, uSunC, uSkyC, uGndC, uFogC; uniform float uFogD; uniform vec2 uRep;
      varying vec3 vL, vS; varying vec2 vU; varying float vF; ${vertexColors ? 'varying vec4 vC;' : ''} ${vPars}
      void main(){
        vec3 transformed = position, nn = normal; vU = uv * uRep; ${vertexColors ? 'vC = vec4(color.rgb, 1.);' : ''} float gl0 = ${gloss.toFixed(2)};
        ${vMain}
        #include <project_vertex>
        #ifdef USE_INSTANCING
          nn = mat3(instanceMatrix) * nn;
        #endif
        nn = normalize(mat3(modelMatrix) * nn);
        ${upNormals ? 'nn = vec3(0., 1., 0.);' : ''}
        vL = uSunC * max(dot(nn, uSun), 0.) + mix(uGndC, uSkyC, nn.y * .5 + .5);
        vec4 wp = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        vec3 ww = (modelMatrix * wp).xyz; vL += lampGlow(ww) * .8;
        vec3 e = normalize(ww - cameraPosition), r = reflect(e, nn);
        float fr = gl0 * (.08 + .92 * pow(max(1. - abs(dot(e, nn)), 0.), 4.));
        vS = fr * mix(uGndC * .5, mix(uFogC * 1.4, uSkyC * 1.3, clamp(r.y * 2., 0., 1.)), smoothstep(-.1, .06, r.y)) + gl0 * uSunC * pow(max(dot(r, uSun), 0.), 60.);
        float z = mvPosition.z * uFogD; vF = 1. - exp(-z * z);
      }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 uCol, uEmit, uFogC; uniform float uExp;
      varying vec3 vL, vS; varying vec2 vU; varying float vF; ${vertexColors ? 'varying vec4 vC;' : ''} ${fPars}
      ${LITE_TONE}
      void main(){
        vec3 alb = uCol; vec3 emit = uEmit; ${vertexColors ? 'alb *= vC.rgb;' : ''}
        ${map ? `vec4 tx = texture2D(map, vU); ${alphaTest ? `if (tx.a < ${alphaTest.toFixed(2)}) discard;` : ''} alb *= tx.rgb;` : ''}
        ${fMain}
        gl_FragColor = vec4(lt(mix(alb * vL + vS + emit, uFogC, vF)), 1.);
      }`,
  })
  m.onBeforeCompile = () => {}
  m.customProgramCacheKey = () => vMain + fMain + vPars + fPars
  return m
}
