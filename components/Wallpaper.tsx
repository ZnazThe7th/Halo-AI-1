import React, { useState } from 'react';
import type { DesignId } from '../shared/look';
import { useTilt } from '../services/useTilt';

const files = import.meta.glob<string>('../assets/looks/*.webp', { eager: true, query: '?url', import: 'default' });
export const artwork = (id: DesignId, kind: 'dark' | 'light' | 'small') => files[`../assets/looks/${id}-${kind}.webp`];

/** The 3D design behind the page. Each has a darker and a lighter version, so words on top stay readable. It turns towards
 * the pointer but never takes a click or a tap from what is on it. */
const Wallpaper: React.FC<{ design: DesignId; dark: boolean }> = ({ design, dark }) => {
  const [shown, setShown] = useState(false);
  const tilt = useTilt<HTMLDivElement>();
  return (
    <div data-testid="wallpaper" aria-hidden="true" className="fixed top-0 inset-x-0 h-[100lvh] lg:left-60 -z-10 overflow-hidden pointer-events-none">
      <div ref={tilt} className="absolute inset-0 will-change-transform">
        <img
          src={artwork(design, dark ? 'dark' : 'light')}
          alt=""
          decoding="async"
          onLoad={() => setShown(true)}
          className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 max-w-none transition-opacity duration-300 ${shown ? '' : 'opacity-0'} ${design === 'waves' ? 'w-[130%] h-[130%] object-cover' : 'aspect-square w-[min(135vw,88lvh)] lg:w-[min(78vw,96lvh)]'}`}
        />
      </div>
    </div>
  );
};

export default Wallpaper;
