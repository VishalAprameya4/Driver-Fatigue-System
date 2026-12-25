import { useEffect, useRef, useState } from 'react'
import { BedDouble, Download, Eye, PhoneCall, RefreshCw, RotateCcw, SunMoon, TrafficCone, Truck, UserCheck } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { QUALITY } from '../scene/quality'
import { refreshCamera } from './CameraFeed'
import { Button, Section, Segmented, fmtTime } from './ui'

/* ── Demo ─────────────────────────────────────────────────────────────── */
export function DemoDrawer({ data, send, steer, setSteer, physical }) {
  const asleep = Boolean(data.demo_sleep_override)
  const virtual = Boolean(data.virtual_driver_mode)
  const traffic = (scenario) => () => send({ action: 'spawn_traffic_scenario', scenario })
  return (
    <>
      <Section title="Driver">
        <Button icon={BedDouble} tone={asleep ? 'stop' : 'main'} pressed={asleep} onClick={() => send({ action: 'set_demo_sleep', enabled: !asleep })}>{asleep ? 'Wake the driver' : 'Put the driver to sleep'}</Button>
        <p className="hint">The car takes over, pulls onto the shoulder, then starts the SOS call. If SOS contacts are set up, this places a real test call.</p>
        <Button icon={UserCheck} pressed={virtual} onClick={() => send({ action: 'set_virtual_driver', enabled: !virtual })}>{virtual ? 'Stop simulating a driver' : 'Simulate an awake driver'}</Button>
        <p className="hint">Use this when there is no webcam.</p>
      </Section>
      <Section title="Traffic">
        <div className="stack">
          <Button icon={TrafficCone} onClick={traffic('slow_ahead')}>Slow car ahead</Button>
          <Button icon={Truck} onClick={traffic('right_lane_blocker')}>Truck blocking the right lane</Button>
          <Button icon={RefreshCw} onClick={traffic('clear_traffic')}>Reset traffic</Button>
        </div>
      </Section>
      <Section title="Steering">
        {physical ? <p className="hint good">The physical steering wheel is connected.</p> : (
          <>
            <input type="range" aria-label="Virtual steering" min="-1" max="1" step="0.05" value={steer} onChange={(e) => setSteer(parseFloat(e.target.value))} />
            <div className="row3">
              <Button onClick={() => setSteer(-0.6)}>Left</Button>
              <Button onClick={() => setSteer(0)}>Centre</Button>
              <Button onClick={() => setSteer(0.6)}>Right</Button>
            </div>
            <p className="hint">Or hold <kbd>A</kbd> <kbd>D</kbd> or the arrow keys.</p>
          </>
        )}
      </Section>
    </>
  )
}

/* ── Driver signals ───────────────────────────────────────────────────── */
const METRICS = [
  ['ear', 'Eye openness (EAR)', 3, '', (v) => (v < 0.19 ? 'red' : v < 0.23 ? 'orange' : 'good')],
  ['mar', 'Mouth openness (MAR)', 3, '', (v) => (v > 0.55 ? 'red' : v > 0.42 ? 'orange' : 'good')],
  ['perclos', 'PERCLOS', 1, '%', (v) => (v > 35 ? 'red' : v > 15 ? 'orange' : 'good')],
  ['blink_rate', 'Blink rate', 0, '/min'],
  ['blink_duration_ms', 'Blink length', 0, 'ms', (v) => (v > 450 ? 'red' : v > 260 ? 'orange' : 'good')],
  ['yawn_count', 'Yawns, 10 min', 0, '', (v) => (v >= 5 ? 'red' : v >= 2 ? 'amber' : 'good')],
  ['eye_rub_count', 'Eye rubs', 0, '', (v) => (v >= 3 ? 'red' : v >= 1 ? 'amber' : 'good')],
  ['microsleep_count', 'Microsleeps', 0, '', (v) => (v >= 1 ? 'red' : 'good')],
  ['head_pitch', 'Head pitch', 1, '°'],
  ['head_yaw', 'Head yaw', 1, '°'],
  ['mpu_roll_deg', 'Wheel tilt', 1, '°'],
  ['face_quality', 'Face quality', 0, '%', (v) => (v < 45 ? 'red' : v < 65 ? 'amber' : 'good')],
]
const SIGNS = [
  ['present', 'Driver present', true], ['face_detected', 'Face tracked', true], ['normal_blink', 'Normal blink', null], ['long_blink', 'Long blink'], ['microsleep', 'Microsleep'],
  ['yawning', 'Yawning'], ['eye_rub', 'Rubbing eyes'], ['head_nod', 'Head nodding'], ['side_tilt', 'Head tilted'], ['looking_away', 'Looking away'], ['eyes_closed', 'Eyes closed'],
]

