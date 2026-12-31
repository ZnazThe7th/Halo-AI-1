/** What a customer sees after opening the link in their rating email: /rate/:token */
import React, { useEffect, useState } from 'react';
import { formatTime } from '../constants';
import { getVisitToRate, submitRating, type VisitToRate } from '../services/apiService';

const Screen: React.FC<{ title: string; children?: React.ReactNode }> = ({ title, children }) => (
  <main className="min-h-screen bg-black text-white flex items-center justify-center p-6 text-center">
    <div role="status" className="max-w-md"><h1 className="text-2xl font-bold mb-4">{title}</h1>{children}</div>
  </main>
);

const Stars: React.FC<{ name: string; value: number; onChange: (stars: number) => void; label: string }> = ({ name, value, onChange, label }) => (
  <fieldset className="mb-6">
    <legend className="block text-sm font-medium mb-2">{label}</legend>
    <div className="flex">
      {[1, 2, 3, 4, 5].map((star) => (
        <label key={star} className="cursor-pointer">
          <input type="radio" name={name} value={star} checked={value === star} onChange={() => onChange(star)} aria-label={star === 1 ? '1 star' : `${star} stars`} className="peer sr-only" />
          <span aria-hidden="true" className={`flex w-12 h-12 items-center justify-center text-4xl peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-white ${star <= value ? 'text-orange-500' : 'text-zinc-500'}`}>★</span>
        </label>
      ))}
    </div>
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
  if (submitted) return <Screen title="Thank you!"><p className="text-zinc-300">Your rating was sent to {visit.business}.</p></Screen>;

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
    <main className="min-h-screen bg-black text-white p-4">
      <div className="max-w-2xl mx-auto py-8">
        <div className="bg-zinc-900 rounded-lg p-6 md:p-8 border border-zinc-800">
          <h1 className="text-3xl font-bold mb-2 text-orange-500">Rate Your Experience</h1>
          <p className="text-zinc-400 mb-6">
            Thank you for visiting <strong>{visit.business}</strong>!
          </p>

          <div className="mb-6 p-4 bg-zinc-800 rounded border border-zinc-700">
            <p className="font-medium">{visit.service}</p>
            <p className="text-zinc-300">{new Date(`${visit.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}, {formatTime(visit.time)}</p>
          </div>

          <form onSubmit={handleSubmit}>
            <Stars name="business" value={businessRating} onChange={setBusinessRating} label="Overall experience" />

            {visit.staff.length > 0 && (
              <>
                <div className="mb-4">
                  <label htmlFor="staff" className="block text-sm font-medium mb-2">Who looked after you? (optional)</label>
                  <select
                    id="staff"
                    value={staffId}
                    onChange={(e) => { setStaffId(e.target.value); setStaffRating(0); }}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded px-4 py-2 text-white"
                  >
                    <option value="">Select a staff member</option>
                    {visit.staff.map((staff) => (
                      <option key={staff.id} value={staff.id}>
                        {staff.name}
                      </option>
                    ))}
                  </select>
                </div>

                {staffId && <Stars name="staff" value={staffRating} onChange={setStaffRating} label="How did they do?" />}
              </>
            )}

            <div className="mb-6">
              <label htmlFor="comment" className="block text-sm font-medium mb-2">Comments (optional)</label>
              <textarea
                id="comment"
                maxLength={1000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={4}
                className="w-full bg-zinc-800 border border-zinc-700 rounded px-4 py-2 text-white resize-none"
                placeholder="Tell us about your experience..."
              />
            </div>

            {error && (
              <div role="alert" className="mb-4 p-3 bg-red-950 border border-red-800 rounded text-red-200 text-sm">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={sending}
              className="w-full bg-orange-500 text-black font-bold py-3 px-6 rounded hover:bg-orange-600 transition-colors"
            >
              {sending ? 'Sending...' : 'Submit Rating'}
            </button>
          </form>
        </div>
      </div>
    </main>
  );
};

export default RatingPage;
