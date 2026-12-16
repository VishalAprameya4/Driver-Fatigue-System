import { useEffect, useState } from 'react'
import {
  AlertOctagon,
  CheckCircle2,
  ClipboardList,
  Download,
  MapPin,
  PhoneCall,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Sliders,
  X,
} from 'lucide-react'

function ModalShell({ title, icon: Icon, onClose, children, maxWidth = 'max-w-lg' }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className={`glass-card-bright w-full ${maxWidth} p-5 border border-cyan-400/30 shadow-2xl max-h-[92vh] overflow-y-auto`}>
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-white/10">
          <div className="flex items-center gap-2">
            {Icon && <Icon className="w-5 h-5 text-cyan-400" />}
            <h2 className="font-display text-sm font-bold tracking-wider uppercase text-text-primary">{title}</h2>
          </div>
          {onClose && (
            <button onClick={onClose} className="p-1 rounded-lg hover:bg-white/10 text-text-muted hover:text-text-primary">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  )
}

export function CalibrationModal({ open, onClose, data, onSendCommand }) {
  if (!open) return null
  const calibration = data?.calibration || {}
  const driver = data?.driver || {}
  const metrics = data?.metrics || {}
  const sensors = data?.sensors || {}
  const active = Boolean(calibration.active)
  const pct = Math.round((calibration.progress || 0) * 100)

  return (
    <ModalShell title="Adaptive Driver & MPU Calibration" icon={Sliders} onClose={onClose}>
      <p className="text-xs text-text-secondary leading-relaxed mb-4">
        Sit normally facing the camera with eyes open, look straight ahead, and hold the MPU6050 steering unit level.
        This 8-second baseline sets personalized EAR, MAR, head-pose zero offsets, and steering deadzone center.
      </p>

      {/* Live Pre-Check Status */}
      <div className="flex flex-wrap gap-2 mb-4 text-[11px] metric-val">
        <span
          className={`px-2.5 py-1 rounded-lg border ${
            driver.face_detected
              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
              : 'bg-red-500/15 border-red-400/40 text-red-300'
          }`}
        >
          {driver.face_detected ? `Face Ready (EAR ${(metrics.ear ?? 0).toFixed(3)})` : 'No Face Detected'}
        </span>
        <span
          className={`px-2.5 py-1 rounded-lg border ${
            sensors.mpu_healthy
              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
              : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
          }`}
        >
          {sensors.mpu_healthy ? `MPU Roll ${(sensors.mpu_roll_deg ?? 0).toFixed(1)}°` : 'MPU Offline (Steer Zero Skipped)'}
        </span>
      </div>

      {active ? (
        <div className="space-y-3 mb-4">
          <div className="flex justify-between text-xs metric-val">
            <span className="text-cyan-300">Capturing personal baseline...</span>
            <span className="text-cyan-300">{pct}%</span>
          </div>
          <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-150"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 mb-4 text-xs metric-val">
          <div className="p-2.5 rounded-lg bg-white/[0.04] border border-white/10">
            <div className="text-[10px] text-text-muted">Baseline EAR</div>
            <div className="text-sm font-bold text-cyan-300">{(calibration.baseline_ear ?? 0.28).toFixed(3)}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-white/[0.04] border border-white/10">
            <div className="text-[10px] text-text-muted">EAR Closed Threshold</div>
            <div className="text-sm font-bold text-safe">{(calibration.ear_closed_threshold ?? 0.2).toFixed(3)}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-white/[0.04] border border-white/10">
            <div className="text-[10px] text-text-muted">MAR Yawn Threshold</div>
            <div className="text-sm font-bold text-amber-300">{(calibration.mar_yawn_threshold ?? 0.52).toFixed(3)}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-white/[0.04] border border-white/10">
            <div className="text-[10px] text-text-muted">Status</div>
            <div className="text-xs font-semibold text-text-primary truncate">{calibration.quality_note || 'Default'}</div>
          </div>
        </div>
      )}

      <div className="flex justify-between items-center gap-2">
        <button
          onClick={() => onSendCommand({ action: 'reset_calibration' })}
          className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-text-secondary flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Defaults</span>
        </button>

        <div className="flex gap-2">
          {active ? (
            <button
              onClick={() => onSendCommand({ action: 'cancel_calibration' })}
              className="px-4 py-2 rounded-lg bg-red-500/20 border border-red-400/40 text-xs font-semibold text-red-200"
            >
              Cancel
            </button>
          ) : (
            <button
              onClick={() => onSendCommand({ action: 'start_calibration' })}
              className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 text-xs font-display font-bold tracking-wider"
            >
              Start 8s Calibration
            </button>
          )}
        </div>
      </div>
    </ModalShell>
  )
}

export function QuestionnaireModal({ open, onClose, initialKss = 3, onSendCommand }) {
  const [kss, setKss] = useState(initialKss)
  const [hoursSlept, setHoursSlept] = useState(7.0)

  useEffect(() => {
    if (open) {
      setKss(initialKss)
    }
  }, [open, initialKss])

  if (!open) return null

  const kssLabels = {
    1: 'Extremely alert',
    2: 'Very alert',
    3: 'Alert',
    4: 'Rather alert',
    5: 'Neither alert nor sleepy',
    6: 'Some signs of sleepiness',
    7: 'Sleepy, no effort to stay awake',
    8: 'Sleepy, some effort to stay awake',
    9: 'Very sleepy, great effort / fighting sleep',
  }

  return (
    <ModalShell title="Pre-Drive KSS Sleepiness Assessment" icon={ClipboardList} onClose={onClose}>
      <div className="space-y-4 text-xs">
        <div>
          <label className="flex justify-between text-text-secondary mb-1.5">
            <span>Karolinska Sleepiness Scale (1–9)</span>
            <strong className="text-cyan-300 metric-val">{kss} / 9 — {kssLabels[kss]}</strong>
          </label>
          <input
            type="range"
            min="1"
            max="9"
            value={kss}
            onChange={(e) => setKss(Number(e.target.value))}
            className="w-full accent-cyan-400"
          />
        </div>

        <div>
          <label className="flex justify-between text-text-secondary mb-1.5">
            <span>Hours Slept in Last 24h</span>
            <strong className="text-cyan-300 metric-val">{hoursSlept.toFixed(1)} hrs</strong>
          </label>
          <input
            type="range"
            min="1"
            max="10"
            step="0.5"
            value={hoursSlept}
            onChange={(e) => setHoursSlept(Number(e.target.value))}
            className="w-full accent-cyan-400"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onClose}
            className="px-3 py-2 rounded-lg bg-white/5 border border-white/15 text-text-secondary"
          >
            Close
          </button>
          <button
            onClick={async () => {
              await onSendCommand({ action: 'set_questionnaire', kss, hours_slept: hoursSlept })
              onClose()
            }}
            className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-display font-bold tracking-wider"
          >
            Save Prior Risk
          </button>
        </div>
      </div>
    </ModalShell>
  )
}

