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
  EmergencyModal,
  QuestionnaireModal,
  TripAnalysisModal,
} from './components/Modals'

function ConnectingScreen() {
  return (
    <main className="connecting-screen">
      <div className="panel connecting-card" role="status">
        <div className="brand-mark"><Activity size={22} /></div>
        <h1>Connecting to SEE CPS</h1>
        <p>Waiting for the telemetry server on port <span className="metric-val">8000</span>.</p>
        <div className="connection-spinner" aria-hidden="true" />
      </div>
    </main>
  )
}

export default function App() {
  const { data, wsConnected, error, sendCommand } = useTelemetrySocket()
  const [muted, setMuted] = useState(false)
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

  if (!data) return <ConnectingScreen />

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
        <RecoveryBanner
          recovery={data.recovery}
          onAcknowledge={() => dispatchCommand({ action: 'acknowledge_recovery' })}
        />
        <AlertBanner alerts={data.active_alerts} />

        <section id="overview" className="overview-grid" aria-label="Simulation overview">
          <div className="dashboard-stack">
            <HighwaySim3D data={data} />
            <SimControlBar data={data} onSendCommand={dispatchCommand} />
          </div>
          <div className="dashboard-stack overview-monitor">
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
          <span>SEE · Cyber-Physical Driver Safety System</span>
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
      <EmergencyModal
        emergency={data.emergency}
        fatigueScore={data.fatigue_score}
        vehicle={data.vehicle}
        onCancelSos={() => dispatchCommand({ action: 'cancel_sos' })}
      />
    </div>
  )
}
