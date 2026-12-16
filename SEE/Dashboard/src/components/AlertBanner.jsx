import { useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { AlertTriangle, AlertOctagon, Info, Bell } from 'lucide-react'

const ALERT_ICONS = {
  CRITICAL: AlertOctagon,
  WARNING:  AlertTriangle,
  INFO:     Info,
}
const ALERT_COLORS = {
  CRITICAL: { text: '#EF4444', bg: 'rgba(239,68,68,0.1)', border: 'rgba(239,68,68,0.3)' },
  WARNING:  { text: '#F97316', bg: 'rgba(249,115,22,0.08)', border: 'rgba(249,115,22,0.25)' },
  INFO:     { text: '#00D4FF', bg: 'rgba(0,212,255,0.06)',  border: 'rgba(0,212,255,0.2)' },
}

function AlertPill({ alert }) {
  const type  = alert.state || 'INFO'
  const cfg   = ALERT_COLORS[type] || ALERT_COLORS.INFO
  const Icon  = ALERT_ICONS[type]  || Info
  
  // Convert float seconds timestamp to formatted time
  const time = alert.timestamp 
    ? new Date(alert.timestamp * 1000).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    : ''

  const message = alert.factors ? alert.factors.join(', ') : 'Alert'

  return (
    <div
      className="flex-shrink-0 flex items-center gap-2.5 px-4 py-2.5 rounded-lg border mx-1.5"
      style={{ background: cfg.bg, borderColor: cfg.border }}
    >
      <Icon className="w-4 h-4 flex-shrink-0" style={{ color: cfg.text }} />
      <span className="text-sm whitespace-nowrap font-medium" style={{ color: cfg.text }}>
        {message}
      </span>
      {time && (
        <span className="metric-val text-[10px] text-text-muted whitespace-nowrap ml-1">{time}</span>
      )}
    </div>
  )
}

export default function AlertBanner({ alerts = [] }) {
  if (!alerts || alerts.length === 0) {
    return (
      <div className="glass-card px-5 py-3 flex items-center gap-3">
        <Bell className="w-4 h-4 text-safe" style={{ filter: 'drop-shadow(0 0 4px #00FF87)' }} />
        <span className="text-xs text-safe tracking-widest uppercase font-semibold">No Active Alerts</span>
        <div className="h-px flex-1 bg-gradient-to-r from-safe/20 to-transparent" />
        <span className="text-[10px] text-text-muted">System nominal</span>
      </div>
    )
  }

  // Newest first, limit to 50
  const displayAlerts = [...alerts].reverse().slice(0, 50)

  return (
    <div className="glass-card px-4 py-3 relative overflow-hidden flex items-center">
      {/* Left label (Fixed) */}
      <div className="absolute left-0 top-0 bottom-0 z-10 flex items-center px-3 bg-gradient-to-r from-[#080E1E] via-[#080E1E]/90 to-transparent pr-6">
        <div className="flex items-center gap-2">
          <Bell className="w-3.5 h-3.5 text-warning" style={{ filter: 'drop-shadow(0 0 4px #F97316)' }} />
          <span className="text-[10px] font-bold tracking-widest uppercase text-warning whitespace-nowrap">
            Active Alerts
          </span>
        </div>
      </div>

      {/* Horizontally scrollable track */}
      <div className="flex-1 flex items-center pl-32 pr-2 overflow-x-auto hide-scrollbar scroll-smooth">
        <div className="flex items-center gap-2">
          <AnimatePresence initial={false}>
            {displayAlerts.map((alert, i) => (
              <motion.div
                key={`${alert.timestamp || ''}-${i}`}
                initial={{ opacity: 0, x: -20, scale: 0.9 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                transition={{ duration: 0.3 }}
                layout
              >
                <AlertPill alert={alert} />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}
