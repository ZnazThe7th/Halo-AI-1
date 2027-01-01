// Colours for the journey screens change with the light and dark themes. Their values are in index.css.
const themed = ['page', 'ink', 'dim', 'accent', 'line', 'raise', 'quiet', 'field', 'edge', 'rail', 'picked', 'warn', 'off', 'danger'];

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  future: { hoverOnlyWhenSupported: true }, // Touch screens leave hover styles stuck after a tap
  content: ['./index.html', './index.tsx', './App.tsx', './components/**/*.tsx'],
  theme: {
    extend: {
      fontFamily: { sans: ['-apple-system', 'BlinkMacSystemFont', '"Inter Variable"', 'Inter', 'sans-serif'] },
      colors: { brand: '#ea580c', ...Object.fromEntries(themed.map((name) => [name, `var(--${name})`])) },
    },
  },
};
