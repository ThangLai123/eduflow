/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#245BFF',
          dark: '#173B83',
          light: '#EAF1FF',
          hover: '#1b4ae0',
        },
        surface: '#FFFFFF',
        background: '#F7F9FD',
        border: '#D5E2FF',
        textPrimary: '#172B4D',
        textSecondary: '#64748B',
      },
      fontFamily: {
        sans: ['"Be Vietnam Pro"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      fontSize: {
        '2xs': ['11px', '14px'],
        'xs': ['12px', '16px'],
        'sm-compact': ['13px', '18px'],
        'sm': ['14px', '20px'],
        'base-compact': ['15px', '22px'],
        'base': ['16px', '24px'],
        'lg-compact': ['17px', '24px'],
        'lg': ['18px', '26px'],
        'xl-compact': ['20px', '28px'],
        'xl': ['22px', '30px'],
      },
      borderRadius: {
        'card': '10px',
      },
      boxShadow: {
        'subtle': '0 1px 3px rgba(23, 43, 77, 0.04), 0 1px 2px rgba(23, 43, 77, 0.02)',
      }
    },
  },
  plugins: [],
}
