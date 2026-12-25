import { useEffect, useRef } from 'react'

export function useVoiceAlerts(data, muted) {
  const prevRiskRef = useRef(null)
  const prevModeRef = useRef(null)
  const prevSosRef = useRef(null)
  const prevCallRef = useRef('')
  const prevRecoveryRef = useRef(null)
  const lastSpokenAtRef = useRef(0)

  useEffect(() => {
    if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      return
    }
    if (!data || muted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return
    }

    const speak = (text, priority = false) => {
      const now = Date.now()
      if (!priority && now - lastSpokenAtRef.current < 3500) return
      lastSpokenAtRef.current = now
      try {
        if (priority) window.speechSynthesis.cancel()
        const u = new SpeechSynthesisUtterance(text)
        u.rate = 1.04
        u.pitch = 1.0
        window.speechSynthesis.speak(u)
      } catch {
        // ignore speech synthesis restrictions
      }
    }

    const risk = data.driver_state
    const mode = data.vehicle?.control_mode
    const sos = data.emergency?.state
    const canResume = data.recovery?.can_acknowledge === true

    if (risk !== prevRiskRef.current) {
      if (risk === 'CAUTION' && !data.driver?.eyes_closed) {
        speak('Caution. Early fatigue indicators detected. Stay alert.')
      } else if (risk === 'WARNING') {
        speak('Warning. Elevated driver fatigue. Speed reduction and lane keeping assist engaged.', true)
      } else if (risk === 'CRITICAL') {
        speak(data.driver?.microsleep
          ? 'Critical alert. Eyes closed. Stay alert.'
          : 'Critical fatigue detected. Automatic braking engaged.', true)
      } else if (risk === 'DEGRADED') {
        speak('System notice. Sensor fault detected. Operating in degraded safety mode.')
      } else if (risk === 'SAFE' && mode === 'MANUAL' && prevRiskRef.current && prevRiskRef.current !== 'NO_DRIVER') {
        window.speechSynthesis.cancel()
      }
      prevRiskRef.current = risk
    }

    if (mode !== prevModeRef.current) {
      if (mode === 'SAFE_PARK_SCAN' || mode === 'SAFE_PARK_MERGE') {
        speak('Critical drowsiness detected. Engaging hazard lights and autonomous roadside parking.', true)
      } else if (mode === 'PARKED_SAFE') {
        speak('Vehicle safely parked on the roadside shoulder.', true)
      }
      prevModeRef.current = mode
    }

    if (sos !== prevSosRef.current) {
      if (sos === 'COUNTDOWN') {
        const seconds = Math.ceil(data.emergency?.countdown_remaining_s ?? 10)
        speak('Driver unresponsive. SOS countdown, ' + seconds + ' seconds. The call will start once safely parked.', true)
      } else if (sos === 'DISPATCHED') {
        speak(/^(TEST|DEMO)-/.test(data.emergency?.incident_id || '') ? 'SOS test started.' : 'SOS activated.', true)
      } else if (sos === 'ABORTED' || sos === 'IDLE') {
        window.speechSynthesis.cancel()
      }
      prevSosRef.current = sos
    }

    const call = data.emergency?.contact_call_status ?? ''
    if (call !== prevCallRef.current) {
      if (/^(FAILED|ERROR)/.test(call)) speak('Warning. The emergency call did not go through.', true)
      prevCallRef.current = call
    }

    if (canResume && !prevRecoveryRef.current) {
      speak('Alertness verified. Click Resume Manual Control to continue driving.', true)
    }
    prevRecoveryRef.current = canResume
  }, [data, muted])
}
