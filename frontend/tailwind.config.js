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
        display: ['Barlow Semi Condensed', 'Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        void: '#040710',
        surface: '#080E1E',
        panel: 'rgba(12,20,40,0.85)',
        border: 'rgba(0,212,255,0.16)',
        cyan: { DEFAULT: '#00D4FF', dim: '#0099BB' },
        safe: { DEFAULT: '#00FF87' },
        caution: { DEFAULT: '#F59E0B' },
        warning: { DEFAULT: '#F97316' },
        critical: { DEFAULT: '#EF4444' },
        degraded: { DEFAULT: '#A855F7' },
        'text-primary': '#E8F4FF',
        'text-secondary': '#94B3C8',
        'text-muted': '#587085',
      },
    },
  },
  plugins: [],
}
