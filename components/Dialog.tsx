import React, { useId, useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface DialogProps {
  title: string;
  onClose: () => void;
  /** Forms stay open on a stray click outside, so nothing typed is lost. */
  keepOpen?: boolean;
  /** Fills the height, for a conversation. */
  tall?: boolean;
  children: React.ReactNode;
}

/** The browser's own dialog: it keeps focus inside, closes on Escape and returns focus afterwards. */
const Dialog: React.FC<DialogProps> = ({ title, onClose, keepOpen, tall, children }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => { dialog.close(); document.body.style.overflow = ''; };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={`sheet ${tall ? 'sheet-tall' : ''}`}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (!keepOpen && e.target === ref.current) onClose(); }}
    >
      <div className="flex items-start justify-between gap-3 mb-5">
        <h2 id={id} tabIndex={-1} autoFocus className="title !text-[1.625rem] break-words min-w-0 outline-none pt-1">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="btn-icon bg-raise -mr-1"><X className="w-5 h-5" /></button>
      </div>
      {children}
    </dialog>
  );
};

export default Dialog;
