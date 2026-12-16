import { useCallback, useEffect, useRef, useState } from 'react'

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

    function connect() {
      if (!mountedRef.current) return
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      const wsUrl = `${proto}//${window.location.host}/ws/telemetry`
      const ws = new WebSocket(wsUrl)
      wsRef.current = ws

      ws.onopen = () => {
        if (!mountedRef.current) return
        setWsConnected(true)
        setError(null)
        backoffMs = 800
      }

      ws.onmessage = (evt) => {
        if (!mountedRef.current) return
        try {
          const parsed = JSON.parse(evt.data)
          setData(parsed)
        } catch {
          // ignore malformed frame
        }
      }

      ws.onerror = () => {
        if (!mountedRef.current) return
        setError('WebSocket connection issue — reconnecting')
      }

      ws.onclose = () => {
        if (!mountedRef.current) return
        setWsConnected(false)
        wsRef.current = null
        reconnectTimerRef.current = setTimeout(() => {
          backoffMs = Math.min(4000, backoffMs * 1.4)
          connect()
        }, backoffMs)
      }
    }

    fetch('/api/state')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (mountedRef.current && json && json.timestamp) setData(json)
      })
      .catch(() => {})

    connect()

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          sendCommand({
            action: 'update_location',
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
          })
        },
        () => {},
        { enableHighAccuracy: true, timeout: 6000 }
      )
    }

    return () => {
      mountedRef.current = false
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current)
      if (wsRef.current) wsRef.current.close()
    }
  }, [sendCommand])

  return { data, wsConnected, error, sendCommand }
}