export function EmergencyModal({ emergency, fatigueScore, vehicle, onCancelSos }) {
  if (!emergency || (emergency.state !== 'COUNTDOWN' && emergency.state !== 'DISPATCHED')) {
    return null
  }

  const isCountdown = emergency.state === 'COUNTDOWN'

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="glass-card-bright w-full max-w-xl p-6 border-2 border-red-500 shadow-2xl shadow-red-500/30">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-red-500/20 border border-red-400/50 animate-pulse">
              <AlertOctagon className="w-6 h-6 text-red-400" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold tracking-wider text-red-400 uppercase">
                {isCountdown ? 'Persistent Driver Unresponsiveness — SOS Countdown' : 'Emergency eCall / SOS Dispatched'}
              </h2>
              <p className="text-xs text-text-secondary">
                Incident ID: <span className="metric-val text-text-primary">{emergency.incident_id}</span>
              </p>
            </div>
          </div>
          {isCountdown && (
            <div className="font-display text-3xl font-bold text-red-400 metric-val">
              {(emergency.countdown_remaining_s ?? 0).toFixed(1)}s
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 mb-4 text-xs">
          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-[10px] uppercase text-text-muted mb-1 flex items-center gap-1">
              <Radio className="w-3.5 h-3.5 text-amber-400" />
              <span>Simulated 112 / Patrol Dispatch</span>
            </div>
            <div className="font-bold text-amber-300 metric-val">{emergency.simulated_112_status}</div>
            <div className="text-[10px] text-text-muted mt-0.5">Demo simulation only — real 112 is never dialed</div>
          </div>

          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-[10px] uppercase text-text-muted mb-1 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-cyan-400" />
              <span>Location &amp; Vehicle Status</span>
            </div>
            <div className="font-semibold text-text-primary truncate">{emergency.location_label}</div>
            <div className="text-[10px] text-text-secondary mt-0.5">
              {vehicle?.parked_safely ? 'Parked on shoulder (0 km/h)' : `Safe-Park (${(vehicle?.speed_kmh ?? 0).toFixed(0)} km/h)`} · Fatigue {Math.round(fatigueScore)}/100
            </div>
          </div>

          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-[10px] uppercase text-text-muted mb-1">Telegram Bot Channel</div>
            <div className="font-bold text-cyan-300 metric-val">{emergency.telegram_status}</div>
          </div>

          <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-[10px] uppercase text-text-muted mb-1">Twilio Voice / SMS ({emergency.emergency_contact_name})</div>
            <div className="font-bold text-cyan-300 metric-val">{emergency.twilio_status}</div>
          </div>
        </div>

        {emergency.dispatch_log?.length > 0 && (
          <div className="p-3 rounded-xl bg-black/40 border border-white/10 mb-4 max-h-28 overflow-y-auto space-y-1">
            {emergency.dispatch_log.map((line, i) => (
              <div key={i} className="metric-val text-[11px] text-text-secondary">{line}</div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-text-muted">
            {isCountdown ? 'Press Cancel if driver is awake & responsive.' : 'Closes SOS alert and clears Sleep Demo if active.'}
          </span>
          <button
            onClick={onCancelSos}
            className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display text-xs font-bold tracking-wider flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{isCountdown ? 'ABORT SOS (I AM AWAKE)' : 'ACKNOWLEDGE & CLOSE SOS'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

export function EmergencyConfigModal({ open, onClose, onSendCommand }) {
  const [status, setStatus] = useState(null)
  const [form, setForm] = useState({
    telegram_bot_token: '',
    telegram_chat_id: '',
    twilio_account_sid: '',
    twilio_auth_token: '',
    twilio_from_number: '',
    emergency_contact_number: '',
    emergency_contact_name: 'Emergency Contact',
  })

  useEffect(() => {
    if (!open) return
    fetch('/api/emergency/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (!cfg) return
        setStatus(cfg)
        setForm((prev) => ({
          ...prev,
          telegram_chat_id: cfg.telegram_chat_id || prev.telegram_chat_id,
          twilio_from_number: cfg.twilio_from_number || prev.twilio_from_number,
          emergency_contact_name: cfg.emergency_contact_name || prev.emergency_contact_name,
        }))
      })
      .catch(() => {})
  }, [open])

  if (!open) return null

  return (
    <ModalShell title="Emergency Contact & API Setup" icon={PhoneCall} onClose={onClose}>
      <p className="text-xs text-text-secondary mb-3">
        Configure an optional test contact for real Telegram Bot messages or Twilio Voice/SMS calls.
        Police / 112 dispatch always remains simulated for safety during testing.
      </p>

      {status && (
        <div className="flex flex-wrap gap-2 mb-3 text-[11px] metric-val">
          <span className={`px-2 py-1 rounded border ${status.telegram_configured ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300' : 'bg-white/5 border-white/10 text-text-muted'}`}>
            Telegram: {status.telegram_configured ? 'CONFIGURED' : 'SIMULATED'}
          </span>
          <span className={`px-2 py-1 rounded border ${status.twilio_configured ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300' : 'bg-white/5 border-white/10 text-text-muted'}`}>
            Twilio: {status.twilio_configured ? `CONFIGURED (${status.emergency_contact_masked})` : 'SIMULATED'}
          </span>
        </div>
      )}

      <div className="space-y-2.5 text-xs mb-4">
        {[
          ['telegram_bot_token', 'Telegram Bot Token (leave blank to keep existing)'],
          ['telegram_chat_id', 'Telegram Chat ID'],
          ['emergency_contact_name', 'Contact Name'],
          ['emergency_contact_number', 'Twilio Test Phone (+91... / +1...)'],
          ['twilio_from_number', 'Twilio From Number'],
          ['twilio_account_sid', 'Twilio Account SID'],
          ['twilio_auth_token', 'Twilio Auth Token (leave blank to keep existing)'],
        ].map(([k, label]) => (
          <div key={k}>
            <label className="block text-[10px] uppercase tracking-wider text-text-muted mb-1">{label}</label>
            <input
              type={k.includes('token') ? 'password' : 'text'}
              value={form[k]}
              onChange={(e) => setForm({ ...form, [k]: e.target.value })}
              placeholder="Optional — leave blank to simulate"
              className="w-full px-3 py-1.5 rounded-lg bg-black/40 border border-white/15 text-text-primary focus:outline-none focus:border-cyan-400"
            />
          </div>
        ))}
      </div>

      <div className="flex flex-wrap justify-between items-center gap-2">
        <button
          onClick={async () => {
            await onSendCommand({ action: 'update_emergency_config', config: form })
            await onSendCommand({ action: 'test_emergency_alert' })
            onClose()
          }}
          className="px-3 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-xs font-semibold text-amber-200 flex items-center gap-1.5"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Save &amp; Send Test SOS</span>
        </button>

        <div className="flex gap-2">
          <button onClick={onClose} className="px-3 py-2 rounded-lg bg-white/5 border border-white/15 text-xs text-text-secondary">
            Cancel
          </button>
          <button
            onClick={async () => {
              await onSendCommand({ action: 'update_emergency_config', config: form })
              onClose()
            }}
            className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-display font-bold tracking-wider"
          >
            Save Config
          </button>
        </div>
      </div>
    </ModalShell>
  )
}

export function TripAnalysisModal({ open, onClose }) {
  const [summary, setSummary] = useState(null)

  const loadSummary = () => {
    fetch('/api/trip/summary')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setSummary(d))
      .catch(() => {})
  }

  useEffect(() => {
    if (open) loadSummary()
  }, [open])

  if (!open) return null

  return (
    <ModalShell title="Black-Box Trip Summary & Export" icon={ShieldAlert} onClose={onClose} maxWidth="max-w-2xl">
      {!summary ? (
        <div className="py-8 text-center text-xs text-text-muted">Loading trip summary...</div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 text-xs">
            {[
              ['Duration', `${summary.duration_s}s`],
              ['Max Fatigue', `${summary.max_fatigue_score}/100`],
              ['Avg Fatigue', `${summary.avg_fatigue_score}/100`],
              ['Microsleeps', summary.microsleep_events],
              ['Yawns (10m)', summary.yawn_events],
              ['Eye Rubs', summary.eye_rub_events],
              ['LKA Assists', summary.lka_interventions],
              ['Safe-Parks', summary.safe_park_events],
              ['SOS Dispatches', summary.sos_dispatches],
              ['Recoveries', summary.recovery_verifications],
              ['Sensor Faults', summary.sensor_faults],
              ['Logged Samples', summary.total_samples],
            ].map(([label, val]) => (
              <div key={label} className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
                <div className="text-[10px] text-text-muted uppercase">{label}</div>
                <div className="metric-val text-sm font-bold text-cyan-300 mt-0.5">{val}</div>
              </div>
            ))}
          </div>

          {summary.recent_events?.length > 0 && (
            <div className="rounded-xl bg-black/35 border border-white/10 p-3 max-h-40 overflow-y-auto space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-cyan-400 font-semibold mb-1.5">
                Recent Recorded Events
              </div>
              {summary.recent_events.slice(0, 12).map((ev, idx) => (
                <div key={idx} className="flex justify-between gap-2 text-[11px] metric-val border-b border-white/5 pb-1">
                  <span className="text-text-primary truncate">{ev.event}</span>
                  <span className="text-text-muted flex-shrink-0">{ev.time_str}</span>
                </div>
              ))}
            </div>
          )}

          <div className="text-[11px] text-text-muted metric-val">
            Black-Box File: {summary.log_file}
          </div>

          <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-white/10">
            <div className="flex items-center gap-2">
              <a
                href="/api/trip/export?format=csv"
                download
                className="px-4 py-2 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-xs font-semibold text-emerald-200 flex items-center gap-1.5 hover:bg-emerald-500/30"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </a>
              <a
                href="/api/trip/export?format=json"
                download
                className="px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-xs font-semibold text-cyan-200 flex items-center gap-1.5 hover:bg-cyan-500/30"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export JSON</span>
              </a>
              <button
                onClick={loadSummary}
                className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-text-secondary flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
            </div>
            <button onClick={onClose} className="px-4 py-2 rounded-lg bg-white/10 text-xs text-text-primary">
              Close
            </button>
          </div>
        </div>
      )}
    </ModalShell>
  )
}
