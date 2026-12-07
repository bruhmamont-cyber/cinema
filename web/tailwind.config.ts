import type { Config } from 'tailwindcss';

export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        graphite: '#0E1116',
        navy: '#121A2B',
        accent: '#7C5CFF',
        neon: '#22D3EE',
        seat: { free: '#34D399', held: '#FBBF24', sold: '#4B5563', mine: '#7C5CFF' },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
        display: ['Manrope', 'Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'sans-serif'],
      },
      boxShadow: { glow: '0 0 40px -8px rgba(124,92,255,.55)' },
      keyframes: {
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        aurora: { '0%,100%': { transform: 'translate3d(-6%,-4%,0) scale(1)' }, '50%': { transform: 'translate3d(6%,4%,0) scale(1.15)' } },
      },
      animation: { aurora: 'aurora 14s ease-in-out infinite' },
    },
  },
  plugins: [],
} satisfies Config;
