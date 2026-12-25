import { useCallback, useRef, useState } from 'react'
import { Activity, CheckCircle2, Info } from 'lucide-react'
import { useTelemetrySocket } from './hooks/useTelemetrySocket'
import { useVoiceAlerts } from './hooks/useVoiceAlerts'
import Header from './components/Header'
import HighwaySim3D from './components/HighwaySim3D'
import CameraFeedPanel, { DriverBehaviour } from './components/CameraFeedPanel'
import SimControlBar from './components/SimControlBar'
import RecoveryBanner from './components/RecoveryBanner'
import AlertBanner from './components/AlertBanner'
import FatigueGauge from './components/FatigueGauge'
import MetricsGrid from './components/MetricsGrid'
import SensorHealth from './components/SensorHealth'
import DecisionExplainer from './components/DecisionExplainer'
import FatigueTrendChart from './components/FatigueTrendChart'
import EventTimeline from './components/EventTimeline'
import {
  CalibrationModal,
  EmergencyConfigModal,
  EmergencyNotice,
  QuestionnaireModal,
  TripAnalysisModal,
} from './components/Modals'

function ConnectingScreen({ ready, starting, startError, onStart }) {
  return (
    <main className="connecting-screen">
      <div className="panel connecting-card">
        <div className="brand-mark"><Activity size={22} aria-hidden="true" /></div>
        <h1>Intelligent Driver Fatigue Assessment System</h1>
        <p>Hold the steering model straight, then start monitoring.</p>
        <button type="button" className="ui-button control-primary" disabled={!ready || starting} onClick={onStart}>
          {starting ? 'Starting…' : 'Start monitoring'}
        </button>
        {!ready && <p role="status">Connecting to the backend…</p>}
        {startError && <p role="alert">{startError}</p>}
      </div>
    </main>
  )
}

export default function App() {
  const { data, wsConnected, error, sendCommand } = useTelemetrySocket()
  const [muted, setMuted] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState(null)
  const [showCalModal, setShowCalModal] = useState(false)
  const [showKssModal, setShowKssModal] = useState(false)
  const [showTripModal, setShowTripModal] = useState(false)
  const [showSosConfig, setShowSosConfig] = useState(false)
  const [toast, setToast] = useState(null)
  const toastTimerRef = useRef(null)

  useVoiceAlerts(data, muted || !wsConnected)

  const dispatchCommand = useCallback(
    async (payload, fastFire = false) => {
      const res = await sendCommand(payload, fastFire)
      if (!fastFire && res && res.message) {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
        setToast({ ok: res.ok !== false, text: res.message })
        toastTimerRef.current = setTimeout(() => setToast(null), 3200)
      }
      return res
    },
    [sendCommand]
  )

  async function startMonitoring() {
    setStarting(true)
    setStartError(null)
    try {
      const result = await sendCommand({ action: 'start_session' })
      if (!result?.ok) setStartError(result?.message || 'Could not start monitoring.')
    } finally {
      setStarting(false)
    }
  }

  if (!data?.session_active) {
    return <ConnectingScreen ready={wsConnected || Boolean(data)} starting={starting} startError={startError} onStart={startMonitoring} />
  }

  return (
    <div className="dashboard-shell">
      {/* Global Action Confirmation Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 inset-x-4 sm:left-auto sm:right-5 z-[60] px-4 py-2.5 rounded-xl border shadow-2xl backdrop-blur-md flex items-center gap-2 text-xs font-medium ${
            toast.ok
              ? 'bg-slate-950/95 border-emerald-400/50 text-emerald-200'
              : 'bg-slate-950/95 border-red-400/50 text-red-200'
          }`}
        >
          {toast.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Info className="w-4 h-4 text-red-400" />}
          <span>{toast.text}</span>
        </div>
      )}

      <Header
        data={data}
        wsConnected={wsConnected}
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        onOpenCalibration={() => setShowCalModal(true)}
        onOpenQuestionnaire={() => setShowKssModal(true)}
        onOpenTripModal={() => setShowTripModal(true)}
        onOpenSosConfig={() => setShowSosConfig(true)}
        onResetTrip={() => {
          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.cancel()
          }
          dispatchCommand({ action: 'reset_trip' })
        }}
      />

      <main className="dashboard-main">
        {error && !wsConnected && <p className="connection-error" role="status">{error}</p>}
        <section id="overview" className="overview-grid" aria-label="Simulation overview">
          <div className="dashboard-stack">
            <HighwaySim3D data={data} />
            <SimControlBar data={data} onSendCommand={dispatchCommand} />
          </div>
          <div className="dashboard-stack overview-monitor">
            <EmergencyNotice
              emergency={data.emergency}
              vehicle={data.vehicle}
              onCancelSos={() => dispatchCommand({ action: 'cancel_sos' })}
            />
            <RecoveryBanner
              recovery={data.recovery}
              onAcknowledge={() => dispatchCommand({ action: 'acknowledge_recovery' })}
            />
            <AlertBanner alerts={data.active_alerts} />
            <CameraFeedPanel data={data} onSendCommand={dispatchCommand} />
            <FatigueGauge score={data.fatigue_score} state={data.driver_state} />
          </div>
        </section>

        <section id="driver-signals" className="dashboard-section" aria-labelledby="driver-signals-title">
          <h2 id="driver-signals-title">Driver signals</h2>
          <div className="signals-grid">
            <MetricsGrid data={data} />
            <DriverBehaviour data={data} />
            <SensorHealth data={data} />
          </div>
        </section>

        <section id="trip-activity" className="dashboard-section" aria-labelledby="trip-activity-title">
          <h2 id="trip-activity-title">Trip activity</h2>
          <div className="activity-grid">
            <FatigueTrendChart history={data.fatigue_history} />
            <EventTimeline timeline={data.timeline} />
            <DecisionExplainer factors={data.contributing_factors} />
          </div>
        </section>

        <footer className="dashboard-footer">
          <span>Intelligent Driver Fatigue Assessment System</span>
          <span className="metric-val">
            Last sync {data.timestamp ? new Date(data.timestamp * 1000).toLocaleTimeString('en-IN', { hour12: false }) : '--'}
          </span>
        </footer>
      </main>

      {/* Interactive Modals */}
      <CalibrationModal
        open={showCalModal}
        onClose={() => setShowCalModal(false)}
        data={data}
        onSendCommand={dispatchCommand}
      />
      <QuestionnaireModal
        open={showKssModal}
        onClose={() => setShowKssModal(false)}
        initialKss={data.questionnaire?.kss ?? 3}
        onSendCommand={dispatchCommand}
      />
      <EmergencyConfigModal
        open={showSosConfig}
        onClose={() => setShowSosConfig(false)}
        onSendCommand={dispatchCommand}
      />
      <TripAnalysisModal
        open={showTripModal}
        onClose={() => setShowTripModal(false)}
      />
    </div>
  )
}
