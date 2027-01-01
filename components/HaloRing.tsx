import React, { useRef } from 'react';

/** The mark from Halo's logo, showing where a visit stands: open = to come, orbiting = now or next, closed = done. */
const HaloRing: React.FC<{ state: 'todo' | 'next' | 'done' }> = ({ state }) => {
  const before = useRef(state).current; // Only a visit completed just now moves, not every one on the page
  return (
  <svg width="21" height="21" viewBox="0 0 21 21" fill="none" aria-hidden="true" className={state === 'done' && before !== 'done' ? 'settle' : ''}>
    {state === 'todo' && <circle cx="10.5" cy="10.5" r="6" className="stroke-dim" strokeWidth="1.75" />}
    {state === 'next' && <><circle cx="10.5" cy="10.5" r="7" className="stroke-accent" strokeWidth="2.25" /><circle cx="10.5" cy="3.5" r="3" className="fill-ink" /></>}
    {state === 'done' && <><circle cx="10.5" cy="10.5" r="8.5" className="fill-brand" /><path d="M6.7 10.8l2.6 2.6 5-5.4" stroke="#000" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></>}
  </svg>
  );
};

export default HaloRing;
