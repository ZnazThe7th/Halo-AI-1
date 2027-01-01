import React from 'react';

/** A choice between two views of the same thing. */
function Segments<T extends string>({ label, options, value, onChange }: { label: string; options: [T, T]; value: T; onChange: (value: NoInfer<T>) => void }) {
  return (
    <div role="group" aria-label={label} className="segments" data-second={value === options[1]}>
      {options.map((o) => <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)}>{o}</button>)}
    </div>
  );
}

export default Segments;
