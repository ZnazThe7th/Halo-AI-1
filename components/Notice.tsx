import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

export interface NoticeContent { text: string; link?: string }

/** A short message about what just happened, with a link to copy when there is one. */
const Notice: React.FC<NoticeContent & { onClose: () => void }> = ({ text, link, onClose }) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
    if (link) return; // Stays until closed, so there is time to copy
    const timer = setTimeout(onClose, 8000);
    return () => clearTimeout(timer);
    // onClose changes on every render of the app and must not restart the timer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, link]);

  return (
    <div role="status" className="fixed top-4 inset-x-4 sm:left-auto sm:right-4 sm:w-96 z-[70] bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white border border-zinc-300 dark:border-zinc-700 border-l-4 border-l-orange-600 p-4 shadow-2xl flex items-start gap-3">
      <div className="flex-1 min-w-0">
        <p className="text-sm">{text}</p>
        {link && (
          <div className="mt-3 flex gap-2">
            <input readOnly value={link} aria-label="Link" onFocus={(e) => e.target.select()} className="flex-1 min-w-0 bg-zinc-50 dark:bg-black border border-zinc-300 dark:border-zinc-700 px-3 py-2 text-sm" />
            <button
              onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}
              className="px-4 bg-orange-600 text-black text-sm font-bold"
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}
      </div>
      <button onClick={onClose} aria-label="Close message" className="p-2 -m-2 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"><X className="w-4 h-4" /></button>
    </div>
  );
};

export default Notice;
