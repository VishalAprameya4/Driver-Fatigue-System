import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Activity, Clapperboard, Moon, PhoneCall, Route, Settings2, Sun, Sunset, Volume2, VolumeX, X } from 'lucide-react'
import { useTelemetrySocket } from './hooks/useTelemetrySocket'
import { useVoiceAlerts } from './hooks/useVoiceAlerts'
import { useAssistFeed } from './hud/useAssistFeed'
import { useSteering } from './hud/useSteering'
import { DriverCluster, RoadCluster, SpeedCluster } from './hud/Cluster'
import StatusLine from './hud/StatusLine'
import { Segmented, fmtTime } from './hud/ui'
import { startingQuality } from './scene/quality'

const HighwayScene = lazy(() => import('./scene/HighwayScene'))
const drawer = (name) => lazy(() => import('./hud/drawers').then((m) => ({ default: m[name] })))
const DRAWERS = {
  demo: { title: 'Demo', icon: Clapperboard, body: drawer('DemoDrawer') },
  driver: { title: 'Driver', icon: Activity, body: drawer('DriverDrawer') },
  trip: { title: 'Trip', icon: Route, body: drawer('TripDrawer') },
  sos: { title: 'SOS', icon: PhoneCall, body: drawer('SosDrawer') },
  setup: { title: 'Setup', icon: Settings2, body: drawer('SetupDrawer') },
}
const VIEWS = [{ id: 'chase', label: 'Chase' }, { id: 'cockpit', label: 'Cockpit' }, { id: 'cinema', label: 'Cinematic' }, { id: 'top', label: 'Top' }]
const TIMES = [{ id: 'day', label: 'Day', icon: Sun, title: 'Day' }, { id: 'golden', label: 'Sunset', icon: Sunset, title: 'Sunset' }, { id: 'night', label: 'Night', icon: Moon, title: 'Night' }]

function useSaved(key, initial, allowed) {
  const [v, set] = useState(() => {
    let s = null
    try { s = localStorage.getItem(key) } catch { /* private mode */ }
    return allowed.includes(s) ? s : typeof initial === 'function' ? initial() : initial
  })
  useEffect(() => { try { localStorage.setItem(key, v) } catch { /* private mode */ } }, [key, v])
  return [v, set]
}

