import { useEffect, useState } from 'react'
import {
  AlertOctagon,
  CheckCircle2,
  ClipboardList,
  Download,
  MapPin,
  MessageSquare,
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
      <div role="dialog" aria-modal="true" aria-label={title}
        className={`glass-card-bright w-full ${maxWidth} p-5 border border-cyan-400/30 shadow-2xl max-h-[92vh] overflow-y-auto`}>
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-white/10">
          <div className="flex items-center gap-2">
            {Icon && <Icon className="w-5 h-5 text-cyan-400" />}
            <h2 className="font-display text-base font-bold text-text-primary">{title}</h2>
          </div>
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Close dialog" className="p-2 rounded-lg hover:bg-white/10 text-text-muted hover:text-text-primary">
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
        Hold the steering unit still in its intended straight-ahead position and select Center Steering.
        For the 8-second driver baseline, sit normally facing the camera with eyes open and look straight ahead.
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

      <button
        type="button"
        className="mb-4 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-text-secondary disabled:opacity-50"
        disabled={!sensors.uno_connected || !sensors.mpu_healthy}
        onClick={() => onSendCommand({ action: 'center_steering' })}
      >
        Center Steering
      </button>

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

function DispatchStatus({ value }) {
  const labels = {
    STANDBY: 'Standby',
    PENDING: 'After countdown',
    SENDING: 'Requesting…',
    REQUESTED: 'Request accepted',
    SENT: 'Sent',
    CONFIGURED: 'Configured',
    SHARED_NUMBER: 'Shares contact’s call',
    SKIPPED: 'Skipped for this test',
    NOT_CONFIGURED: 'Not set up',
    'NOT_CONFIGURED (SIMULATED)': 'Not set up',
    LOCATION_UNAVAILABLE: 'GPS unavailable',
    BLOCKED_PUBLIC_NUMBER: 'Blocked number',
    INVALID_NUMBER: 'Invalid number',
    ERROR: 'Request failed',
    UNCONFIRMED: 'Request unconfirmed',
  }
  const failed = ['ERROR', 'INVALID_NUMBER', 'LOCATION_UNAVAILABLE', 'UNCONFIRMED'].includes(value) || value?.startsWith('FAILED') || value?.startsWith('BLOCKED')
  const tone = failed ? 'error' : ['REQUESTED', 'SENT', 'CONFIGURED'].includes(value) ? 'okay' : value === 'SENDING' ? 'pending' : ''
  return <span className={`sos-channel-state ${tone}`}>{labels[value] ?? value ?? labels.STANDBY}</span>
}

export function EmergencyModal({ emergency, fatigueScore, vehicle, onCancelSos }) {
  if (!emergency || (emergency.state !== 'COUNTDOWN' && emergency.state !== 'DISPATCHED')) return null

  const countdown = emergency.state === 'COUNTDOWN'
  const test = emergency.incident_id?.startsWith('TEST-')
  const demo = emergency.incident_id?.startsWith('DEMO-')
  const status = (value, configured) => countdown ? (configured ? 'PENDING' : 'NOT_CONFIGURED') : value
  const vehicleStatus = vehicle?.parked_safely ? 'Parked on shoulder' : `${(vehicle?.speed_kmh ?? 0).toFixed(0)} km/h`

  return (
    <div className="fixed inset-0 z-[55] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <section role="dialog" aria-modal="true" aria-labelledby="sos-incident-title" className="glass-card-bright sos-incident">
        <header className="sos-incident-head">
          <span className="sos-alert-icon"><AlertOctagon size={22} aria-hidden="true" /></span>
          <div>
            <h2 id="sos-incident-title">{test ? 'Test SOS' : demo ? 'Demo SOS' : countdown ? 'SOS countdown' : 'SOS activated'}</h2>
            <p>{countdown ? 'Driver unresponsive' : emergency.incident_id}</p>
          </div>
          {countdown && <span className="sos-countdown metric-val">{(emergency.countdown_remaining_s ?? 0).toFixed(1)}<small>s</small></span>}
        </header>

        {!test && (
          <div className="sos-location">
            <MapPin size={17} aria-hidden="true" />
            <div>
              <strong>{emergency.location_label || 'Location unavailable'}</strong>
              <span>{vehicleStatus} · Fatigue {Math.round(fatigueScore ?? 0)}/100</span>
            </div>
          </div>
        )}

        <dl className="sos-channels">
          <div>
            <dt><PhoneCall size={16} aria-hidden="true" /><span>Emergency contact<small>{emergency.emergency_contact_name}</small></span></dt>
            <dd><DispatchStatus value={status(emergency.contact_call_status, emergency.contact_call_configured)} /></dd>
          </div>
          <div>
            <dt><PhoneCall size={16} aria-hidden="true" /><span>Driver phone<small>{emergency.driver_name}</small></span></dt>
            <dd><DispatchStatus value={status(emergency.driver_call_status, emergency.driver_call_configured)} /></dd>
          </div>
          <div>
            <dt><MessageSquare size={16} aria-hidden="true" /><span>Emergency contact SMS</span></dt>
            <dd><DispatchStatus value={status(emergency.contact_sms_status, emergency.contact_sms_configured ?? emergency.contact_call_configured)} /></dd>
          </div>
          <div>
            <dt><Send size={16} aria-hidden="true" /><span>Telegram</span></dt>
            <dd><DispatchStatus value={status(emergency.telegram_status, emergency.telegram_configured)} /></dd>
          </div>
          <div>
            <dt><Radio size={16} aria-hidden="true" /><span>112 / Highway patrol</span></dt>
            <dd><span className="sos-channel-state">Simulation</span></dd>
          </div>
        </dl>

        {emergency.dispatch_log?.length > 0 && (
          <details className="sos-log">
            <summary>Dispatch log</summary>
            <ul>{emergency.dispatch_log.map((line, i) => <li key={i}>{line}</li>)}</ul>
          </details>
        )}

        <footer className="sos-actions">
          <button type="button" onClick={onCancelSos} className="sos-button sos-button-primary">
            <CheckCircle2 size={17} aria-hidden="true" />
            {countdown ? 'Cancel SOS · I’m awake' : 'Acknowledge and close'}
          </button>
        </footer>
      </section>
    </div>
  )
}

const EMPTY_SOS_FORM = {
  emergency_contact_name: '',
  emergency_contact_number: '',
  driver_phone_number: '',
  voice_provider: 'twilio',
  exotel_region: 'mumbai',
  exotel_account_sid: '',
  exotel_api_key: '',
  exotel_api_token: '',
  exotel_from_number: '',
  exotel_flow_id: '',
  exotel_test_flow_id: '',
  exotel_sms_trial: 'off',
  exotel_sms_sender: '',
  exotel_sms_entity_id: '',
  exotel_sms_template_id: '',
  exotel_sms_body: '',
  twilio_from_number: '',
  twilio_account_sid: '',
  twilio_auth_token: '',
  telegram_bot_token: '',
  telegram_chat_id: '',
}

export function EmergencyConfigModal({ open, onClose, onSendCommand }) {
  const [status, setStatus] = useState(null)
  const [form, setForm] = useState(EMPTY_SOS_FORM)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    const abort = new AbortController()
    setForm(EMPTY_SOS_FORM)
    setStatus(null)
    setError('')
    fetch('/api/emergency/config', { signal: abort.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Failed to load SOS settings.')
        return response.json()
      })
      .then((cfg) => {
        setStatus(cfg)
        setForm((prev) => ({
          ...prev,
          voice_provider: cfg.voice_provider || 'twilio',
          exotel_region: cfg.exotel_region || 'mumbai',
          exotel_account_sid: prev.exotel_account_sid || cfg.exotel_account_sid || '',
          exotel_from_number: prev.exotel_from_number || cfg.exotel_from_number || '',
          exotel_flow_id: prev.exotel_flow_id || cfg.exotel_flow_id || '',
          exotel_test_flow_id: prev.exotel_test_flow_id || cfg.exotel_test_flow_id || '',
          exotel_sms_trial: cfg.exotel_sms_trial || 'off',
          exotel_sms_sender: prev.exotel_sms_sender || cfg.exotel_sms_sender || '',
          exotel_sms_entity_id: prev.exotel_sms_entity_id || cfg.exotel_sms_entity_id || '',
          exotel_sms_template_id: prev.exotel_sms_template_id || cfg.exotel_sms_template_id || '',
          exotel_sms_body: prev.exotel_sms_body || cfg.exotel_sms_body || '',
          telegram_chat_id: prev.telegram_chat_id || cfg.telegram_chat_id || '',
          twilio_from_number: prev.twilio_from_number || cfg.twilio_from_number || '',
          emergency_contact_name: prev.emergency_contact_name || cfg.emergency_contact_name || '',
        }))
      })
      .catch((fetchError) => {
        if (!abort.signal.aborted) setError(fetchError.message)
      })
    return () => abort.abort()
  }, [open])

  if (!open) return null
  const exotel = form.voice_provider === 'exotel'

  async function save(sendTest) {
    setError('')
    setSaving(true)
    try {
      const config = Object.fromEntries(Object.entries(form).filter(([, value]) => value === null || value.trim()))
      const saved = await onSendCommand({ action: 'update_emergency_config', config })
      if (!saved?.ok) throw new Error(saved?.message || 'SOS settings could not be saved.')
      if (sendTest) {
        const test = await onSendCommand({ action: 'test_emergency_alert' })
        if (!test?.ok) throw new Error(test?.message || 'The test could not start.')
      }
      onClose()
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setSaving(false)
    }
  }

  function field(name, label, { type = 'text', placeholder = '', masked = '' } = {}) {
    const inputId = `sos-${name}`
    const removed = form[name] === null
    return (
      <div className="sos-field">
        <label htmlFor={inputId}>{label}</label>
        <input id={inputId} name={name} type={type} autoComplete="off"
          value={form[name] ?? ''} placeholder={removed ? 'Removed on save' : masked || placeholder}
          onChange={(event) => setForm({ ...form, [name]: event.target.value })} />
        {masked && (
          <button type="button" className="sos-remove" onClick={() => setForm({ ...form, [name]: removed ? '' : null })}>
            {removed ? 'Keep current number' : 'Remove saved number'}
          </button>
        )}
      </div>
    )
  }

  return (
    <ModalShell title="SOS setup" icon={PhoneCall} onClose={onClose} maxWidth="max-w-2xl">
      <form className="sos-config" onSubmit={(event) => { event.preventDefault(); save(false) }}>
        <p className="sos-help">After the countdown, SEE requests a voice call to each saved number. Use the country code for both phones.</p>

        <div className="sos-recipient-grid">
          <fieldset>
            <legend>Emergency contact</legend>
            {field('emergency_contact_name', 'Contact name')}
            {field('emergency_contact_number', 'Emergency contact phone', {
              type: 'tel', placeholder: '+ country code', masked: status?.emergency_contact_masked,
            })}
          </fieldset>
          <fieldset>
            <legend>Driver phone</legend>
            {field('driver_phone_number', 'Driver phone number', {
              type: 'tel', placeholder: '+ country code', masked: status?.driver_phone_masked,
            })}
          </fieldset>
        </div>

        <div className="sos-field">
          <label htmlFor="sos-voice-provider">Call provider</label>
          <select id="sos-voice-provider" value={form.voice_provider}
            onChange={(event) => setForm({ ...form, voice_provider: event.target.value })}>
            <option value="exotel">Exotel</option>
            <option value="twilio">Twilio</option>
          </select>
        </div>

        {exotel ? (
          <details className="sos-settings" key="exotel">
            <summary>Exotel connection <DispatchStatus value={status?.exotel_ready ? 'CONFIGURED' : 'NOT_CONFIGURED'} /></summary>
            <div className="sos-settings-fields">
              <div className="sos-field">
                <label htmlFor="sos-exotel-region">Exotel account region</label>
                <select id="sos-exotel-region" value={form.exotel_region}
                  onChange={(event) => setForm({ ...form, exotel_region: event.target.value })}>
                  <option value="mumbai">Mumbai (India)</option>
                  <option value="singapore">Singapore</option>
                </select>
              </div>
              {field('exotel_account_sid', 'Exotel account SID')}
              {field('exotel_api_key', 'Exotel API key', { type: 'password', placeholder: 'Leave blank to keep current' })}
              {field('exotel_api_token', 'Exotel API token', { type: 'password', placeholder: 'Leave blank to keep current' })}
              {field('exotel_from_number', 'ExoPhone caller ID', { type: 'tel' })}
              {field('exotel_flow_id', 'Live greeting flow ID')}
              {field('exotel_test_flow_id', 'Test greeting flow ID')}
              <p className="sos-help mt-2">
                Use separate App Bazaar greeting flows. Test and demo calls use the test flow.
                {status?.exotel_test_ready && ' Test settings saved.'}
              </p>
            </div>
          </details>
        ) : (
          <details className="sos-settings" key="twilio">
            <summary>Twilio connection <DispatchStatus value={status?.twilio_ready ? 'CONFIGURED' : 'NOT_CONFIGURED'} /></summary>
            <div className="sos-settings-fields">
              {field('twilio_from_number', 'Twilio caller ID', { type: 'tel', placeholder: '+ country code' })}
              {field('twilio_account_sid', 'Twilio account SID', { placeholder: 'Leave blank to keep current' })}
              {field('twilio_auth_token', 'Twilio auth token', { type: 'password', placeholder: 'Leave blank to keep current' })}
            </div>
          </details>
        )}

        {exotel && (
          <details className="sos-settings">
            <summary>Exotel live SMS <DispatchStatus value={status?.exotel_sms_ready ? 'CONFIGURED' : 'NOT_CONFIGURED'} /></summary>
            <div className="sos-settings-fields">
              <div className="sos-field">
                <label htmlFor="sos-exotel-sms-trial">Use Exotel’s default trial SMS on tests</label>
                <select id="sos-exotel-sms-trial" value={form.exotel_sms_trial}
                  onChange={(event) => setForm({ ...form, exotel_sms_trial: event.target.value })}>
                  <option value="off">Off</option>
                  <option value="on">On</option>
                </select>
              </div>
              {field('exotel_sms_sender', 'Approved live SMS sender ID')}
              {field('exotel_sms_entity_id', 'DLT entity ID')}
              {field('exotel_sms_template_id', 'DLT template ID')}
              {field('exotel_sms_body', 'Approved live SMS text')}
              <p className="sos-help mt-2">Use the exact DLT-approved template. Include <code>{'https://maps.google.com/?q={#var#}'}</code> in the approved text to send the emergency contact a map link.</p>
            </div>
          </details>
        )}

        <details className="sos-settings">
          <summary>Telegram <DispatchStatus value={status?.telegram_configured ? 'CONFIGURED' : 'NOT_CONFIGURED'} /></summary>
          <div className="sos-settings-fields">
            {field('telegram_chat_id', 'Telegram chat ID')}
            {field('telegram_bot_token', 'Telegram bot token', { type: 'password', placeholder: 'Leave blank to keep current' })}
          </div>
        </details>

        <p className="sos-help">Dashboard settings last until the server restarts. Use <code>backend/.env</code> to load them at startup.</p>
        {error && <p className="sos-form-error" role="alert">{error}</p>}
        <div className="sos-actions">
          <button type="button" className="sos-button" disabled={saving} onClick={() => save(true)}>
            <PhoneCall size={16} aria-hidden="true" /> Save and send test alerts
          </button>
          <button type="submit" className="sos-button sos-button-primary" disabled={saving}>Save settings</button>
        </div>
      </form>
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
