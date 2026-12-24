/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#eef3fb',
          100: '#d7e3f5',
          200: '#b0c7eb',
          300: '#7ea2dc',
          400: '#4a78c7',
          500: '#2756a8',
          600: '#1c448a',
          700: '#15346d',
          800: '#0f2752',
          900: '#0a1c3d',
        },
      },
      fontFamily: {
        tamil: ['"Noto Sans Tamil"', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['Inter', '"Noto Sans Tamil"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
