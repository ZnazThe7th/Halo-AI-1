/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './index.tsx', './App.tsx', './components/**/*.tsx'],
  theme: { extend: { fontFamily: { sans: ['"Inter Variable"', 'Inter', 'sans-serif'] } } },
};
