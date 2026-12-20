/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        accent: '#E8650A',
        accentSolid: '#C45000',
        accentText: '#B84B00',
        ink: '#1F2328',
        muted: '#5B636B',
        line: '#D9DDE1',
        success: '#1E7F4F',
        warning: '#B7791F',
        warningText: '#8A5A10',
        tint: '#FFF3EA',
      },
      fontFamily: {
        sans: ['Inter', '"Noto Sans Tamil"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
