import React, { useEffect, useRef, useState } from 'react';
import { MoreVertical, type LucideIcon } from 'lucide-react';

export interface MenuItem { text: string; icon: LucideIcon; danger?: boolean; run: () => void }

/** The "more options" button and its list. Arrow keys move through it and Escape closes it. */
const Menu: React.FC<{ label: string; items: MenuItem[] }> = ({ label, items }) => {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    list.current!.scrollIntoView({ block: 'nearest' });
    list.current!.querySelector('button')!.focus({ preventScroll: true });
  }, [open]);

  const close = () => { setOpen(false); button.current?.focus({ preventScroll: true }); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); return close(); }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...list.current!.querySelectorAll('button')];
    all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length].focus();
  };

  return (
    <div className="relative">
      <button ref={button} type="button" className="btn-icon" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <MoreVertical className="w-5 h-5" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={close} />
          <div ref={list} role="menu" aria-label={label} className="menu" onKeyDown={onKeyDown}>
            {items.map(({ text, icon: Icon, danger, run }) => (
              <button key={text} type="button" role="menuitem" className={danger ? 'text-danger' : ''} onClick={() => { close(); run(); }}>
                <Icon className="w-5 h-5 shrink-0" />{text}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default Menu;
