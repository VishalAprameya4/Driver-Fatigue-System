import { forwardRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, CircleParking, Hand, MoveHorizontal, OctagonAlert, PhoneCall, Radar, ShieldAlert, TrendingDown } from 'lucide-react'

const ICON = { lka: MoveHorizontal, pilot: MoveHorizontal, aeb: OctagonAlert, critical: OctagonAlert, scan: Radar, parked: CircleParking, cap: TrendingDown, degraded: ShieldAlert }
const spring = { type: 'spring', stiffness: 420, damping: 36 }

const Line = forwardRef(function Line({ tone, icon: Icon, title, detail, children }, ref) {
  return (
    <motion.div ref={ref} layout="position" className={`line tone-${tone}`} initial={{ opacity: 0, y: -14, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10, scale: 0.98 }} transition={spring}>
      <span className="line-icon">{Icon && <Icon size={18} strokeWidth={2.1} aria-hidden="true" />}</span>
      <span className="line-text"><strong>{title}</strong>{detail && <span className="num">{detail}</span>}</span>
      {children}
    </motion.div>
  )
})

function sosText(e, vehicle) {
  const kind = e.incident_id?.startsWith('TEST-') ? 'Test SOS' : e.incident_id?.startsWith('DEMO-') ? 'Demo SOS' : 'SOS'
  if (e.state === 'COUNTDOWN') {
    const left = Math.ceil(e.countdown_remaining_s ?? 0)
    if (left > 0) return [`${kind} call in ${left} s`, vehicle?.parked_safely ? 'Car is parked' : 'Pulling over first']
    return [`${kind} call queued`, 'Starts once the car has stopped']
  }
  const s = e.contact_call_status
  const call = ['REQUESTED', 'SENT'].includes(s) ? 'Calling your emergency contact'
    : s === 'SENDING' ? 'Requesting the call'
      : s?.startsWith('NOT_CONFIGURED') ? 'No contact number set up'
        : s?.startsWith('SKIPPED') ? 'Call skipped for this test' : s === 'UNCONFIRMED' ? 'Call not confirmed' : s === 'FAILED (403)' ? 'Calling account refused the call' : s === 'FAILED (422)' ? 'Contact’s number is not verified in Twilio' : 'Call could not be placed'
  const failed = s === 'ERROR' || /^(FAILED|BLOCKED|INVALID|NOT_CONFIGURED)/.test(s ?? '')
  const others = [e.driver_call_status, e.contact_sms_status, e.telegram_status].some((x) => ['REQUESTED', 'SENT'].includes(x))
  if (failed) return [others ? `${kind} partly sent` : `${kind} not delivered`, call]
  return [`${kind} sent`, call]
}

// The single place the car talks to you: one slim line, highest priority first.
export default function StatusLine({ assist, emergency, recovery, vehicle, offline, onCancelSos, onResume, onSosDetails }) {
  const sos = ['COUNTDOWN', 'DISPATCHED'].includes(emergency?.state)
  const [sosTitle, sosDetail] = sos ? sosText(emergency, vehicle) : []
  const total = emergency?.countdown_total_s || 10
  const frac = Math.max(0, Math.min(1, (emergency?.countdown_remaining_s ?? 0) / total))
  const verifying = recovery?.intervention_latched && !recovery.can_acknowledge && (recovery.progress_pct ?? 0) > 0
  return (
    <div className="status" role="status" aria-live="polite">
      <AnimatePresence mode="popLayout" initial={false}>
        {offline && <Line key="off" tone="red" icon={ShieldAlert} title="Connection lost" detail="Reconnecting" />}
        {sos && (
          <Line key="sos" tone="red" icon={PhoneCall} title={sosTitle} detail={sosDetail}>
            {emergency.state === 'COUNTDOWN' && <span className="line-bar" style={{ transform: `scaleX(${frac})` }} />}
            <button type="button" className="line-link" onClick={onSosDetails}>Details</button>
            <button type="button" className="line-btn" onClick={onCancelSos}>{emergency.state === 'COUNTDOWN' ? 'I’m awake, cancel' : 'Close'}</button>
          </Line>
        )}
        {recovery?.can_acknowledge && (
          <Line key="rec" tone="good" icon={Hand} title="You’re alert again" detail="Take the wheel when ready">
            <button type="button" className="line-btn" onClick={onResume}>Resume driving</button>
          </Line>
        )}
        {verifying && (
          <Line key="ver" tone="cyan" icon={Check} title="Checking you’re awake" detail={`${Math.ceil((recovery.required_alert_s ?? 0) - (recovery.sustained_alert_s ?? 0))} s to go`}>
            <span className="line-bar" style={{ transform: `scaleX(${recovery.progress_pct / 100})` }} />
          </Line>
        )}
        {assist && (
          <Line key={`${assist.key}${assist.done ? 'd' : ''}${assist.id}`}  tone={assist.tone} icon={assist.done ? Check : ICON[assist.key] ?? MoveHorizontal} title={assist.title} detail={assist.detail} />
        )}
      </AnimatePresence>
    </div>
  )
}
