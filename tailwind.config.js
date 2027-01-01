import colors from 'tailwindcss/colors';

// Colours for the journey screens change with the light and dark themes. Their values are in index.css.
const themed = ['page', 'ink', 'dim', 'accent', 'line', 'raise', 'quiet', 'field', 'edge', 'rail', 'picked', 'warn', 'off', 'danger', 'panel'];
// The older screens use Tailwind's greys. A person's own look tints them.
const grey = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const zinc = Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((n) => [n, grey(`z-${n}`)]));

// Colored words there keep Tailwind's color until a look needs them lighter or darker to stay readable.
const words = (hues, name) => Object.fromEntries(hues.map((hue) => [hue, Object.fromEntries([400, 500, 600, 700, 800].map((n) => {
  const rgb = colors[hue][n].match(/\w\w/g).map((h) => parseInt(h, 16)).join(' ');
  return [n, `rgb(var(--on-${name}, ${rgb}) / <alpha-value>)`];
}))]));

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  future: { hoverOnlyWhenSupported: true }, // Touch screens leave hover styles stuck after a tap
  content: ['./index.html', './index.tsx', './App.tsx', './components/**/*.tsx'],
  theme: {
    extend: {
      fontFamily: { sans: ['-apple-system', 'BlinkMacSystemFont', '"Inter Variable"', 'Inter', 'sans-serif'] },
      backgroundColor: { black: grey('black') },
      gradientColorStops: { black: grey('black') },
      textColor: { ...words(['orange'], 'accent'), ...words(['red'], 'danger'), ...words(['emerald', 'green'], 'good'), ...words(['yellow', 'amber'], 'warn') },
      colors: { brand: '#ea580c', zinc, ...Object.fromEntries(themed.map((name) => [name, `var(--${name})`])) },
    },
  },
};
