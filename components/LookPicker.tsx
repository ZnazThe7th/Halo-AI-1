import React from 'react';
import { Ban, Check, Palette } from 'lucide-react';
import { COLORS, DEFAULT_LOOK, DESIGNS, luminance, paletteFor, type Look } from '../shared/look';
import Dialog from './Dialog';
import { artwork } from './Wallpaper';

interface LookPickerProps {
  look: Look;
  onChange: (look: Look) => void;
  /** The last change is only on this device so far. */
  saveFailed: boolean;
  onClose: () => void;
}

const ring = 'has-[:checked]:outline has-[:checked]:outline-[3px] has-[:checked]:outline-offset-2 has-[:checked]:outline-accent has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-ink';

/** Changes show straight away behind the sheet, and save themselves. */
const LookPicker: React.FC<LookPickerProps> = ({ look, onChange, saveFailed, onClose }) => {
  const preset = COLORS.find((c) => c.color === look.color);
  const adjusted = paletteFor(look).page !== look.color;
  const original = look.color === DEFAULT_LOOK.color && look.design === DEFAULT_LOOK.design;

  return (
    <Dialog title="Your look" onClose={onClose}>
      <p className="note -mt-2 mb-6">This belongs to your sign-in. Nobody else's Halo changes, even in the same business.</p>

      <fieldset className="mb-7">
        <legend className="label !mb-3">Background <span className="text-dim font-normal">{preset?.name ?? 'Your own'}</span></legend>
        <div className="grid grid-cols-5 min-[400px]:grid-cols-6 gap-3">
          {COLORS.map(({ name, color }) => (
            <label key={color} title={name} style={{ background: color, color: luminance(color) < 0.2 ? '#fff' : '#000' }} className={`relative flex items-center justify-center aspect-square min-h-[44px] rounded-full border border-edge cursor-pointer ${ring}`}>
              <input type="radio" name="look-color" aria-label={name} checked={look.color === color} onChange={() => onChange({ ...look, color })} className="sr-only" />
              {look.color === color && <Check className="w-5 h-5" />}
            </label>
          ))}
          <label title="Your own color" style={preset ? undefined : { background: look.color, color: luminance(look.color) < 0.2 ? '#fff' : '#000' }} className={`relative flex items-center justify-center aspect-square min-h-[44px] rounded-full border border-edge cursor-pointer ${preset ? 'bg-raise text-ink' : 'outline outline-[3px] outline-offset-2 outline-accent'} ${ring}`}>
            <input type="color" aria-label="Your own color" value={look.color} onChange={(e) => onChange({ ...look, color: e.target.value })} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
            <Palette className="w-5 h-5" />
          </label>
        </div>
        {adjusted && <p className="note mt-3">Adjusted slightly so words stay easy to read.</p>}
      </fieldset>

      <fieldset>
        <legend className="label !mb-3">3D wallpaper</legend>
        <div className="grid grid-cols-3 gap-3">
          {[{ id: null, name: 'None' }, ...DESIGNS].map(({ id, name }) => (
            <label key={name} className={`flex flex-col items-center gap-1 rounded-2xl bg-raise px-1 pt-2 pb-2.5 text-[0.8125rem] font-medium text-center cursor-pointer ${ring}`}>
              <input type="radio" name="look-design" checked={look.design === id} onChange={() => onChange({ ...look, design: id })} className="sr-only" />
              {id
                ? <img src={artwork(id, 'small')} alt="" width="84" height="84" decoding="async" className="w-[84px] h-[84px] object-contain" />
                : <span className="w-[84px] h-[84px] flex items-center justify-center text-dim"><Ban className="w-7 h-7" /></span>}
              {name}
            </label>
          ))}
        </div>
      </fieldset>

      {saveFailed && <p role="status" className="note mt-5">Kept on this device for now. Halo will save it to your account when it can be reached.</p>}
      <button type="button" disabled={original} onClick={() => onChange(DEFAULT_LOOK)} className="btn btn-quiet w-full mt-6">Use Halo's own look</button>
    </Dialog>
  );
};

export default LookPicker;
