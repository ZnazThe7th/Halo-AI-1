/** Each sign-in has its own look, and no choice of colour can make Halo hard to read. */
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ART_LIMITS, COLORS, contrast, DEFAULT_LOOK, DESIGNS, isLook, luminance, paletteFor } from '../shared/look';
import { account, startHalo, type Halo } from './support/halo';

describe('saving', () => {
  let halo: Halo;
  beforeAll(async () => { halo = await startHalo(); });
  afterAll(() => halo.close());
  const look = { color: '#0b1a33', design: 'dragon' };

  test('a look belongs to one sign-in and nobody else sees it', async () => {
    const [a, b] = [await halo.signup('a'), await halo.signup('b')];
    expect(await halo.call('GET', '/api/look', { cookie: a.cookie })).toMatchObject({ status: 200, body: { look: null } });
    expect((await halo.call('PUT', '/api/look', { cookie: a.cookie, body: look })).status).toBe(200);
    expect((await halo.call('GET', '/api/look', { cookie: a.cookie })).body).toEqual({ look });
    expect((await halo.call('GET', '/api/look', { cookie: b.cookie })).body).toEqual({ look: null });
  });

  test('it is kept apart from the business, so sharing or restoring business data never changes it', async () => {
    const { cookie } = await halo.signup();
    await halo.call('PUT', '/api/look', { cookie, body: look });
    const before = (await halo.call('GET', '/api/load', { cookie })).body;
    expect(JSON.stringify(before)).not.toContain('dragon');
    expect((await halo.call('POST', '/api/save', { cookie, body: { revision: before.revision, ...account() } })).status).toBe(200);
    expect((await halo.call('GET', '/api/look', { cookie })).body).toEqual({ look });
  });

  test('signed-out visitors and made-up values are refused', async () => {
    expect((await halo.call('GET', '/api/look')).status).toBe(401);
    expect((await halo.call('PUT', '/api/look', { body: look })).status).toBe(401);
    const { cookie } = await halo.signup();
    for (const body of [{}, { color: 'red', design: null }, { color: '#000000', design: 'https://example.com/x.png' }, { color: '#000000;}', design: null }, { color: '#000000', design: 'toString' }]) {
      expect((await halo.call('PUT', '/api/look', { cookie, body })).status).toBe(400);
    }
    expect((await halo.call('GET', '/api/look', { cookie })).body).toEqual({ look: null });
  });
});

describe('colours', () => {
  test('every offered colour and design is valid', () => {
    for (const { color } of COLORS) expect(isLook({ color, design: null })).toBe(true);
    for (const { id } of DESIGNS) expect(isLook({ color: '#000000', design: id })).toBe(true);
    expect(isLook(DEFAULT_LOOK)).toBe(true);
  });

  const some = Array.from({ length: 400 }, (_, i) => `#${((i * 2654435761) % 0x1000000).toString(16).padStart(6, '0')}`);
  const all = [...COLORS.map((c) => c.color), '#808080', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ea580c', ...some];

  test.each([null, 'dragon'] as const)('text stays readable on any background, with design %s', (design) => {
    const poor: string[] = [];
    for (const color of all) {
      const p = paletteFor({ color, design });
      const behind = [p.page, p.raise, p.quiet, p.field].map(luminance);
      if (design) behind.push(p.dark ? ART_LIMITS.darkest : ART_LIMITS.lightest);
      for (const text of ['ink', 'dim', 'accent', 'warn', 'danger', 'off'] as const) {
        for (const b of behind) if (contrast(luminance(p[text]), b) < 4.5) poor.push(`${color} ${text} ${contrast(luminance(p[text]), b).toFixed(2)}`);
      }
      if (contrast(luminance(p.ink), luminance(p.picked)) < 4.5) poor.push(`${color} picked`);
      for (const b of [p.page, p.field]) if (contrast(luminance(p.edge), luminance(b)) < 3) poor.push(`${color} edge`);
    }
    expect(poor.slice(0, 10)).toEqual([]);
  });

  test('a colour is used as chosen unless it has to change to stay readable', () => {
    for (const { color } of COLORS) expect(paletteFor({ color, design: null }).page).toBe(color);
    expect(paletteFor({ color: '#808080', design: null }).page).not.toBe('#808080');
    expect(paletteFor({ color: '#0b1a33', design: null }).dark).toBe(true);
    expect(paletteFor({ color: '#fdf6e3', design: null }).dark).toBe(false);
  });
});