export function DriverDrawer({ data, send }) {
  const m = { ...data.metrics, mpu_roll_deg: data.sensors?.mpu_roll_deg }
  const s = data.sensors ?? {}
  const lat = data.latency ?? {}
  const d = data.driver ?? {}
  const factors = (data.contributing_factors ?? []).slice(0, 6)
  const ms = (v) => (v != null ? `${v.toFixed(1)} ms` : '–')
  const health = [
    ['Webcam', s.camera_active && s.camera_usable ? 'good' : s.camera_active ? 'amber' : 'red', s.camera_active && s.camera_usable ? `${(s.fps ?? 0).toFixed(0)} FPS` : s.camera_reason || 'Offline'],
    ['Arduino Uno', s.uno_connected ? 'good' : s.serial_fault ? 'red' : 'quiet', s.uno_connected ? s.port_name || 'Connected' : s.serial_fault ? 'Heartbeat lost' : 'Not connected'],
    ['MPU6050', s.uno_connected && s.mpu_healthy ? 'good' : s.uno_connected ? 'red' : 'quiet', s.uno_connected && s.mpu_healthy ? `Wobble ${(s.wobble_score ?? 0).toFixed(0)}` : 'Inactive'],
    ...(s.ir_present != null ? [['Seat IR sensor', s.ir_fault ? 'amber' : 'good', s.ir_fault ? 'Overridden by camera' : s.ir_present ? 'Occupied' : 'Vacant']] : []),
  ]
  return (
    <>
      {data.active_alerts?.length > 0 && <Section title="Advisories"><ul className="plain">{data.active_alerts.map((a, i) => <li key={i} className={/^(CRITICAL|DEGRADED)/.test(a) ? 'tone-red' : 'tone-amber'}>{a}</li>)}</ul></Section>}
      <Section title="Why this score" aside="Points added">
        {factors.length === 0 ? <p className="hint">Waiting for the driver.</p> : factors.map((f, i) => {
          const c = Number(f.contribution || 0)
          const w = Math.round(Number(f.weight || 0) * 100)
          return (
            <div key={`${f.factor}${i}`} className="factor">
              <span>{f.factor}<small>{f.detail}</small></span><b className="num">+{c.toFixed(1)}</b>
              <i className="track"><i style={{ transform: `scaleX(${Math.min(1, c / Math.max(1, w))})` }} className={c >= 18 ? 'bg-red' : c >= 10 ? 'bg-orange' : c >= 4 ? 'bg-amber' : ''} /></i>
            </div>
          )
        })}
      </Section>
      <Section title="Signs of fatigue">
        <ul className="signs">{SIGNS.map(([k, label, want]) => {
          const on = Boolean(d[k])
          return <li key={k} className={want === null ? (on ? 'tone-good' : 'tone-quiet') : want ? (on ? 'tone-good' : 'tone-red') : on ? 'tone-red' : 'tone-quiet'}><i />{label}<span className="sr-only">{on ? ' yes' : ' no'}</span></li>
        })}</ul>
      </Section>
      <Section title="Measurements" aside={`Eyes count as closed below ${(data.calibration?.ear_closed_threshold ?? 0.2).toFixed(3)}`}>
        <dl className="nums">{METRICS.map(([k, label, dp, unit, tone]) => {
          const v = m[k]
          return <div key={k} className={v != null && tone ? `tone-${tone(Number(v))}` : ''}><dt>{label}</dt><dd className="num">{v != null ? Number(v).toFixed(dp) : '–'}<small>{unit}</small></dd></div>
        })}</dl>
      </Section>
      <Section title="Hardware">
        <ul className="health">{health.map(([n, t, sub]) => <li key={n} className={`tone-${t}`}><i /><span>{n}</span><b>{sub}</b></li>)}</ul>
        <dl className="nums"><div><dt>Vision time</dt><dd className="num">{ms(lat.cv_ms)}</dd></div><div><dt>Uno round trip</dt><dd className="num">{ms(lat.serial_rtt_ms)}</dd></div><div><dt>Buzzer</dt><dd>{(s.buzzer_mode || 'SAFE').toLowerCase()}</dd></div></dl>
      </Section>
      <Section title="Camera">
        <dl className="nums"><div><dt>Brightness</dt><dd className="num">{(m.brightness ?? 0).toFixed(0)}</dd></div><div><dt>Sharpness</dt><dd className="num">{(m.blur_score ?? 0).toFixed(0)}</dd></div><div><dt>Frame rate</dt><dd className="num">{(s.fps ?? 0).toFixed(0)}<small>FPS</small></dd></div></dl>
        <div className="row2">
          <Button icon={SunMoon} pressed={Boolean(s.show_normalized)} onClick={() => send({ action: 'toggle_normalized_view' })}>Low-light view (CLAHE)</Button>
          <Button icon={RefreshCw} onClick={refreshCamera}>Refresh camera</Button>
        </div>
      </Section>
    </>
  )
}

