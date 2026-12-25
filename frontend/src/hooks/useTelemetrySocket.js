import { useCallback, useEffect, useRef, useState } from 'react'
import { pushSnapshot } from '../scene/feed'

export function useTelemetrySocket() {
  const [data, setData] = useState(null)
  const [wsConnected, setWsConnected] = useState(false)
  const [error, setError] = useState(null)
  const wsRef = useRef(null)
  const reconnectTimerRef = useRef(null)
  const mountedRef = useRef(true)

  // Use REST for explicit button actions so caller receives actual server ack & message,
  // and use WebSocket directly for high-frequency continuous inputs (like steering slider).
  const sendCommand = useCallback(async (payload, fastFire = false) => {
    const ws = wsRef.current
    if (fastFire && ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(payload))
        return { ok: true }
      } catch {
        // fallback to REST
      }
    }
    try {
      const res = await fetch('/api/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      return await res.json()
    } catch (err) {
      return { ok: false, message: err.message }
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    let backoffMs = 800
    let lastTimestamp = null
    let lastUpdate = performance.now()

    function acceptSnapshot(snapshot) {
      if (!Number.isFinite(snapshot?.timestamp) || snapshot.timestamp <= lastTimestamp) return false
      lastTimestamp = snapshot.timestamp
      lastUpdate = performance.now()
      pushSnapshot(snapshot)
      setData(snapshot)
      return true
    }

    function connect() {
      if (!mountedRef.current) return
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      const wsUrl = `${proto}//${window.location.host}/ws/telemetry`
      const ws = new WebSocket(wsUrl)
      wsRef.current = ws
      lastUpdate = performance.now()

      ws.onmessage = (evt) => {
        if (!mountedRef.current || wsRef.current !== ws) return
        try {
          const parsed = JSON.parse(evt.data)
          if (acceptSnapshot(parsed)) {
            setWsConnected(true)
            setError(null)
            backoffMs = 800
          }
        } catch {
          // ignore malformed frame
        }
      }

      ws.onerror = () => {
        if (!mountedRef.current || wsRef.current !== ws) return
        setError('WebSocket connection issue — reconnecting')
      }

      ws.onclose = () => {
        if (!mountedRef.current || wsRef.current !== ws) return
        setWsConnected(false)
        wsRef.current = null
        reconnectTimerRef.current = setTimeout(() => {
          backoffMs = Math.min(4000, backoffMs * 1.4)
          connect()
        }, backoffMs)
      }
    }

    const watchdog = setInterval(() => {
      const ws = wsRef.current
      if (ws?.readyState === WebSocket.OPEN && performance.now() - lastUpdate > 3000) {
        setWsConnected(false)
        setError('Live telemetry stalled. Reconnecting…')
        ws.close()
      }
    }, 1000)

    fetch('/api/state')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (mountedRef.current) acceptSnapshot(json)
      })
      .catch(() => {})

    connect()

    return () => {
      mountedRef.current = false
      clearInterval(watchdog)
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current)
      const ws = wsRef.current
      wsRef.current = null
      ws?.close()
    }
  }, [sendCommand])

  const sessionActive = data?.session_active === true
  useEffect(() => {
    if (!sessionActive) return
    const geolocation = navigator.geolocation
    let locationActive = true
    let locationTimer
    if (geolocation) {
      const refreshLocation = () => geolocation.getCurrentPosition(
        (pos) => {
          if (!locationActive) return
          sendCommand({
            action: 'update_location',
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            captured_at_ms: pos.timestamp,
          })
        },
        () => {},
        { enableHighAccuracy: true, timeout: 6000 }
      )
      refreshLocation()
      locationTimer = setInterval(refreshLocation, 10_000)
    }

    return () => {
      locationActive = false
      clearInterval(locationTimer)
    }
  }, [sessionActive, sendCommand])

  return { data, wsConnected, error, sendCommand }
}