export default function App() {
  const { data, wsConnected, error, sendCommand } = useTelemetrySocket()
  const [muted, setMuted] = useState(false)
  const [open, setOpen] = useState(null)
  const [view, setView] = useSaved('view', 'chase', VIEWS.map((v) => v.id))
  const [tod, setTod] = useSaved('tod', 'golden', TIMES.map((t) => t.id))
  const [quality, setQuality] = useSaved('graphics', startingQuality, ['high', 'medium', 'low'])
  const [sceneReady, setSceneReady] = useState(false)
  const [toast, setToast] = useState(null)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState(null)
  const toastTimer = useRef()

  const stateRef = useRef(null)
  stateRef.current = data
  const active = data?.session_active === true
  const physical = Boolean(data?.sensors?.uno_connected && data?.sensors?.mpu_healthy)

  useVoiceAlerts(data, muted || !wsConnected)
  const { current: assist, log } = useAssistFeed(data)

  const send = useCallback(async (payload, fast = false) => {
    const res = await sendCommand(payload, fast)
    if (!fast && res?.message) {
      clearTimeout(toastTimer.current)
      setToast({ ok: res.ok !== false, text: res.message, id: Date.now() })
      toastTimer.current = setTimeout(() => setToast(null), 2600)
    }
    return res
  }, [sendCommand])
  const steerSend = useCallback((p, f) => { if (stateRef.current?.session_active) sendCommand(p, f) }, [sendCommand])
  const [steer, setSteer] = useSteering(physical || !active, steerSend)

  // Mount traffic by identity so 20 Hz telemetry never re-renders the scene.
  const npcList = data?.vehicle?.npc_vehicles
  const npcKey = active ? (npcList ?? []).map((n) => `${n.id}|${n.vehicle_type}|${n.color}`).join() : ''
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const npcs = useMemo(() => (npcKey ? npcList.map(({ id, vehicle_type, color }) => ({ id, vehicle_type, color })) : []), [npcKey])

  useEffect(() => {
    const key = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') setOpen(null)
      if (e.key === 'v' || e.key === 'V') setView((v) => VIEWS[(VIEWS.findIndex((x) => x.id === v) + 1) % VIEWS.length].id)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [setView])

  const onReady = useCallback(() => setSceneReady(true), [])
  const onSlow = useCallback(() => setQuality((q) => (q === 'high' ? 'medium' : 'low')), [setQuality])

  async function start() {
    setStarting(true)
    setStartError(null)
    const r = await sendCommand({ action: 'start_session' })
    if (!r?.ok) setStartError(r?.message || 'Could not start monitoring.')
    setStarting(false)
  }

  const Panel = open && DRAWERS[open]
  return (
    <div className={`app ${active ? 'is-active' : ''} ${open ? 'has-drawer' : ''}`}>
      <div className={`stage ${sceneReady ? 'ready' : ''}`}>
        <Suspense fallback={null}><HighwayScene stateRef={stateRef} npcs={npcs} tod={tod} view={view} quality={quality} onReady={onReady} onSlow={onSlow} /></Suspense>
      </div>
      <div className="scrim" aria-hidden="true" />

      {!active ? (
        <main className="start">
          <h1>Intelligent Driver Fatigue Assessment System</h1>
          <p>Hold the steering wheel straight, then start.</p>
          <button type="button" className="btn btn-main btn-lg" disabled={!(wsConnected || data) || starting} onClick={start}>{starting ? 'Starting' : 'Start monitoring'}</button>
          {!(wsConnected || data) && <p role="status" className="hint">Connecting to the backend</p>}
          {startError && <p role="alert" className="hint bad">{startError}</p>}
        </main>
      ) : (
        <>
          <header className="top">
            <div className="brand"><b>Driver Fatigue Assessment</b><span className="num">{fmtTime(data.trip_duration_s)}</span><span className="num">{((data.vehicle?.distance_m ?? 0) / 1000).toFixed(1)} km</span></div>
            <div className="tools">
              <Segmented label="Camera view" value={view} onChange={setView} options={VIEWS} />
              <Segmented label="Time of day" value={tod} onChange={setTod} options={TIMES} />
              <button type="button" className="icon-btn" aria-pressed={!muted} aria-label={muted ? 'Turn voice alerts on' : 'Mute voice alerts'} title={muted ? 'Voice alerts off' : 'Voice alerts on'} onClick={() => setMuted((m) => !m)}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
            </div>
          </header>

          <StatusLine assist={assist} emergency={data.emergency} recovery={data.recovery} vehicle={data.vehicle} offline={!wsConnected && Boolean(error)}
            onCancelSos={() => send({ action: 'cancel_sos' })} onResume={() => send({ action: 'acknowledge_recovery' })} onSosDetails={() => setOpen('sos')} />

          <main className="bottom">
            <SpeedCluster v={data.vehicle ?? {}} />
            <RoadCluster v={data.vehicle ?? {}} />
            <DriverCluster data={data} onOpen={() => setOpen('driver')} />
          </main>

          <nav className="rail glass" aria-label="Panels">
            {Object.entries(DRAWERS).map(([id, d]) => (
              <button key={id} type="button" aria-pressed={open === id} onClick={() => setOpen(open === id ? null : id)}><d.icon size={20} strokeWidth={1.8} aria-hidden="true" /><span>{d.title}</span></button>
            ))}
          </nav>

          <AnimatePresence>
            {Panel && (
              <motion.aside key="drawer" className="drawer" aria-label={Panel.title} initial={{ x: '104%' }} animate={{ x: 0 }} exit={{ x: '104%' }} transition={{ type: 'spring', stiffness: 380, damping: 40 }}>
                <header><h2>{Panel.title}</h2><button type="button" className="icon-btn" aria-label="Close panel" onClick={() => setOpen(null)}><X size={18} /></button></header>
                <div className="drawer-body" key={open}><Suspense fallback={null}><Panel.body data={data} send={send} log={log} steer={steer} setSteer={setSteer} physical={physical} quality={quality} setQuality={setQuality} /></Suspense></div>
              </motion.aside>
            )}
          </AnimatePresence>
          <AnimatePresence>{toast && <motion.p key={toast.id} role="status" className={`toast ${toast.ok ? '' : 'bad'}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{toast.text}</motion.p>}</AnimatePresence>
        </>
      )}
    </div>
  )
}