/* ── Trip ─────────────────────────────────────────────────────────────── */
const clock = (d) => d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

function Trend({ rows, k, name, color, max, zones = [], unit }) {
  const last = rows.at(-1)?.[k] ?? 0
  return (
    <figure className="trend">
      <figcaption><span>{name}</span><b className="num">{Math.round(last)}<small>{unit}</small></b></figcaption>
      <ResponsiveContainer width="100%" height={92}>
        <LineChart data={rows} syncId="trip" margin={{ top: 6, right: 4, bottom: 0, left: -26 }}>
          <CartesianGrid stroke="#ffffff14" vertical={false} />
          {zones.map(([y, c]) => <ReferenceLine key={y} y={y} stroke={c} strokeOpacity={0.55} strokeDasharray="3 4" />)}
          <XAxis dataKey="time" hide />
          <YAxis domain={[0, max]} ticks={[0, max / 2, max]} tick={{ fill: '#a3adb3', fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip isAnimationActive={false} contentStyle={{ background: '#12171b', border: '1px solid #ffffff22', borderRadius: 8, fontSize: 12 }} labelStyle={{ color: '#a3adb3' }} itemStyle={{ color: '#fff' }} formatter={(v) => [`${Math.round(v)} ${unit}`, name]} />
          <Line type="monotone" dataKey={k} stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </figure>
  )
}

export function TripDrawer({ data, send, log }) {
  const [sum, setSum] = useState(null)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    const load = () => fetch('/api/trip/summary').then((r) => (r.ok ? r.json() : null)).then((d) => d && setSum(d)).catch(() => {})
    load()
    const id = setInterval(load, 3000)
    return () => clearInterval(id)
  }, [])
  const rows = (data.fatigue_history ?? []).map((p) => ({ ...p, time: p.timestamp ? clock(new Date(p.timestamp * 1000)) : '' }))
  const events = [...(data.timeline ?? [])].reverse()
  const tone = { CRITICAL: 'red', WARNING: 'orange', CAUTION: 'amber' }
  return (
    <>
      <Section>
        {rows.length < 2 ? <p className="hint">Collecting data.</p> : (
          <>
            <Trend rows={rows} k="score" name="Fatigue" color="#ffb02e" max={100} unit="" zones={[[25, '#ffb02e'], [50, '#ff8142'], [75, '#ff5a4d']]} />
            <Trend rows={rows} k="speed" name="Speed" color="#38d6ff" max={100} unit="km/h" />
          </>
        )}
      </Section>
      <Section title="What the car corrected" aside={log.length || ''}>
        {log.length === 0 ? <p className="hint">Nothing yet.</p> : <ul className="log">{log.slice(0, 12).map((e) => <li key={e.id} className={`tone-${e.tone}`}><i /><span>{e.title}<small>{e.detail}</small></span><time className="num">{clock(e.time)}</time></li>)}</ul>}
      </Section>
      {sum && (
        <Section title="Totals">
          <dl className="nums">{[
            ['Duration', fmtTime(sum.duration_s)], ['Highest fatigue', Math.round(sum.max_fatigue_score)], ['Average fatigue', Math.round(sum.avg_fatigue_score)],
            ['Microsleeps', sum.microsleep_events], ['Yawns', sum.yawn_events], ['Eye rubs', sum.eye_rub_events], ['Lane assists', sum.lka_interventions], ['Safe stops', sum.safe_park_events],
            ['SOS sent', sum.sos_dispatches], ['Recoveries', sum.recovery_verifications], ['Sensor faults', sum.sensor_faults], ['Samples', sum.total_samples],
          ].map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>)}</dl>
        </Section>
      )}
      <Section title="Event log" aside={events.length}>
        <ul className="log scroll">{events.map((e, i) => <li key={`${e.timestamp}${i}`} className={`tone-${tone[e.type] ?? 'quiet'}`}><i /><span>{e.event}</span><time className="num">{e.time_str}</time></li>)}</ul>
      </Section>
      <Section title="Recording">
        <div className="row2">
          <a className="btn" href="/api/trip/export?format=csv" download><Download size={17} aria-hidden="true" />Export CSV</a>
          <a className="btn" href="/api/trip/export?format=json" download><Download size={17} aria-hidden="true" />Export JSON</a>
        </div>
        {sum?.log_file && <p className="hint path">{sum.log_file}</p>}
        <Button icon={RotateCcw} tone={confirm ? 'stop' : undefined} onBlur={() => setConfirm(false)} onClick={() => {
          if (!confirm) return setConfirm(true)
          window.speechSynthesis?.cancel()
          setConfirm(false)
          return send({ action: 'reset_trip' })
        }}>{confirm ? 'Click again to reset the trip' : 'Reset trip'}</Button>
      </Section>
    </>
  )
}

