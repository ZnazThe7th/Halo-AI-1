/** How Halo looks for one person: a background color and, if they like, a 3D design on it. */

export const DESIGNS = [
  { id: 'dragon', name: 'Dragon' }, { id: 'rose', name: 'Rose' }, { id: 'lotus', name: 'Lotus' }, { id: 'blossom', name: 'Cherry blossom' },
  { id: 'fox', name: 'Fox' }, { id: 'whale', name: 'Whale' }, { id: 'butterfly', name: 'Butterfly' },
  { id: 'cross', name: 'Golden cross' }, { id: 'celtic', name: 'Celtic cross' }, { id: 'waves', name: 'Waves' },
] as const;
export type DesignId = (typeof DESIGNS)[number]['id'];

export const COLORS = [
  { name: 'Black', color: '#000000' }, { name: 'Graphite', color: '#1c1c20' }, { name: 'Midnight', color: '#0b1a33' }, { name: 'Ocean', color: '#062c36' },
  { name: 'Forest', color: '#0c2a1d' }, { name: 'Plum', color: '#25113a' }, { name: 'Wine', color: '#340d18' },
  { name: 'White', color: '#ffffff' }, { name: 'Cream', color: '#fbf3e0' }, { name: 'Sand', color: '#f3e9dc' }, { name: 'Mint', color: '#e0f5ea' },
  { name: 'Sky', color: '#e2f0fb' }, { name: 'Lavender', color: '#eee8fb' }, { name: 'Blush', color: '#fde6ea' },
];

export interface Look { color: string; design: DesignId | null }
export const DEFAULT_LOOK: Look = { color: '#000000', design: null };

export function isLook(value: unknown): value is Look {
  const { color, design } = (value ?? {}) as Partial<Look>;
  return typeof color === 'string' && /^#[0-9a-f]{6}$/.test(color) && (design === null || DESIGNS.some((d) => d.id === design));
}

// ---- Color maths (WCAG 2) ----

/** The artwork is toned so that no part is brighter (dark looks) or darker (light looks) than this. */
export const ART_LIMITS = { darkest: 0.09, lightest: 0.5 };
/** The same, for the background color itself. */
const PAGE_LIMITS = { darkest: 0.07, lightest: 0.55 };

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, amount: number) => {
  const [x, y] = [channels(a), channels(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * amount).toString(16).padStart(2, '0')).join('')}`;
};
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const contrast = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** The first step from `color` towards `end` that passes. */
function until(color: string, end: string, passes: (c: string) => boolean): string {
  for (let amount = 0; amount < 1; amount += 0.02) { const c = mix(color, end, amount); if (passes(c)) return c; }
  return end;
}

export interface Palette extends Record<'page' | 'ink' | 'dim' | 'accent' | 'line' | 'raise' | 'quiet' | 'field' | 'edge' | 'rail' | 'picked' | 'warn' | 'off' | 'danger' | 'onAccent' | 'onWarn' | 'onDanger' | 'onGood', string> { dark: boolean }

/** Works out every color from the background, so text is at least 4.5:1 wherever it sits. */
export function paletteFor({ color, design }: Look): Palette {
  const dark = luminance(color) < 0.2;
  const ink = dark ? '#ffffff' : '#000000';
  const page = dark ? until(color, '#000000', (c) => luminance(c) <= PAGE_LIMITS.darkest) : until(color, '#ffffff', (c) => luminance(c) >= PAGE_LIMITS.lightest);
  const shade = (amount: number) => mix(page, ink, amount);
  const raise = shade(dark ? 0.1 : 0.05);
  const quiet = shade(dark ? 0.165 : 0.1);
  const field = dark ? shade(0.06) : mix(page, '#ffffff', 0.6);
  const behind = [page, raise, quiet, field].map(luminance);
  if (design) behind.push(dark ? ART_LIMITS.darkest : ART_LIMITS.lightest);
  const text = (start: string, least = 4.5) => until(start, ink, (c) => behind.every((b) => contrast(luminance(c), b) >= least));
  return {
    dark, page, ink: dark ? '#ffffff' : '#0c0c0e', raise, quiet, field,
    line: shade(dark ? 0.17 : 0.12), rail: shade(dark ? 0.27 : 0.22),
    picked: dark ? until(shade(0.29), page, (c) => contrast(luminance(c), 1) >= 4.5) : mix(page, '#ffffff', 0.8),
    edge: until(shade(0.42), ink, (c) => [page, field].every((b) => contrast(luminance(c), luminance(b)) >= 3)),
    dim: text(shade(dark ? 0.66 : 0.64)), off: text(shade(0.52)),
    accent: text(dark ? '#fb8332' : '#c2410c'), warn: text(dark ? '#fbbf24' : '#92580a'), danger: text(dark ? '#ff7b72' : '#c01b1b'),
    // Words on a label tinted with their own color need a little more
    onAccent: text(dark ? '#fb8332' : '#c2410c', 5.4), onWarn: text(dark ? '#fbbf24' : '#92580a', 5.4), onDanger: text(dark ? '#ff7b72' : '#c01b1b', 5.4), onGood: text(dark ? '#34d399' : '#065f46', 5.4),
  };
}

const rgb = (hex: string) => channels(hex).join(' ');

/** The CSS variables for a look. Black or white with no design is Halo's own look, which index.css already holds. */
export function cssVariables(look: Look): Record<string, string> {
  if (!look.design && (look.color === '#000000' || look.color === '#ffffff')) return {};
  const { dark, onAccent, onWarn, onDanger, onGood, ...p } = paletteFor(look);
  const shade = (amount: number) => rgb(mix(p.page, dark ? '#ffffff' : '#000000', amount));
  return {
    ...Object.fromEntries(Object.entries(p).map(([name, hex]) => [`--${name}`, hex])),
    '--panel': `rgb(${rgb(p.raise)} / ${look.design ? 0.84 : 1})`, // Lets a little of the artwork through
    '--glass': `rgb(${rgb(dark ? p.field : p.page)} / .8)`,
    // The colored words and greys the older screens use
    '--on-accent': rgb(onAccent), '--on-warn': rgb(onWarn), '--on-danger': rgb(onDanger), '--on-good': rgb(onGood),
    '--z-400': rgb(p.dim), '--z-500': rgb(p.off),
    ...(dark
      ? { '--black': rgb(p.page), '--z-950': shade(0.05), '--z-900': shade(0.1), '--z-800': shade(0.165), '--z-700': shade(0.25), '--z-600': rgb(p.off) }
      : { '--z-50': rgb(p.page), '--z-100': shade(0.05), '--z-200': shade(0.1), '--z-300': shade(0.2) }),
  };
}
