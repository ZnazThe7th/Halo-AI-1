/** What a customer sees after opening the link in their rating email: /rate/:token */
import React, { useEffect, useState } from 'react';
import { formatTime, longDate } from '../constants';
import { getVisitToRate, submitRating, type VisitToRate } from '../services/apiService';

const IN_WORDS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

/** "Piano Lesson" becomes "piano lesson", and "PT Session" becomes "PT session". */
const inSentence = (name: string) => name.replace(/\b[A-Z][a-z]+\b/g, (word) => word.toLowerCase());

const Screen: React.FC<{ title: string; children?: React.ReactNode }> = ({ title, children }) => (
  <main className="dark min-h-dvh bg-page text-ink flex items-center justify-center p-6 text-center">
    <div role="status" className="max-w-md"><h1 className="title mb-3 text-balance">{title}</h1>{children}</div>
  </main>
);

const Stars: React.FC<{ name: string; value: number; onChange: (stars: number) => void; label: string; hideLabel?: boolean }> = ({ name, value, onChange, label, hideLabel }) => (
  <fieldset className="min-w-0">
    <legend className={hideLabel ? 'sr-only' : 'label'}>{label}</legend>
    <div className="flex justify-between -mx-1 max-w-sm">
      {[1, 2, 3, 4, 5].map((star) => (
        <label key={star} className="cursor-pointer rounded-xl p-1 transition-transform duration-100 active:scale-90 motion-reduce:active:scale-100 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
          <input type="radio" name={name} value={star} checked={value === star} onChange={() => onChange(star)} aria-label={star === 1 ? '1 star' : `${star} stars`} className="sr-only" />
          <svg viewBox="0 0 24 24" aria-hidden="true" strokeWidth="1.25" strokeLinejoin="round" className={`w-[58px] h-[58px] max-w-full transition-colors duration-150 ${star <= value ? 'fill-accent stroke-accent' : 'fill-transparent stroke-off'}`}>
            <path d="M12 2.5l2.95 5.98 6.6.96-4.78 4.65 1.13 6.57L12 17.56l-5.9 3.1 1.13-6.57L2.45 9.44l6.6-.96z" />
          </svg>
        </label>
      ))}
    </div>
    <p aria-live="polite" className="heading mt-2 min-h-[1.75rem]">{IN_WORDS[value]}</p>
  </fieldset>
);

const RatingPage: React.FC<{ token: string }> = ({ token }) => {
  const [visit, setVisit] = useState<VisitToRate | null>(null);
  const [loadError, setLoadError] = useState('');
  const [businessRating, setBusinessRating] = useState(0);
  const [staffRating, setStaffRating] = useState(0);
  const [staffId, setStaffId] = useState('');
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void getVisitToRate(token).then((r) => { if (r.data && !r.error) setVisit(r.data); else setLoadError(r.error!); });
  }, [token]);

  if (loadError) return <Screen title={loadError} />;
  if (!visit) return <Screen title="Loading..." />;
  if (submitted) return <Screen title="Thank you!"><p className="text-dim text-lg">Your rating was sent to {visit.business}.</p></Screen>;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessRating) return setError('Choose from 1 to 5 stars.');
    if (sending) return;
    setSending(true);
    setError('');
    const withStaff = staffId && staffRating ? { staffId, staffRating } : {};
    const r = await submitRating(token, { businessRating, ...withStaff, comment: comment.trim() || undefined });
    setSending(false);
    if (r.error) setError(r.error); else setSubmitted(true);
  };

  return (
    <form onSubmit={handleSubmit} className="dark min-h-dvh bg-page text-ink flex flex-col">
      <main className="w-full max-w-xl mx-auto flex-1 px-5 pt-16 pb-10 md:pt-24">
        <h1 className="title-xl break-words">How was your {inSentence(visit.service)}?</h1>
        <p className="text-dim text-[1.0625rem] mt-4 mb-10 tabular-nums break-words">{visit.business}<br />{longDate(visit.date)}, {formatTime(visit.time)}</p>

        <Stars name="business" value={businessRating} onChange={(n) => { setError(''); setBusinessRating(n); }} label="Your rating" hideLabel />

        {visit.staff.length > 0 && (
          <div className="mt-7">
            <label htmlFor="staff" className="label">Who looked after you?<span className="text-dim font-normal"> (optional)</span></label>
            <select id="staff" value={staffId} onChange={(e) => { setStaffId(e.target.value); setStaffRating(0); }} className="input">
              <option value="">Choose a person</option>
              {visit.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            {staffId && <div className="mt-7"><Stars name="staff" value={staffRating} onChange={setStaffRating} label="How did they do?" /></div>}
          </div>
        )}

        <label htmlFor="comment" className="label mt-7">Anything to add?<span className="text-dim font-normal"> (optional)</span></label>
        <textarea id="comment" maxLength={1000} rows={4} value={comment} onChange={(e) => setComment(e.target.value)} className="input resize-none" />
      </main>
      <div className="glass sticky bottom-0 md:static md:bg-transparent md:backdrop-blur-none pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-xl mx-auto px-5 pt-3.5 pb-5 md:pb-16">
          {error && <p role="alert" className="text-danger mb-3">{error}</p>}
          <button type="submit" disabled={sending} className="btn w-full">{sending ? 'Sending...' : 'Send rating'}</button>
        </div>
      </div>
    </form>
  );
};

export default RatingPage;