/* ── Setup ────────────────────────────────────────────────────────────── */
const KSS = ['', 'Extremely alert', 'Very alert', 'Alert', 'Rather alert', 'Neither alert nor sleepy', 'Some signs of sleepiness', 'Sleepy, no effort to stay awake', 'Sleepy, some effort to stay awake', 'Very sleepy, fighting sleep']

export function SetupDrawer({ data, send, quality, setQuality, physical }) {
  const c = data.calibration ?? {}
  const [kss, setKss] = useState(data.questionnaire?.kss ?? 3)
  const [hours, setHours] = useState(7)
  const pct = Math.round((c.progress || 0) * 100)
  return (
    <>
      <Section title="Learn my face" aside={c.calibrated ? 'Personal' : 'Default'}>
        <p className="hint">Sit normally and look straight ahead with your eyes open for 8 seconds.</p>
        {c.active ? (
          <>
            <i className="track big"><i style={{ transform: `scaleX(${pct / 100})` }} /></i>
            <Button onClick={() => send({ action: 'cancel_calibration' })}>Cancel, {pct}% done</Button>
          </>
        ) : <Button icon={Eye} tone="main" onClick={() => send({ action: 'start_calibration' })}>Start 8 s calibration</Button>}
        <p className={`hint ${data.driver?.face_detected ? 'good' : 'warn'}`}>{data.driver?.face_detected ? `Face found, eye openness ${(data.metrics?.ear ?? 0).toFixed(3)}` : 'No face found yet'}</p>
        <dl className="nums">
          <div><dt>Eye baseline</dt><dd className="num">{(c.baseline_ear ?? 0.28).toFixed(3)}</dd></div>
          <div><dt>Closed below</dt><dd className="num">{(c.ear_closed_threshold ?? 0.2).toFixed(3)}</dd></div>
          <div><dt>Yawn above</dt><dd className="num">{(c.mar_yawn_threshold ?? 0.52).toFixed(3)}</dd></div>
        </dl>
        {c.quality_note && <p className="hint">{c.quality_note}</p>}
        <Button icon={RotateCcw} onClick={() => send({ action: 'reset_calibration' })}>Use default values</Button>
      </Section>
      <Section title="Steering wheel">
        <p className="hint">{physical ? `Connected, tilt ${(data.sensors?.mpu_roll_deg ?? 0).toFixed(1)}°. Hold it straight, then centre it.` : 'Connect the Arduino and MPU6050 to centre the wheel.'}</p>
        <Button disabled={!physical} onClick={() => send({ action: 'center_steering' })}>Centre steering</Button>
      </Section>
      <Section title="How sleepy are you?" aside={`KSS ${kss} of 9`}>
        <label className="field"><span>{KSS[kss]}</span><input type="range" min="1" max="9" value={kss} onChange={(e) => setKss(Number(e.target.value))} aria-label="Karolinska Sleepiness Scale" /></label>
        <label className="field"><span>Slept {hours.toFixed(1)} hours in the last 24</span><input type="range" min="1" max="10" step="0.5" value={hours} onChange={(e) => setHours(Number(e.target.value))} aria-label="Hours slept" /></label>
        <Button onClick={() => send({ action: 'set_questionnaire', kss, hours_slept: hours })}>Save answers</Button>
      </Section>
      <Section title="Graphics">
        <Segmented label="Graphics quality" value={quality} onChange={setQuality} options={Object.entries(QUALITY).map(([id, q]) => ({ id, label: q.label }))} />
        <p className="hint">{QUALITY[quality].hint}</p>
      </Section>
    </>
  )
}

