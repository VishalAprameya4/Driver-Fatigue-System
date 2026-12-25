import { Suspense, memo, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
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
import { CameraRig, Simulation } from './Rig'
import { QUALITY } from './quality'
import { preloadModels } from './models'

preloadModels()


function Post({ tod, q }) {
  const p = PRESETS[tod]
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      {q.ao ? <N8AO halfRes aoRadius={1.6} distanceFalloff={0.6} intensity={2.2} quality="performance" /> : <></>}
      <Bloom mipmapBlur intensity={p.bloom} luminanceThreshold={1.1} luminanceSmoothing={0.35} radius={0.72} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.28} darkness={0.52} />
      <SMAA />
    </EffectComposer>
  )
}

function Ready({ onReady }) {
  useEffect(() => { const id = setTimeout(onReady, 250); return () => clearTimeout(id) }, [onReady])
  return null
}

function HighwayScene({ stateRef, npcs, tod, view, quality, onSlow, onReady }) {
  const q = QUALITY[quality]
  const [ratio, setRatio] = useState(1)
  const dpr = useMemo(() => Math.min(window.devicePixelRatio || 1, q.dpr) * ratio, [q, ratio])
  return (
    <Canvas
      shadows={{ type: THREE.PCFSoftShadowMap }}
      dpr={dpr}
      camera={{ position: [3.2, 1.2, -6], fov: 40, near: 0.15, far: 2400 }}
      gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }}
      style={{ touchAction: 'none' }}
    >
      <Exposure tod={tod} />
      <Simulation stateRef={stateRef} />
      <CameraRig view={view} />
      <Suspense fallback={null}>
        <Atmosphere key={tod + quality} tod={tod} shadowSize={q.shadow} />
        <Road tod={tod} />
        <Scenery tod={tod} quality={q.trees} />
        <EgoCar tod={tod} view={view} />
        <Traffic npcs={npcs} tod={tod} />
        <AssistOverlay />
        <Ready onReady={onReady} />
      </Suspense>
      <Post tod={tod} q={q} />
      <AutoQuality ratio={ratio} setRatio={setRatio} onSlow={onSlow} />
    </Canvas>
  )
}

// Lowers resolution, then quality, only on sustained real slowness. Frames from
// a hidden or throttled tab arrive seconds apart and are ignored.
function AutoQuality({ ratio, setRatio, onSlow }) {
  const s = useRef({ t: 0, n: 0, warm: 0, bad: 0 })
  useFrame((_, dt) => {
    const m = s.current
    if (document.hidden || dt > 0.3) { m.t = m.n = 0; return }
    if ((m.warm += dt) < 4) return
    m.t += dt
    m.n += 1
    if (m.t < 2.5) return
    const fps = m.n / m.t
    m.t = m.n = 0
    m.bad = fps < 34 ? m.bad + 1 : 0
    if (m.bad < 2) return
    m.bad = 0
    m.warm = 0
    if (ratio > 0.75) setRatio((r) => r - 0.15)
    else onSlow?.()
  })
  return null
}

function Exposure({ tod }) {
  const gl = useThree((s) => s.gl)
  const get = useThree((s) => s.get)
  useEffect(() => { if (import.meta.env.DEV) window.__r3f = get }, [get])
  useEffect(() => { gl.toneMappingExposure = PRESETS[tod].exposure }, [gl, tod])
  return null
}

export default memo(HighwayScene, (a, b) => a.tod === b.tod && a.view === b.view && a.quality === b.quality && a.npcs === b.npcs)
