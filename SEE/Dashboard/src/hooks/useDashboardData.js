import { useState, useEffect, useRef, useCallback } from 'react'

const JSON_URL = '/api/state'
const POLL_INTERVAL = 1000 // ms

export function useDashboardData() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [jsonConnected, setJsonConnected] = useState(false)
  const lastTimestamp = useRef(null)

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch(`${JSON_URL}?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()

      // Only trigger re-render if timestamp changed or first load
      if (json.timestamp !== lastTimestamp.current) {
        lastTimestamp.current = json.timestamp
        setData(json)
      }
      setJsonConnected(true)
      setError(null)
    } catch (err) {
      setJsonConnected(false)
      setError(err.message)
    }
  }, [])

  useEffect(() => {
    fetchData() // immediate first fetch
    const id = setInterval(fetchData, POLL_INTERVAL)
    return () => clearInterval(id)
  }, [fetchData])

  return { data, error, jsonConnected }
}