/* ── SOS ──────────────────────────────────────────────────────────────── */
const LABELS = {
  STANDBY: 'Standby', PENDING: 'After countdown', SENDING: 'Requesting', REQUESTED: 'Request accepted', SENT: 'Sent', CONFIGURED: 'Set up', SHARED_NUMBER: 'Shares contact’s call', SKIPPED: 'Skipped for this test',
  NOT_CONFIGURED: 'Not set up', 'NOT_CONFIGURED (SIMULATED)': 'Not set up', LOCATION_UNAVAILABLE: 'GPS unavailable', BLOCKED_PUBLIC_NUMBER: 'Blocked number', INVALID_NUMBER: 'Invalid number', ERROR: 'Request failed', UNCONFIRMED: 'Not confirmed',
}
function Dispatch({ value }) {
  const bad = ['ERROR', 'INVALID_NUMBER', 'LOCATION_UNAVAILABLE', 'UNCONFIRMED'].includes(value) || /^(FAILED|BLOCKED)/.test(value ?? '')
  const tone = bad ? 'red' : ['REQUESTED', 'SENT', 'CONFIGURED'].includes(value) ? 'good' : value === 'SENDING' ? 'amber' : 'quiet'
  return <b className={`tone-${tone} toned`}>{LABELS[value] ?? (/^FAILED/.test(value ?? '') ? value.replace('FAILED', 'Refused') : value) ?? LABELS.STANDBY}</b>
}

