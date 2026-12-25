/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        beige: '#F0EADA',
        cream: '#FCF4EE',
        ivory: '#FFFAF5',
        espresso: {
          DEFAULT: '#302424',
          hover: '#433333',
          secondary: '#756A60',
        },
        taupe: '#AC9F92',
        champagne: {
          DEFAULT: '#B79E7E',
          hover: '#A48B6B',
          soft: '#E7DCCB',
        },
        sand: {
          border: '#E3D8CA',
          hover: '#EEE5D8',
          selected: '#E7DCCB',
        },
      },
      fontFamily: {
        display: ['"DM Sans"', '"Noto Sans Tamil"', 'Inter', 'system-ui', 'sans-serif'],
        tamil: ['"Noto Sans Tamil"', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['Inter', '"Noto Sans Tamil"', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        editorial: '0 2px 10px -2px rgba(48, 36, 36, 0.05), 0 1px 3px rgba(48, 36, 36, 0.04)',
        'editorial-lg': '0 12px 30px -8px rgba(48, 36, 36, 0.12), 0 4px 12px -4px rgba(48, 36, 36, 0.06)',
      },
    },
  },
  plugins: [],
};
