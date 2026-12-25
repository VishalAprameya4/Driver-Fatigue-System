export function Button({ icon: Icon, children, tone, pressed, className = '', ...rest }) {
  return (
    <button type="button" className={`btn ${tone ? `btn-${tone}` : ''} ${className}`} aria-pressed={pressed} {...rest}>
      {Icon && <Icon size={17} strokeWidth={1.9} aria-hidden="true" />}
      {children}
    </button>
  )
}

export function Section({ title, aside, children }) {
  return (
    <section className="sec">
      {title && <header><h3>{title}</h3>{aside && <span>{aside}</span>}</header>}
      {children}
    </section>
  )
}

export function Segmented({ value, onChange, options, label }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)} title={o.title}>
          {o.icon ? <o.icon size={16} aria-label={o.label} /> : o.label}
        </button>
      ))}
    </div>
  )
}

export const STATE = {
  SAFE: { label: 'Alert', tone: 'good' },
  CAUTION: { label: 'Getting tired', tone: 'amber' },
  WARNING: { label: 'Drowsy', tone: 'orange' },
  CRITICAL: { label: 'Critical', tone: 'red' },
  DEGRADED: { label: 'Sensor fault', tone: 'violet' },
  NO_DRIVER: { label: 'No driver', tone: 'quiet' },
}

export const MODE = {
  PARKED_STANDBY: 'Standby', MANUAL: 'Driver in control', ASSISTED_LKA: 'Lane assist', SLEEP_ASSIST: 'Autopilot',
  AUTONOMOUS_BRAKE: 'Emergency braking', SAFE_PARK_SCAN: 'Finding a gap', SAFE_PARK_MERGE: 'Pulling over', PARKED_SAFE: 'Parked safely', DEGRADED_ASSIST: 'Limited assist',
}

export const fmtTime = (s = 0) => {
  const t = Math.max(0, Math.floor(s))
  const p = (n) => String(n).padStart(2, '0')
  return t >= 3600 ? `${Math.floor(t / 3600)}:${p(Math.floor(t / 60) % 60)}:${p(t % 60)}` : `${p(Math.floor(t / 60))}:${p(t % 60)}`
}
