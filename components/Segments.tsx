import React from 'react';

interface SegmentsProps<T extends string> { label: string; options: readonly T[]; value: T; onChange: (value: NoInfer<T>) => void; wide?: boolean }

/** A choice between a few views or values, with a thumb that slides to the chosen one. */
function Segments<T extends string>({ label, options, value, onChange, wide }: SegmentsProps<T>) {
  const place = { '--count': options.length, '--at': options.indexOf(value) } as React.CSSProperties;
  return (
    <div role="group" aria-label={label} className={`segments ${wide ? 'w-full' : ''}`} style={place}>
      {options.map((o) => <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)}>{o}</button>)}
    </div>
  );
}

export default Segments;
