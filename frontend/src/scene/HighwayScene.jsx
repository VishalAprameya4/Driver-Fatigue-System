import { Suspense, memo, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, N8AO, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import './live'
import { PRESETS } from './presets'
import Atmosphere from './Atmosphere'
import Road from './Road'
import Scenery from './Scenery'
import EgoCar from './EgoCar'
import Traffic from './Traffic'
import AssistOverlay from './AssistOverlay'
import Pacer from './Pacer'
import { CameraRig, Simulation } from './Rig'
import { QUALITY, pixelRatio } from './quality'
import { QualityContext, useQ } from './context'
import { lightLite } from './lite'
import { preloadModels } from './models'

preloadModels()

function Post({ tod }) {
  return (
    <EffectComposer multisampling={4} enableNormalPass={false}>
      <N8AO halfRes aoRadius={1.6} distanceFalloff={0.6} intensity={2} quality="performance" />
      <Bloom mipmapBlur intensity={PRESETS[tod].bloom} luminanceThreshold={1.1} luminanceSmoothing={0.35} radius={0.7} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  )
}

// Compile every shader before the first visible frame, so nothing hitches later.
function Ready({ onReady }) {
  const { gl, scene, camera } = useThree()
  const { post } = useQ()
  useEffect(() => {
    let off = false
    const go = () => { if (!off) onReady() }
    const wait = setTimeout(go, 4000)
    // Shaders differ between the screen and the post-processing buffer; build the ones that will be used.
    const buffer = post ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }) : null
    const old = gl.getRenderTarget()
    if (buffer) gl.setRenderTarget(buffer)
    const done = gl.compileAsync(scene, camera)
    if (buffer) { gl.setRenderTarget(old); buffer.dispose() }
    done.then(() => setTimeout(go, 200), go)
    return () => { off = true; clearTimeout(wait) }
  }, [gl, scene, camera, post, onReady])
  return null
}

// Three.js deletes a shader once its last user leaves, and rebuilding it when the
// next car arrives stalls the picture. Holding one extra reference keeps it ready.
function KeepShaders() {
  const kept = useMemo(() => new WeakSet(), [])
  const count = useRef(0)
  useFrame(({ gl }) => {
    const { programs } = gl.info
    if (!programs || programs.length === count.current) return
    for (const p of programs) if (!kept.has(p)) { kept.add(p); p.usedTimes += 1 }
    count.current = programs.length
  })
  return null
}

function useRatio(q) {
  const get = () => pixelRatio(q, window.innerHeight, window.devicePixelRatio)
  const [ratio, set] = useState(get)
  useEffect(() => {
    const f = () => set(get())
    f()
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])
  return ratio
}

function HighwayScene({ npcs, tod, view, quality, onSlow, onReady }) {
  const q = QUALITY[quality]
  const dpr = useRatio(q)
  lightLite(PRESETS[tod])
  return (
    <Canvas
      key={quality}
      frameloop="never"
      flat={false}
      shadows={q.shadow ? { type: THREE.PCFSoftShadowMap } : false}
      dpr={dpr}
      camera={{ position: [3.2, 1.2, -6], fov: 40, near: 0.15, far: 2400 }}
      gl={{ antialias: !q.post && !q.lite, alpha: false, powerPreference: 'high-performance', stencil: false }}
      style={{ touchAction: 'none' }}
    >
      <QualityContext.Provider value={q}>
        <Exposure tod={tod} />
        <Simulation />
        <KeepShaders />
        <CameraRig view={view} />
        <Suspense fallback={null}>
          <Atmosphere key={tod} tod={tod} />
          <Road tod={tod} />
          <Scenery tod={tod} />
          <EgoCar tod={tod} view={view} />
          <Traffic npcs={npcs} tod={tod} />
          <AssistOverlay />
          <Ready onReady={onReady} />
        </Suspense>
        {q.post && <Post tod={tod} />}
      </QualityContext.Provider>
      <Pacer onSlow={onSlow} />
    </Canvas>
  )
}

function Exposure({ tod }) {
  const gl = useThree((s) => s.gl)
  const get = useThree((s) => s.get)
  useEffect(() => { if (import.meta.env.DEV) window.__r3f = get }, [get])
  // Reading shader logs forces the browser to wait for the graphics driver.
  useEffect(() => { gl.debug.checkShaderErrors = import.meta.env.DEV }, [gl])
  useEffect(() => { gl.toneMappingExposure = PRESETS[tod].exposure }, [gl, tod])
  return null
}

export default memo(HighwayScene, (a, b) => a.tod === b.tod && a.view === b.view && a.quality === b.quality && a.npcs === b.npcs)
