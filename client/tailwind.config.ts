import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#17221c',
        muted: '#718078',
        canvas: '#f6f7f3',
        brand: '#1e7652',
        'brand-dark': '#175c40',
        line: '#e5e9e3'
      },
      boxShadow: {
        card: '0 12px 40px rgba(30, 55, 39, 0.07)'
      }
    }
  },
  plugins: []
};

export default config;
