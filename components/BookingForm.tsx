import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { formatMoney, formatTime, longDate, shortDate } from '../constants';
import type { BookingRequest, Person, PublicBusiness, PublicService } from '../shared/booking';
import { customerEvent } from '../shared/calendar';
import { addDays, DAYS_SHOWN, MAX_DAYS_AHEAD, toMinutes, toTime } from '../shared/scheduling';
import AddToCalendar from './AddToCalendar';

type Result<T> = Promise<{ data?: T; error?: string }>;

/** Where bookings go: Halo's server for customers, or the example data in the demo. */
export interface BookingSource {
  getBusiness(): Result<PublicBusiness>;
  /** The days with times left, in the two weeks starting at `from`. */
  getOpenDays(serviceId: string, from: string): Result<string[]>;
  getSlots(serviceId: string, date: string): Result<string[]>;
  book(request: BookingRequest): Result<{ id: string }>;
  /** Where the booked visit can be opened as a calendar file. */
  file?(id: string): string;
}

interface BookingFormProps {
  source: BookingSource;
  /** Only for the owner's own preview. */
  onExit?: () => void;
}

type Step = 'service' | 'time' | 'details' | 'booked';
const NOBODY: Person = { name: '', email: '', phone: '' };
const PARTS_OF_DAY = [
  { name: 'Morning', from: '00:00', to: '12:00' },
  { name: 'Afternoon', from: '12:00', to: '18:00' },
  { name: 'Evening', from: '18:00', to: '24:00' },
];

