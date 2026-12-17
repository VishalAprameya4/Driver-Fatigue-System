export default function RecoveryBanner({ recovery, onAcknowledge }) {
  if (!recovery?.intervention_latched) return null

  return (
    <aside className="panel recovery-panel sos-notice" aria-label="Driver recovery">
      <strong>Driver recovery</strong>
      <p>{recovery.message}</p>
      {recovery.can_acknowledge && (
        <button type="button" onClick={onAcknowledge} className="sos-button sos-button-primary">
          Resume Manual Control
        </button>
      )}
    </aside>
  )
}
