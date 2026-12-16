import { AnimatePresence, motion } from 'framer-motion'
import { useDashboardData } from './hooks/useDashboardData'
import Header          from './components/Header'
import LeftPanel       from './components/LeftPanel'
import CenterPanel     from './components/CenterPanel'
import RightPanel      from './components/RightPanel'
import AlertBanner     from './components/AlertBanner'
import DecisionExplainer from './components/DecisionExplainer'
import SensorStatus    from './components/SensorStatus'
import FatigueTrendChart from './components/FatigueTrendChart'
import EventTimeline   from './components/EventTimeline'

// Loading skeleton while first fetch completes
function LoadingScreen() {
  return (
    <div className="hud-bg min-h-screen flex flex-col items-center justify-center gap-6">
      <div className="relative w-24 h-24">
        <div className="absolute inset-0 rounded-full border-2 border-cyan-500/30 animate-spin-slow" />
        <div className="absolute inset-3 rounded-full border border-cyan-500/20 animate-spin" style={{ animationDirection: 'reverse', animationDuration: '3s' }} />
        <div className="absolute inset-6 rounded-full border border-cyan-500/40 animate-pulse" />
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="font-display text-cyan-400 font-bold text-lg">SEE</span>
        </div>
      </div>
      <div className="text-center">
        <p className="font-display text-cyan-400 text-sm tracking-widest uppercase animate-pulse">Initializing System</p>
        <p className="text-text-muted text-xs mt-2 tracking-wider">Connecting to dashboard_state.json…</p>
      </div>
    </div>
  )
}

// Error state
function ErrorBanner({ message }) {
  return (
    <div className="fixed top-4 right-4 z-50 glass-card px-4 py-3 border border-red-500/30 bg-red-500/5 flex items-center gap-2">
      <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
      <span className="text-red-400 text-xs font-medium">JSON Read Error: {message}</span>
    </div>
  )
}

export default function App() {
  const { data, error, jsonConnected } = useDashboardData()

  if (!data) return <LoadingScreen />

  return (
    <div className="hud-bg min-h-screen flex flex-col" style={{ fontFamily: 'Inter, sans-serif' }}>

      {/* Error notification */}
      <AnimatePresence>
        {error && (
          <motion.div
            key="err"
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
          >
            <ErrorBanner message={error} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── HEADER ──────────────────────────────────── */}
      <div className="px-4 pt-4 pb-0 flex-shrink-0">
        <Header data={data} />
      </div>

      {/* ── MAIN 3-COL BODY ─────────────────────────── */}
      <div className="flex-1 grid px-4 pt-4 pb-0 gap-4 min-h-0" style={{
        gridTemplateColumns: '300px 1fr 300px',
        gridTemplateRows: 'auto',
      }}>

        {/* Left */}
        <motion.div
          initial={{ opacity: 0, x: -24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
          className="min-h-0"
        >
          <LeftPanel data={data} />
        </motion.div>

        {/* Center */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut', delay: 0.1 }}
          className="min-h-0"
        >
          <CenterPanel data={data} />
        </motion.div>

        {/* Right */}
        <motion.div
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut', delay: 0.15 }}
          className="min-h-0 overflow-y-auto"
        >
          <RightPanel data={data} />
        </motion.div>

      </div>

      {/* ── ALERTS ──────────────────────────────────── */}
      <div className="px-4 pt-4">
        <AlertBanner alerts={data['Alert History']} />
      </div>

      {/* ── BOTTOM ROW: Decision + Sensors ──────────── */}
      <div className="px-4 pt-4 grid gap-4" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <DecisionExplainer factors={data['Contributing Factors'] || data.decision_factors} />
        <SensorStatus
          cameraActive={data.camera != null}
          esp32Connected={data.esp32?.connected}
          mpuActive={data.MPU?.connected}
          jsonConnected={jsonConnected}
        />
      </div>

      {/* ── CHART ───────────────────────────────────── */}
      <div className="px-4 pt-4" style={{ height: '220px' }}>
        <FatigueTrendChart history={data.fatigue_history} />
      </div>

      {/* ── TIMELINE ────────────────────────────────── */}
      <div className="px-4 pt-4 pb-4">
        <EventTimeline timeline={data.timeline} />
      </div>

      {/* Footer */}
      <div className="px-4 pb-3 flex items-center justify-between flex-shrink-0">
        <span className="text-[10px] text-text-muted tracking-widest uppercase">SEE · Smart Eye Evaluation</span>
        <span className="metric-val text-[10px] text-text-muted">
          Last sync: {data.timestamp ? new Date(data.timestamp * 1000).toLocaleTimeString('en-IN', { hour12: false }) : '--'}
        </span>
        <span className="text-[10px] text-text-muted tracking-widest uppercase">Fatigue AI v1.0</span>
      </div>
    </div>
  )
}
