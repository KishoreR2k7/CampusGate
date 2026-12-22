/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        accent: '#E8650A',
        accentSolid: '#E8650A',
        accentHover: '#CF5606',
        accentText: '#B84B00',
        ink: '#1F2328',
        dark: '#20262C',
        muted: '#5B636B',
        line: '#D9DDE1',
        cardLine: '#E5E6E7',
        canvas: '#F2F4F6',
        hero: '#FFF1E4',
        success: '#1E7F4F',
        successSoft: '#E8F6ED',
        warning: '#B7791F',
        warningText: '#98600D',
        waitSoft: '#FFF5D8',
        danger: '#BF3030',
        dangerSoft: '#FFEDED',
        tint: '#FFF3EA',
      },
      fontFamily: {
        sans: ['Inter', '"Noto Sans Tamil"', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 2px 5px rgba(23, 35, 32, 0.03)',
        phone: '0 0 50px rgba(25, 38, 51, 0.08)',
        lift: '0 6px 16px rgba(23, 35, 32, 0.08)',
      },
    },
  },
  plugins: [],
};