const startOfWeek = (date: string) => addDays(date, -new Date(`${date}T12:00:00`).getDay());
const format = (date: string, options: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', options);
const zoneName = (zone: string) => (zone === 'UTC' ? 'UTC' : `${zone.split('/').pop()!.replace(/_/g, ' ')} time`);

/** "January 2027", or "January to February 2027" when the two weeks cross into a new month. */
function monthsShown(from: string, to: string): string {
  const [a, b] = [from, to].map((d) => format(d, { month: 'long' }));
  const year = (d: string) => d.slice(0, 4);
  if (a === b) return `${a} ${year(to)}`;
  return `${a}${year(from) === year(to) ? '' : ` ${year(from)}`} to ${b} ${year(to)}`;
}

const Message: React.FC<{ title: string; children?: React.ReactNode }> = ({ title, children }) => (
  <main className="dark min-h-dvh bg-page text-ink flex items-center justify-center p-6 text-center">
    <div role="status"><h1 className="heading mb-4">{title}</h1>{children}</div>
  </main>
);

const BookingForm: React.FC<BookingFormProps> = ({ source, onExit }) => {
  const [business, setBusiness] = useState<PublicBusiness | null>(null);
  const [loadError, setLoadError] = useState('');
  const [step, setStep] = useState<Step>('service');
  const [service, setService] = useState<PublicService | null>(null);
  const [from, setFrom] = useState(''); // The Sunday the two weeks start on
  const [openDays, setOpenDays] = useState<string[] | null>(null);
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState<string[] | null>(null);
  const [time, setTime] = useState('');
  const [attempt, setAttempt] = useState(0); // Counts up to check availability again
  const [people, setPeople] = useState<Person[]>([NOBODY]);
  const [error, setError] = useState('');
  const [isBooking, setIsBooking] = useState(false);
  const [bookedId, setBookedId] = useState('');
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    void source.getBusiness().then((r) => { if (current) { if (r.data) setBusiness(r.data); else setLoadError(r.error!); } });
    return () => { current = false; };
  }, [source]);

  useEffect(() => {
    if (!service || !from) return;
    let current = true;
    setOpenDays(null);
    void source.getOpenDays(service.id, from).then((r) => {
      if (!current) return;
      const days = r.data ?? [];
      setOpenDays(days);
      if (r.error) setError(r.error);
      // Start on the first day with times, unless the customer already chose one that still works.
      setDate((chosen) => (days.includes(chosen) ? chosen : days[0] ?? ''));
    });
    return () => { current = false; };
  }, [source, service, from, attempt]);

  useEffect(() => {
    setSlots(null);
    if (!service || !date) return;
    let current = true;
    void source.getSlots(service.id, date).then((r) => {
      if (!current) return;
      setSlots(r.data ?? []);
      setTime((chosen) => (r.data?.includes(chosen) ? chosen : ''));
      if (r.error) setError(r.error);
    });
    return () => { current = false; };
  }, [source, service, date, attempt]);

  const goTo = (next: Step) => { setError(''); setStep(next); };

  // Each step is a new page to the customer, so start reading it from the top.
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    window.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, [step]);

  const chooseService = (chosen: PublicService) => {
    setService(chosen);
    setFrom(startOfWeek(business!.today));
    setDate('');
    setTime('');
    if (!chosen.pricePerPerson) setPeople([people[0]]);
    goTo('time');
  };
  const showWeeks = (start: string) => { setError(''); setDate(''); setTime(''); setFrom(start); };
  const updatePerson = (index: number, change: Partial<Person>) => setPeople(people.map((p, i) => (i === index ? { ...p, ...change } : p)));

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBooking) return;
    setIsBooking(true);
    setError('');
    const r = await source.book({ serviceId: service!.id, date, time, people });
    if (!r.error) { setIsBooking(false); setBookedId(r.data?.id ?? ''); return setStep('booked'); }
    // Someone else may have taken the time, so go back and show what is left.
    const left = await source.getSlots(service!.id, date);
    setIsBooking(false);
    setError(r.error);
    if (left.data && !left.data.includes(time)) { setTime(''); setAttempt((n) => n + 1); setStep('time'); }
  };

  const startAgain = () => { setService(null); setDate(''); setTime(''); setPeople([NOBODY]); goTo('service'); };

  if (loadError) return <Message title={loadError}>{onExit && <button onClick={onExit} className="btn btn-quiet">Back to Halo</button>}</Message>;
  if (!business) return <Message title="Loading..." />;

  const heading = { ref: title, tabIndex: -1, style: { outline: 'none' } };
  const exit = onExit && <button onClick={onExit} className="btn btn-quiet btn-small">Back to Halo</button>;
  const problem = error && <p role="alert" className="mb-6 rounded-2xl bg-raise p-4 text-danger">{error}</p>;
  const price = service && formatMoney(service.price);
  const facts = service && `${service.durationMin} min, ${price}${service.pricePerPerson ? ' per person' : ''}`;
  const back = (to: Step, text: string) => (
    <div className="flex items-center justify-between h-16 pl-2 pr-5 md:px-0 md:h-auto">
      <button type="button" onClick={() => goTo(to)} aria-label={`Back to ${text}`} className="row-press flex items-center gap-2 min-h-[44px] pl-3 pr-4 md:-ml-3 rounded-full text-dim text-[0.9375rem]">
        <ArrowLeft className="w-5 h-5 text-ink" />{text}
      </button>
      {exit}
    </div>
  );

  if (step === 'service') {
    return (
      <main className="dark min-h-dvh bg-page text-ink">
        <div className="mx-auto max-w-xl px-5 pt-14 pb-12 md:pt-24 step-in">
          {exit && <div className="mb-8">{exit}</div>}
          <h1 {...heading} className="title-xl break-words">{business.name}</h1>
          <p className="text-dim text-[1.0625rem] mt-3 mb-9">{business.services.length ? 'Choose a service to see open times.' : 'There is nothing to book here yet.'}</p>
          {problem}
          <ul className="group-list">
            {business.services.map((s) => (
              <li key={s.id}>
                <button onClick={() => chooseService(s)} className="row-press flex w-full items-center gap-3 px-5 py-[18px] text-left">
                  <span className="flex-1 min-w-0">
                    <span className="heading block break-words">{s.name}</span>
                    {s.description && <span className="note block mt-0.5 break-words">{s.description}</span>}
                    <span className="block text-[0.9375rem] mt-1.5 tabular-nums">{s.durationMin} min</span>
                  </span>
                  <span className="text-right tabular-nums">
                    <span className="block text-lg font-semibold">{formatMoney(s.price)}</span>
                    {s.pricePerPerson && <span className="note block">per person</span>}
                  </span>
                  <ChevronRight className="w-5 h-5 text-dim shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </main>
    );
  }

  if (step === 'booked') {
    return (
      <main className="dark min-h-dvh bg-page text-ink flex flex-col mx-auto max-w-xl px-5 pt-24 pb-9">
        <svg width="84" height="84" viewBox="0 0 84 84" fill="none" aria-hidden="true" className="mb-8">
          <circle cx="42" cy="42" r="38" pathLength="1" className="stroke-accent ring-draw" strokeWidth="5" strokeLinecap="round" transform="rotate(-90 42 42)" />
          <path d="M27 43.5l10.5 10.5L58 31.5" pathLength="1" className="tick-draw" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <h1 {...heading}>
          <span className="block text-dim text-lg break-words">You're booked, {people[0].name.trim().split(/\s+/)[0]}</span>
          <span className="block text-[2.625rem] leading-[1.1] font-bold tracking-[-0.028em] mt-2 tabular-nums">
            {format(date, { weekday: 'long' })},<br />{format(date, { month: 'long', day: 'numeric' })}<br /><span className="text-accent">{formatTime(time)}</span>
          </span>
        </h1>
        <p className="text-lg mt-7 break-words">{service!.name} at {business.name}</p>
        <p className="text-dim tabular-nums">{service!.durationMin} min, {formatMoney(service!.price * people.length)}{people.length > 1 && ` for ${people.length} people`}</p>
        <section aria-labelledby="save-visit" className="mt-auto pt-12 pb-9">
          <h2 id="save-visit" className="heading mb-3">Add to calendar</h2>
          <AddToCalendar
            event={customerEvent({ id: bookedId, service: service!.name, business: business.name, date, time, durationMin: service!.durationMin, timezone: business.timezone })}
            file={bookedId ? source.file?.(bookedId) : undefined}
          />
        </section>
        <div className="flex flex-col gap-3 sm:flex-row">
          <button onClick={startAgain} className="btn btn-quiet">Book another visit</button>
          {onExit && <button onClick={onExit} className="btn btn-quiet">Back to Halo</button>}
        </div>
      </main>
    );
  }

  if (step === 'details') {
    return (
      <form onSubmit={handleBook} className="dark min-h-dvh bg-page text-ink flex flex-col">
        <main className="w-full max-w-xl mx-auto flex-1 md:pt-12 md:px-5">
          {back('time', 'Times')}
          <div className="px-5 pt-3 pb-8 md:px-0 step-in">
            <h1 {...heading} className="title mb-6">Your details</h1>
            {problem}
            <div className="group-list flex items-start justify-between gap-4 px-5 py-4 mb-8">
              <div className="min-w-0 tabular-nums">
                <p className="font-semibold break-words">{service!.name}</p>
                <p className="mt-0.5">{longDate(date)}</p>
                <p>{formatTime(time)} to {formatTime(toTime(toMinutes(time) + service!.durationMin))}</p>
              </div>
              <div className="!border-0 text-right tabular-nums">
                <p className="text-lg font-semibold">{formatMoney(service!.price * people.length)}</p>
                {service!.pricePerPerson && <p className="note whitespace-nowrap">{people.length} × {price}</p>}
              </div>
            </div>
            {people.map((person, i) => (
              <fieldset key={i} className={i ? 'mt-9 min-w-0' : 'min-w-0'}>
                {people.length > 1 && (
                  <div className="flex items-center justify-between min-h-[44px] mb-3">
                    <legend className="heading">Person {i + 1}</legend>
                    {i > 0 && <button type="button" onClick={() => setPeople(people.filter((_, n) => n !== i))} className="btn btn-quiet btn-small">Remove</button>}
                  </div>
                )}
                <label htmlFor={`name-${i}`} className="label">Name</label>
                <input id={`name-${i}`} className="input mb-5" type="text" autoComplete={i ? 'off' : 'name'} required maxLength={100} value={person.name} onChange={(e) => updatePerson(i, { name: e.target.value })} />
                <label htmlFor={`email-${i}`} className="label">Email{i > 0 && <span className="text-dim font-normal"> (optional)</span>}</label>
                <input id={`email-${i}`} className="input mb-5" type="email" autoComplete={i ? 'off' : 'email'} required={i === 0} maxLength={254} value={person.email} onChange={(e) => updatePerson(i, { email: e.target.value })} />
                <label htmlFor={`phone-${i}`} className="label">Phone<span className="text-dim font-normal"> (optional)</span></label>
                <input id={`phone-${i}`} className="input" type="tel" autoComplete={i ? 'off' : 'tel'} maxLength={40} value={person.phone} onChange={(e) => updatePerson(i, { phone: e.target.value })} />
              </fieldset>
            ))}
            {service!.pricePerPerson && <button type="button" onClick={() => setPeople([...people, NOBODY])} className="btn btn-quiet mt-7"><Plus className="w-5 h-5" />Add another person</button>}
          </div>
        </main>
        <div className="glass sticky bottom-0 md:static md:bg-transparent md:backdrop-blur-none pb-[env(safe-area-inset-bottom)]">
          <div className="max-w-xl mx-auto px-5 pt-3.5 pb-5 md:pb-16 flex flex-col gap-2.5">
            <button type="submit" disabled={isBooking} className="btn w-full">{isBooking ? 'Booking...' : 'Confirm booking'}</button>
            <p className="text-sm text-dim text-center">You won't be charged on this page.</p>
          </div>
        </div>
      </form>
    );
  }

  const weeks = Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(from, i));
  const lastDay = addDays(business.today, MAX_DAYS_AHEAD);
  const firstShown = from < business.today ? business.today : from;
  const ready = !!date && !!time;
  return (
    <div className="dark min-h-dvh bg-page text-ink flex flex-col">
      <main className="w-full max-w-5xl mx-auto flex-1 md:grid md:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] md:gap-20 md:px-8 md:pt-[72px] md:content-start">
        <div>
          {back('service', 'All services')}
          <div className="px-5 pt-3 pb-6 md:px-0 step-in">
            <p className="text-dim break-words mb-1.5 md:text-lg">{business.name}</p>
            <h1 {...heading} className="title break-words">{service!.name}</h1>
            <p className="text-dim tabular-nums mt-2">{facts}</p>
          </div>
        </div>

        <div className="px-5 pb-8 md:px-0 step-in">
          {problem}
          <div className="flex items-center justify-between mb-1.5 -mr-2.5">
            <h2 className="heading" aria-live="polite">{monthsShown(firstShown, weeks[DAYS_SHOWN - 1])}</h2>
            <div className="flex">
              <button type="button" aria-label="Earlier dates" className="btn-icon !text-ink" disabled={from <= business.today} onClick={() => showWeeks(addDays(from, -DAYS_SHOWN))}><ChevronLeft className="w-6 h-6" /></button>
              <button type="button" aria-label="Later dates" className="btn-icon !text-ink" disabled={addDays(from, DAYS_SHOWN) > lastDay} onClick={() => showWeeks(addDays(from, DAYS_SHOWN))}><ChevronRight className="w-6 h-6" /></button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 tabular-nums" aria-busy={!openDays}>
            {weeks.map((d) => {
              const open = !!openDays?.includes(d);
              return (
                <button
                  key={d} type="button" disabled={!open} aria-pressed={d === date} aria-label={open || !openDays ? longDate(d) : `${longDate(d)}, no times`}
                  onClick={() => { setError(''); setDate(d); }}
                  className={`choice flex-col min-w-0 min-h-[64px] !rounded-2xl text-[0.8125rem] leading-tight ${open ? '' : '!bg-transparent !font-normal text-off'}`}
                >
                  <span className={open && d !== date ? 'text-dim' : ''}>{format(d, { weekday: 'short' })}</span>
                  <span className={`text-lg ${open ? 'font-semibold' : ''}`}>{Number(d.slice(8))}</span>
                </button>
              );
            })}
          </div>
          <p className="note mt-3 mb-6">Times are in {zoneName(business.timezone)}.</p>

          {(!openDays || (date && !slots)) && <p role="status" className="text-dim">Checking times...</p>}
          {openDays?.length === 0 && <p role="status">No times left in these two weeks. Try later dates.</p>}
          {slots && date && (
            <div role="group" aria-label={`Times on ${longDate(date)}`}>
              {slots.length === 0 && <p role="status">No times left on this day. Please try another date.</p>}
              {PARTS_OF_DAY.map((part) => {
                const times = slots.filter((t) => t >= part.from && t < part.to);
                return times.length > 0 && (
                  <section key={part.name} className="mb-6">
                    <h3 className="font-semibold mb-2.5">{part.name}</h3>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 tabular-nums">
                      {times.map((t) => <button key={t} type="button" aria-pressed={time === t} onClick={() => setTime(t)} className="choice text-[0.9375rem]">{formatTime(t)}</button>)}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </main>

      <div className="glass sticky bottom-0 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-5xl mx-auto px-5 pt-3.5 pb-5 md:px-8 flex items-center justify-between md:justify-end gap-6 min-h-[88px]">
          <div className="tabular-nums" aria-live="polite">
            {ready ? <><p className="font-semibold">{shortDate(date)}</p><p className="note">{formatTime(time)}</p></> : <p className="note">Choose a time</p>}
          </div>
          <button type="button" disabled={!ready} onClick={() => goTo('details')} className="btn px-8">Continue</button>
        </div>
      </div>
    </div>
  );
};

export default BookingForm;
