# Personal looks

Settings > Change your look: a background color (14 offered, or any other) and an optional 3D wallpaper.

- **Whose look it is.** It is saved on the sign-in (`user_data.look`), through `GET`/`PUT /api/look`. It is not part of the
  business data, so save points, syncing and anyone else in the business never touch it. Team members are only names in a
  list today. If they get their own sign-ins, each will have their own look without more work.
- **Readable on any color.** `shared/look.ts` works out every color from the background. Words are at least 4.5:1 wherever
  they can sit. A mid-tone background is moved slightly lighter or darker, because nothing is readable on it.
- **Readable on any wallpaper.** Each design has a darker version for dark backgrounds and a lighter one for light
  backgrounds, both kept within `ART_LIMITS`.
- **It reacts.** The wallpaper turns towards the mouse or finger and drifts as the page scrolls (`services/useTilt.ts`). It
  never takes a tap from what is on it, stops working when nothing moves, and keeps still when the device asks for less motion.
- **Customers** never see it: booking and rating pages keep Halo's own look.
- **Before someone chooses**, their earlier day or night setting still applies.

## The artwork

All ten designs are original, made from code in `wallpapers/wallpapers.py`, so there is nothing to license.
To add or change one (about two to four minutes each on four cores):

```
pip install bpy pillow numpy
python docs/design/wallpapers/wallpapers.py dragon dragon.png 1280 56
python docs/design/wallpapers/finish.py dragon.png dragon assets/looks
```

Then list it in `DESIGNS` in `shared/look.ts`. Tests check the color limits of every file.
