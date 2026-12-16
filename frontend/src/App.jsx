import { useCallback, useRef, useState } from 'react'
import { CheckCircle2, Info } from 'lucide-react'
import { useTelemetrySocket } from './hooks/useTelemetrySocket'
import { useVoiceAlerts } from './hooks/useVoiceAlerts'
import Header from './components/Header'
import HighwaySim3D from './components/HighwaySim3D'
import CameraFeedPanel from './components/CameraFeedPanel'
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
    <div className="hud-bg min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="w-16 h-16 rounded-full border-2 border-cyan-400/40 border-t-cyan-400 animate-spin" />
      <h2 className="font-display text-lg font-bold tracking-widest text-cyan-300">
        INITIALIZING SEE CPS TELEMETRY
      </h2>
      <p className="text-xs text-text-secondary max-w-md">
        Connecting to FastAPI WebSocket (<span className="metric-val text-cyan-300">/ws/telemetry</span>). Ensure the Python backend is running on port 8000.
      </p>
    </div>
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

  useVoiceAlerts(data, muted)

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
    <div className="hud-bg min-h-screen flex flex-col gap-3 p-3 md:p-4 max-w-[1680px] mx-auto">
      {/* Global Action Confirmation Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl border shadow-2xl backdrop-blur-md flex items-center gap-2 text-xs font-medium ${
            toast.ok
              ? 'bg-slate-950/95 border-emerald-400/50 text-emerald-200'
              : 'bg-slate-950/95 border-red-400/50 text-red-200'
          }`}
        >
          {toast.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Info className="w-4 h-4 text-red-400" />}
          <span>{toast.text}</span>
        </div>
      )}

      {error && !wsConnected && (
        <div className="px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-400/40 text-xs text-red-200">
          {error}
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

      <RecoveryBanner
        recovery={data.recovery}
        onAcknowledge={() => dispatchCommand({ action: 'acknowledge_recovery' })}
      />

      <AlertBanner alerts={data.active_alerts} driverState={data.driver_state} />

      {/* HERO SECTION: 3D Daylight Highway Digital Twin + Live Camera & Behaviour */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        <div className="xl:col-span-8 flex flex-col gap-3">
          <HighwaySim3D data={data} />
          <SimControlBar data={data} onSendCommand={dispatchCommand} />
        </div>
        <div className="xl:col-span-4">
          <CameraFeedPanel data={data} onSendCommand={dispatchCommand} />
        </div>
      </div>

      {/* TELEMETRY & SENSOR HEALTH ROW */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-3">
          <FatigueGauge score={data.fatigue_score} state={data.driver_state} />
        </div>
        <div className="lg:col-span-5">
          <MetricsGrid data={data} />
        </div>
        <div className="lg:col-span-4">
          <SensorHealth data={data} />
        </div>
      </div>

      {/* ANALYTICS, DECISION EXPLAINER & BLACK-BOX TIMELINE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-4">
          <DecisionExplainer factors={data.contributing_factors} />
        </div>
        <div className="lg:col-span-4">
          <FatigueTrendChart history={data.fatigue_history} />
        </div>
        <div className="lg:col-span-4">
          <EventTimeline timeline={data.timeline} />
        </div>
      </div>

      <footer className="flex flex-wrap items-center justify-between text-[10px] text-text-muted uppercase tracking-widest px-1 pt-1 pb-2">
        <span>SEE · Cyber-Physical Driver Safety System (Arduino Uno + MPU6050 + IR + CV)</span>
        <span className="metric-val">
          Sync: {data.timestamp ? new Date(data.timestamp * 1000).toLocaleTimeString('en-IN', { hour12: false }) : '--'}
        </span>
      </footer>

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
