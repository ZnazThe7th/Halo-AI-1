/** Turns an element in 3D towards the mouse or finger, and moves it a little as the page scrolls. */
import { useEffect, useRef } from 'react';

const TURN = 16; // Degrees at the edge of the screen
const DRIFT = 26; // Pixels, towards the pointer
const SCROLL = 60; // Pixels at most
const SETTLE_MS = 160; // By time, not by frame, so it feels the same on every screen

export function useTilt<E extends HTMLElement>() {
  const ref = useRef<E>(null);
  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const pointer = { x: 0, y: 0 };
    const now = { x: 0, y: 0, scroll: 0 };
    let frame = 0;
    let last = 0;

    // Runs only while something is moving, so a wallpaper at rest uses no battery.
    const step = (time: number) => {
      const ease = 1 - Math.exp(-Math.min(time - last, 64) / SETTLE_MS);
      last = time;
      const goal = { ...pointer, scroll: 1 - Math.exp(-Math.max(0, window.scrollY) / 500) };
      let moving = false;
      for (const k of ['x', 'y', 'scroll'] as const) {
        const left = goal[k] - now[k];
        if (Math.abs(left) < 0.002) now[k] = goal[k];
        else { now[k] += left * ease; moving = true; }
      }
      const { x, y, scroll } = now;
      if (ref.current) {
        ref.current.style.transform = `perspective(1100px) translate3d(${(x * DRIFT).toFixed(2)}px, ${(y * DRIFT - scroll * SCROLL).toFixed(2)}px, 0) rotateX(${(-y * TURN * 0.7 + scroll * 8).toFixed(2)}deg) rotateY(${(x * TURN).toFixed(2)}deg)`;
      }
      frame = moving ? requestAnimationFrame(step) : 0;
    };
    const go = () => { if (!calm.matches && !frame) { last = performance.now(); frame = requestAnimationFrame(step); } };
    const point = (e: PointerEvent) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      go();
    };
    const release = (e: PointerEvent) => { if (e.pointerType !== 'mouse') { pointer.x = pointer.y = 0; go(); } };
    const calmed = () => {
      cancelAnimationFrame(frame); frame = 0;
      if (calm.matches && ref.current) ref.current.style.transform = ''; else go();
    };

    const quiet = { passive: true };
    window.addEventListener('pointerdown', point, quiet);
    window.addEventListener('pointermove', point, quiet);
    window.addEventListener('pointerup', release, quiet);
    window.addEventListener('pointercancel', release, quiet);
    window.addEventListener('scroll', go, quiet);
    calm.addEventListener('change', calmed);
    go();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', point);
      window.removeEventListener('pointermove', point);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('scroll', go);
      calm.removeEventListener('change', calmed);
    };
  }, []);
  return ref;
}
