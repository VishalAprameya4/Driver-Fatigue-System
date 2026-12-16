import { motion } from 'framer-motion'
import { Brain } from 'lucide-react'

export default function DecisionExplainer({ factors = [] }) {
  if (!factors || factors.length === 0) return null

  return (
    <div className="glass-card p-5 h-full flex flex-col">
      <div className="flex items-center gap-2 mb-4 flex-shrink-0">
        <Brain className="w-4 h-4 text-cyan-400" />
        <h2 className="text-[11px] font-semibold tracking-widest uppercase text-cyan-400">Decision Factors</h2>
        <div className="h-px flex-1 bg-gradient-to-r from-cyan-500/20 to-transparent" />
      </div>

      <div className="space-y-3 flex-1 overflow-y-auto">
        {factors.map((f, i) => {
          // Color by contribution rank roughly based on order
          const color = i === 0 ? '#EF4444' : i === 1 ? '#F97316' : i === 2 ? '#F59E0B' : '#00D4FF'

          return (
            <motion.div
              key={`${f}-${i}`}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.07, duration: 0.35 }}
            >
              <div className="flex items-center gap-3 py-1">
                <div className="w-2 h-2 rounded-full flex-shrink-0 mt-0.5" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
                <span className="text-sm font-medium text-text-primary">{f}</span>
              </div>
            </motion.div>
          )
        })}
      </div>
    </div>
  )
}
