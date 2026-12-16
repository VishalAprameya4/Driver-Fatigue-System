/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
        display: ['Orbitron', 'sans-serif'],
      },
      colors: {
        // Base surfaces
        void:    '#040710',
        surface: '#080E1E',
        glass:   'rgba(8,14,30,0.7)',
        panel:   'rgba(12,20,40,0.85)',
        border:  'rgba(0,212,255,0.15)',

        // Brand / accent
        cyan:    { DEFAULT: '#00D4FF', dim: '#0099BB', glow: 'rgba(0,212,255,0.25)' },
        blue:    { DEFAULT: '#0066FF', dim: '#0044BB', glow: 'rgba(0,102,255,0.2)' },

        // State colors
        safe:       { DEFAULT: '#00FF87', dim: '#00CC6A', glow: 'rgba(0,255,135,0.25)' },
        suspicious: { DEFAULT: '#F59E0B', dim: '#D97706', glow: 'rgba(245,158,11,0.25)' },
        warning:    { DEFAULT: '#F97316', dim: '#EA580C', glow: 'rgba(249,115,22,0.25)' },
        critical:   { DEFAULT: '#EF4444', dim: '#DC2626', glow: 'rgba(239,68,68,0.25)' },

        // Text
        'text-primary':   '#E8F4FF',
        'text-secondary': '#8BAABF',
        'text-muted':     '#4A6070',
      },
      boxShadow: {
        'glow-cyan':    '0 0 20px rgba(0,212,255,0.3), 0 0 60px rgba(0,212,255,0.1)',
        'glow-safe':    '0 0 20px rgba(0,255,135,0.3)',
        'glow-warning': '0 0 20px rgba(249,115,22,0.4)',
        'glow-critical':'0 0 30px rgba(239,68,68,0.5), 0 0 80px rgba(239,68,68,0.2)',
        'glass':        '0 8px 32px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.05)',
        'card':         '0 4px 24px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.04)',
      },
      backgroundImage: {
        'grid-pattern': `
          linear-gradient(rgba(0,212,255,0.04) 1px, transparent 1px),
          linear-gradient(90deg, rgba(0,212,255,0.04) 1px, transparent 1px)
        `,
        'radial-glow': 'radial-gradient(ellipse at center, rgba(0,102,255,0.08) 0%, transparent 70%)',
        'hud-lines': `
          linear-gradient(180deg, rgba(0,212,255,0.06) 0%, transparent 100%)
        `,
      },
      backgroundSize: {
        'grid': '40px 40px',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4,0,0.6,1) infinite',
        'pulse-fast': 'pulse 0.8s cubic-bezier(0.4,0,0.6,1) infinite',
        'spin-slow':  'spin 8s linear infinite',
        'shimmer':    'shimmer 2s linear infinite',
        'glow-pulse': 'glowPulse 2s ease-in-out infinite',
        'scan-line':  'scanLine 4s linear infinite',
        'float':      'float 6s ease-in-out infinite',
      },
      keyframes: {
        shimmer: {
          '0%':   { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        glowPulse: {
          '0%,100%': { opacity: '0.8', boxShadow: '0 0 20px rgba(239,68,68,0.4)' },
          '50%':     { opacity: '1',   boxShadow: '0 0 40px rgba(239,68,68,0.8)' },
        },
        scanLine: {
          '0%':   { transform: 'translateY(-100%)' },
          '100%': { transform: 'translateY(100vh)' },
        },
        float: {
          '0%,100%': { transform: 'translateY(0px)' },
          '50%':     { transform: 'translateY(-6px)' },
        },
      },
    },
  },
  plugins: [],
}
