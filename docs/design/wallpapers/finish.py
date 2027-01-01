"""Turns a render into the three files Halo uses: one for dark looks, one for light looks and a small preview.

  python finish.py <render.png> <name> <folder>

Every pixel of the dark version is at most .09 bright and every pixel of the light version at least .5 (see
ART_LIMITS in shared/look.ts), which is what lets Halo promise readable words on top of any design.
"""
import sys
import numpy as np
from PIL import Image

src, name, out = sys.argv[1:4]
WEIGHTS = np.array([.2126, .7152, .0722])
to_linear = lambda s: np.where(s <= .04045, s / 12.92, ((s + .055) / 1.055) ** 2.4)
to_srgb = lambda l: np.where(l <= .0031308, l * 12.92, 1.055 * np.clip(l, 0, 1) ** (1 / 2.4) - .055)

a = np.asarray(Image.open(src).convert('RGBA'), float) / 255
rgb, alpha = to_linear(a[..., :3]), a[..., 3:]
lum = rgb @ WEIGHTS

def save(linear, kind, size, quality):
    im = Image.fromarray((np.dstack([to_srgb(linear), alpha]) * 255).round().astype('uint8'), 'RGBA').resize((size, size), Image.LANCZOS)
    im.save(f'{out}/{name}-{kind}.webp', quality=quality, alpha_quality=85, method=6)

top = .078  # A little inside the limit, as compression moves pixels slightly
squeezed = top * (1 - np.exp(-lum / top * .62)) / (1 - np.exp(-.62 / top))
dark = rgb * (squeezed / np.maximum(lum, 1e-6))[..., None]
over = np.maximum(dark.max(-1), 1)[..., None]; dark = np.minimum(dark / over, 1)
save(dark, 'dark', 1200, 80)
# The light version is the same picture seen through mist
k = .56; lifted = np.clip(rgb * 1.25, 0, 1) ** .8
save(k + (1 - k) * lifted, 'light', 1200, 80)
save(rgb, 'small', 252, 82)