const EMPTY = Object.fromEntries(['emergency_contact_name', 'emergency_contact_number', 'driver_phone_number', 'exotel_account_sid', 'exotel_api_key', 'exotel_api_token', 'exotel_from_number', 'exotel_flow_id', 'exotel_test_flow_id', 'exotel_sms_sender', 'exotel_sms_entity_id', 'exotel_sms_template_id', 'exotel_sms_body', 'twilio_from_number', 'twilio_account_sid', 'twilio_auth_token', 'telegram_bot_token', 'telegram_chat_id'].map((k) => [k, '']))
Object.assign(EMPTY, { voice_provider: 'twilio', exotel_region: 'mumbai', exotel_sms_trial: 'off' })
const PREFILL = ['exotel_account_sid', 'exotel_from_number', 'exotel_flow_id', 'exotel_test_flow_id', 'exotel_sms_sender', 'exotel_sms_entity_id', 'exotel_sms_template_id', 'exotel_sms_body', 'telegram_chat_id', 'twilio_from_number', 'emergency_contact_name']
const KEEP = 'Leave blank to keep current'

export function SosDrawer({ data, send }) {
  const e = data.emergency ?? {}
  const live = ['COUNTDOWN', 'DISPATCHED'].includes(e.state)
  const [status, setStatus] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  useEffect(() => {
    const abort = new AbortController()
    fetch('/api/emergency/config', { signal: abort.signal })
      .then((r) => { if (!r.ok) throw new Error('SOS settings could not be loaded.'); return r.json() })
      .then((cfg) => {
        setStatus(cfg)
        setForm({ ...EMPTY, ...Object.fromEntries(PREFILL.map((k) => [k, cfg[k] || ''])), voice_provider: cfg.voice_provider || 'twilio', exotel_region: cfg.exotel_region || 'mumbai', exotel_sms_trial: cfg.exotel_sms_trial || 'off' })
      })
      .catch((err) => { if (!abort.signal.aborted) setError(err.message) })
    return () => abort.abort()
  }, [reload])

  async function save(test) {
    setError('')
    setSaving(true)
    try {
      const config = Object.fromEntries(Object.entries(form).filter(([, v]) => v === null || v.trim()))
      const saved = await send({ action: 'update_emergency_config', config })
      if (!saved?.ok) throw new Error(saved?.message || 'SOS settings could not be saved.')
      if (test) {
        const t = await send({ action: 'test_emergency_alert' })
        if (!t?.ok) throw new Error(t?.message || 'The test could not start.')
      }
      if (alive.current) setReload((n) => n + 1)
    } catch (err) {
      if (alive.current) setError(err.message)
    } finally {
      if (alive.current) setSaving(false)
    }
  }

  const set = (k) => (ev) => setForm({ ...form, [k]: ev.target.value })
  const field = (k, label, { type = 'text', placeholder = '', masked = '' } = {}) => {
    const removed = form[k] === null
    return (
      <label className="field"><span>{label}</span>
        <input name={k} type={type} autoComplete="off" value={form[k] ?? ''} placeholder={removed ? 'Removed when you save' : masked || placeholder} onChange={set(k)} />
        {masked && <button type="button" className="link" onClick={(ev) => { ev.preventDefault(); setForm({ ...form, [k]: removed ? '' : null }) }}>{removed ? 'Keep current number' : 'Remove saved number'}</button>}
      </label>
    )
  }
  const select = (k, label, opts) => <label className="field"><span>{label}</span><select value={form[k]} onChange={set(k)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
  const group = (title, ok, kids) => <details><summary>{title}<Dispatch value={ok ? 'CONFIGURED' : 'NOT_CONFIGURED'} /></summary>{kids}</details>
  const exotel = form.voice_provider === 'exotel'

  return (
    <>
      <Section title={live ? 'Current SOS' : 'Status'}>
        <dl className="pairs">
          <div><dt>Contact call</dt><dd><Dispatch value={e.contact_call_status} /></dd></div>
          <div><dt>Driver call</dt><dd><Dispatch value={e.driver_call_status} /></dd></div>
          <div><dt>Contact SMS</dt><dd><Dispatch value={e.contact_sms_status} /></dd></div>
          <div><dt>Telegram</dt><dd><Dispatch value={e.telegram_status} /></dd></div>
          <div><dt>Location</dt><dd>{e.location_label || 'Unavailable'}</dd></div>
        </dl>
        {e.call_error && <p className="hint bad" role="alert">{e.call_error}</p>}
        {live && <Button tone="stop" onClick={() => send({ action: 'cancel_sos' })}>{e.state === 'COUNTDOWN' ? 'Cancel SOS, I’m awake' : 'Close SOS'}</Button>}
        {e.dispatch_log?.length > 0 && <details><summary>Dispatch log</summary><ul className="plain small">{e.dispatch_log.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
      </Section>
      <form onSubmit={(ev) => { ev.preventDefault(); save(false) }}>
        <Section title="Who to call">
          {field('emergency_contact_name', 'Contact name')}
          {field('emergency_contact_number', 'Contact phone', { type: 'tel', placeholder: '+ country code', masked: status?.emergency_contact_masked })}
          {field('driver_phone_number', 'Driver phone', { type: 'tel', placeholder: '+ country code', masked: status?.driver_phone_masked })}
        </Section>
        <Section title="Call service">
          {select('voice_provider', 'Provider', [['exotel', 'Exotel'], ['twilio', 'Twilio']])}
          {exotel ? group('Exotel connection', status?.exotel_ready, <>
            {select('exotel_region', 'Account region', [['mumbai', 'Mumbai (India)'], ['singapore', 'Singapore']])}
            {field('exotel_account_sid', 'Account SID')}
            {field('exotel_api_key', 'API key', { type: 'password', placeholder: KEEP })}
            {field('exotel_api_token', 'API token', { type: 'password', placeholder: KEEP })}
            {field('exotel_from_number', 'ExoPhone caller ID', { type: 'tel' })}
            {field('exotel_flow_id', 'Live greeting flow ID')}
            {field('exotel_test_flow_id', 'Test greeting flow ID')}
            <p className="hint">Use separate App Bazaar greeting flows. Test and demo calls use the test flow.{status?.exotel_test_ready && ' Test settings saved.'}</p>
          </>) : group('Twilio connection', status?.twilio_ready, <>
            {field('twilio_from_number', 'Caller ID', { type: 'tel', placeholder: '+ country code' })}
            {field('twilio_account_sid', 'Account SID', { placeholder: KEEP })}
            {field('twilio_auth_token', 'Auth token', { type: 'password', placeholder: KEEP })}
          </>)}
          {exotel && group('Exotel live SMS', status?.exotel_sms_ready, <>
            {select('exotel_sms_trial', 'Use Exotel’s default trial SMS on tests', [['off', 'Off'], ['on', 'On']])}
            {field('exotel_sms_sender', 'Approved sender ID')}
            {field('exotel_sms_entity_id', 'DLT entity ID')}
            {field('exotel_sms_template_id', 'DLT template ID')}
            {field('exotel_sms_body', 'Approved SMS text')}
            <p className="hint">Use the exact DLT-approved template. Include <code className="wrap">{'https://maps.google.com/?q={#var#}'}</code> in the approved text to send a map link.</p>
          </>)}
          {group('Telegram', status?.telegram_configured, <>
            {field('telegram_chat_id', 'Chat ID')}
            {field('telegram_bot_token', 'Bot token', { type: 'password', placeholder: KEEP })}
          </>)}
          <p className="hint">These last until the server restarts. Put them in <code>backend/.env</code> to keep them.</p>
          {error && <p className="hint bad" role="alert">{error}</p>}
          <Button type="submit" tone="main" disabled={saving}>Save</Button>
          <Button icon={PhoneCall} disabled={saving} onClick={() => save(true)}>Save and send test alerts</Button>
        </Section>
      </form>
    </>
  )
}
