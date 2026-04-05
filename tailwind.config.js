/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        sage: {
          50:  '#F3F8F4',
          100: '#E8F0E9',
          200: '#C8DCC9',
          300: '#A8C8AA',
          400: '#8CB18F',
          500: '#7C9A82',
          600: '#6B8A72',
          700: '#5A7A62',
          800: '#4A6A52',
          900: '#3A5A42'
        }
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace']
      },
      boxShadow: {
        card: '0 1px 2px rgba(0,0,0,0.05)',
        'card-hover': '0 2px 8px rgba(0,0,0,0.08)'
      },
      borderRadius: {
        card: '8px',
        btn: '6px'
      }
    }
  },
  plugins: []
}
