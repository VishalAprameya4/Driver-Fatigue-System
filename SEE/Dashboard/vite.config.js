import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SHARED_JSON = 'C:\\Users\\Vishal\\Documents\\Codex\\2026-07-06\\files-mentioned-by-the-user-you\\SEE\\src\\dashboard_state.json'

// Custom Vite plugin: serves /api/state by reading the JSON file from disk
function sharedJsonPlugin() {
  return {
    name: 'shared-json-server',
    configureServer(server) {
      server.middlewares.use('/api/state', (req, res) => {
        try {
          // Always read fresh from disk (no cache)
          const raw = fs.readFileSync(SHARED_JSON, 'utf-8')
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate')
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.end(raw)
        } catch (err) {
          res.statusCode = 503
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: 'dashboard_state.json not found', detail: err.message }))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), sharedJsonPlugin()],
  server: {
    port: 5173,
    open: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
