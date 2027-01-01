import React, { useState } from 'react';
import { CalendarSync, ChevronRight } from 'lucide-react';
import { formatTime, shortDate } from '../constants';
import type { OwnCalendars } from '../services/useCalendarLinks';
import type { CalendarSource } from '../shared/calendarLinks';
import { addDays, toTime, zonedNow } from '../shared/scheduling';
import Dialog from './Dialog';
import Segments from './Segments';

const COMPANIES = ['Google', 'Apple', 'Outlook'] as const;
type Company = (typeof COMPANIES)[number];
const MAX_SOURCES = 3;
const likely = (): Company => (/iPhone|iPad|Mac/.test(navigator.userAgent) ? 'Apple' : 'Google');

/** How to add Halo's link to another calendar. */
const ADD_STEPS: Record<Company, { steps: string[]; speed: string }> = {
  Google: {
    steps: ['On a computer, open calendar.google.com.', 'Next to Other calendars, choose + and then From URL.', 'Paste the link and choose Add calendar.'],
    speed: "It then shows on your phone too. Google decides when to look for changes, and that can take a day.",
  },
  Apple: { steps: ['On your iPhone, iPad or Mac, choose the button below.', 'Confirm that you want to subscribe.'], speed: 'Your device decides when to look for changes. To do this on another device, copy the link and add it there as a subscription calendar.' },
  Outlook: { steps: ['Open Outlook in a web browser and go to the calendar.', 'Choose Add calendar, then Subscribe from web.', 'Paste the link, name it Halo and choose Import.'], speed: 'Microsoft says changes show in about 3 hours, and sometimes take more than a day.' },
};
/** How to find the link of another calendar. */
const FIND_STEPS: Record<Company, { steps: string[]; note: string }> = {
  Google: {
    steps: ['On a computer, open calendar.google.com and go to Settings.', 'Under Settings for my calendars, choose your calendar.', 'Under Integrate calendar, copy Secret address in iCal format.'],
    note: "Some work accounts hide this link. If yours isn't there, ask whoever manages your account.",
  },
  Apple: {
    steps: ['In the Calendar app on your iPhone, tap Calendars.', 'Tap the info button next to your iCloud calendar.', 'Turn on Public Calendar, then tap Share Link and copy it.'],
    note: 'Public Calendar lets anyone who has that link see everything in that calendar.',
  },
  Outlook: {
    steps: ['Open Outlook in a web browser and go to Settings, then Calendar, then Shared calendars.', "Under Publish a calendar, choose yours and Can view when I'm busy.", 'Choose Publish, then copy the ICS link.'],
    note: 'Some work accounts turn this off.',
  },
};

const Steps: React.FC<{ steps: string[] }> = ({ steps }) => (
  <ol className="space-y-2.5 my-5">
    {steps.map((text, i) => <li key={text} className="flex gap-3"><span aria-hidden="true" className="shrink-0 w-6 h-6 rounded-full bg-quiet text-[0.8125rem] font-semibold flex items-center justify-center tabular-nums">{i + 1}</span><span className="min-w-0">{text}</span></li>)}
  </ol>
);

/** "Tue, Jan 5, 10:00 AM to 11:00 AM", in the business's own time. */
function busyText([start, end]: [number, number], zone: string): string {
  const [a, b] = [start, end].map((ms) => zonedNow(new Date(ms), zone));
  if (a.minutes === 0 && b.minutes === 0) {
    const last = addDays(b.date, -1);
    return last === a.date ? `${shortDate(a.date)}, all day` : `${shortDate(a.date)} to ${shortDate(last)}`;
  }
  return `${shortDate(a.date)}, ${formatTime(toTime(a.minutes))} to ${b.date === a.date ? '' : `${shortDate(b.date)}, `}${formatTime(toTime(b.minutes))}`;
}
const countText = (s: CalendarSource) => (s.count ? `${s.count} busy time${s.count === 1 ? '' : 's'} in the next 14 days` : 'Nothing busy in the next 14 days');
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const BusyTimes: React.FC<{ source: CalendarSource; zone: string }> = ({ source, zone }) => (
  <>
    <p className="font-semibold">{countText(source)}</p>
    {source.next.length > 0 && <ul className="group-list mt-3 tabular-nums">{source.next.map((t) => <li key={t[0]} className="px-4 py-3">{busyText(t, zone)}</li>)}</ul>}
    {source.count > source.next.length && <p className="note mt-2">And {source.count - source.next.length} more</p>}
  </>
);

interface WindowProps { calendars: OwnCalendars; zone: string; onClose: () => void }

/** Halo's own link: how to add it, and how to replace it or turn it off. */
const ShowHalo: React.FC<WindowProps> = ({ calendars: { links, api, run }, onClose }) => {
  const [company, setCompany] = useState(likely);
  const [copied, setCopied] = useState(false);
  const [asking, setAsking] = useState<'replace' | 'off' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const link = window.location.origin + (links?.link ?? '');
  const yes = async () => {
    setBusy(true);
    const problem = await run(asking === 'off' ? api.endLink() : api.makeLink(true));
    setBusy(false);
    setError(problem ?? '');
    if (problem) return;
    setCopied(false);
    if (asking === 'off') onClose(); else setAsking(null);
  };
  if (asking) {
    return (
      <Dialog key="ask" title={asking === 'off' ? 'Turn off your link?' : 'Replace your link?'} onClose={() => setAsking(null)} keepOpen>
        <p className="text-dim mb-6">The link you have now stops working, and calendars that use it stop updating. They may keep showing the appointments they already have until you remove Halo there.{asking === 'replace' && ' You then add the new link yourself.'}</p>
        {error && <p role="alert" className="text-danger mb-4">{error}</p>}
        <div className="flex gap-3">
          <button type="button" disabled={busy} onClick={() => setAsking(null)} className="btn btn-quiet flex-1">Keep it</button>
          <button type="button" disabled={busy} onClick={() => void yes()} className="btn btn-danger flex-1">{asking === 'off' ? 'Turn off' : 'Replace'}</button>
        </div>
      </Dialog>
    );
  }
  const { steps, speed } = ADD_STEPS[company];
  return (
    <Dialog key="show" title="See Halo in your calendar" onClose={onClose}>
      <label htmlFor="halo-link" className="label">Your private link</label>
      <div className="flex gap-3">
        <input id="halo-link" readOnly value={link} onFocus={(e) => e.target.select()} className="input flex-1 min-w-0" />
        <button type="button" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))} className="btn shrink-0">{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <p className="note mt-3 mb-6">It shows each appointment's time, client and service. Anyone who has the link can see them, so keep it to yourself.</p>
      <Segments wide label="Your calendar" options={COMPANIES} value={company} onChange={setCompany} />
      <Steps steps={steps} />
      {company === 'Apple' && <a href={link.replace(/^https?:/, 'webcal:')} className="btn w-full mb-5">Open in Apple Calendar</a>}
      <p className="note">{speed}</p>
      <div className="flex gap-3 mt-7">
        <button type="button" onClick={() => setAsking('replace')} className="btn btn-quiet flex-1">Replace link</button>
        <button type="button" onClick={() => setAsking('off')} className="btn btn-danger flex-1">Turn off</button>
      </div>
    </Dialog>
  );
};

const Connect: React.FC<WindowProps> = ({ calendars: { links, api, run }, zone, onClose }) => {
  const [company, setCompany] = useState(likely);
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [before] = useState(() => links?.sources.map((s) => s.id) ?? []);
  const added = links?.sources.find((s) => !before.includes(s.id));
  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const problem = await run(api.connect(link));
    setBusy(false);
    setError(problem ?? '');
  };
  if (added) {
    return (
      <Dialog key="added" title={`${added.company} calendar connected`} onClose={onClose}>
        <BusyTimes source={added} zone={zone} />
        <p className="text-dim mt-5 mb-7">Customers won't be offered these times, and they never see why. {added.count === 0 && 'If you expected to see something here, check that you copied the right calendar.'}</p>
        <button type="button" onClick={onClose} className="btn w-full">Done</button>
      </Dialog>
    );
  }
  const { steps, note } = FIND_STEPS[company];
  return (
    <Dialog key="connect" title="Block my busy times" onClose={onClose} keepOpen>
      <p className="text-dim mb-5">Halo reads when you're busy, and keeps only the times. It never stores what your plans are.</p>
      <Segments wide label="Your calendar" options={COMPANIES} value={company} onChange={setCompany} />
      <Steps steps={steps} />
      <p className="note mb-6">{note}</p>
      <form onSubmit={(e) => void connect(e)} noValidate>
        <label htmlFor="calendar-link" className="label">Calendar link</label>
        <input id="calendar-link" type="url" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Paste it here" className="input" value={link} onChange={(e) => { setError(''); setLink(e.target.value); }} aria-describedby={error ? 'calendar-link-problem' : undefined} aria-invalid={!!error} />
        {error && <p id="calendar-link-problem" role="alert" className="text-danger mt-3">{error}</p>}
        <div className="flex gap-3 mt-6">
          <button type="button" disabled={busy} onClick={onClose} className="btn btn-quiet flex-1">Cancel</button>
          <button type="submit" disabled={busy} className="btn flex-1">{busy ? 'Reading...' : 'Connect'}</button>
        </div>
      </form>
    </Dialog>
  );
};

const SourceWindow: React.FC<WindowProps & { source: CalendarSource }> = ({ calendars: { api, run }, source, zone, onClose }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const act = async (change: ReturnType<typeof api.check>) => {
    setBusy(true);
    const problem = await run(change);
    setBusy(false);
    setError(problem ?? '');
    return !problem;
  };
  return (
    <Dialog title={`${source.company} calendar`} onClose={onClose}>
      <BusyTimes source={source} zone={zone} />
      <p role="status" className={`mt-5 ${source.failing ? 'text-warn' : 'text-dim'}`}>
        {source.failing ? `Halo couldn't read it the last time it tried, so it's using the times from ${when(source.readAt)}. If this lasts, copy the link from ${source.company} again and connect it in place of this one.` : `Last read ${when(source.readAt)}.`}
      </p>
      {error && <p role="alert" className="text-danger mt-3">{error}</p>}
      <div className="flex gap-3 mt-7">
        <button type="button" disabled={busy} onClick={() => void act(api.check(source.id))} className="btn btn-quiet flex-1">{busy ? 'Checking...' : 'Check now'}</button>
        <button type="button" disabled={busy} onClick={() => void act(api.disconnect(source.id)).then((done) => { if (done) onClose(); })} className="btn btn-danger flex-1">Disconnect</button>
      </div>
    </Dialog>
  );
};

/** Settings: Halo in the person's own calendar, and their own plans in Halo's booking page. */
const CalendarLinksSettings: React.FC<{ calendars: OwnCalendars; zone: string }> = ({ calendars, zone }) => {
  const { links, failed, api, run } = calendars;
  const [open, setOpen] = useState<'link' | 'connect' | { source: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const close = () => setOpen(null);
  const showLink = async () => {
    if (links?.link) return setOpen('link');
    setBusy(true);
    const problem = await run(api.makeLink());
    setBusy(false);
    setError(problem ?? '');
    if (!problem) setOpen('link');
  };
  const source = open && typeof open === 'object' ? links?.sources.find((s) => s.id === open.source) : undefined;
  return (
    <section id="calendar-links" aria-labelledby="calendar-links-title" className="mb-12">
      <h2 id="calendar-links-title" className="text-xl font-bold text-zinc-900 dark:text-white uppercase tracking-wide flex items-center gap-2 mb-2"><CalendarSync className="w-5 h-5 text-orange-700 dark:text-orange-600" /> Your calendar</h2>
      <p className="note mb-4">Works with Google, Apple and Outlook.</p>
      <div className="group-list text-ink">
        <div className="flex items-center justify-between gap-4 min-h-[64px] px-4 py-3">
          <div className="min-w-0"><p className="font-semibold">See Halo in your calendar</p><p className="note">{links?.link ? 'Your private link is on' : 'A private link that adds your appointments'}</p></div>
          <button type="button" disabled={!links || busy} onClick={() => void showLink()} className="btn btn-quiet btn-small shrink-0">{links?.link ? 'Show link' : 'Get my link'}</button>
        </div>
        <div className="flex items-center justify-between gap-4 min-h-[64px] px-4 py-3">
          <div className="min-w-0"><p className="font-semibold">Block my busy times</p><p className="note">Customers can't book when you have other plans</p></div>
          {(links?.sources.length ?? 0) < MAX_SOURCES && <button type="button" disabled={!links} onClick={() => setOpen('connect')} className="btn btn-quiet btn-small shrink-0">Connect</button>}
        </div>
        {links?.sources.map((s) => (
          <button key={s.id} type="button" onClick={() => setOpen({ source: s.id })} className="row-press w-full flex items-center justify-between gap-4 min-h-[64px] px-4 py-3 text-left">
            <span className="min-w-0"><span className="font-semibold block">{s.company} calendar</span>{' '}<span className={`note block ${s.failing ? '!text-warn' : ''}`}>{s.failing ? "Couldn't be read" : countText(s)}</span></span>
            <ChevronRight className="w-5 h-5 text-dim shrink-0" aria-hidden="true" />
          </button>
        ))}
        {failed && (
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <p role="alert" className="text-dim">Your calendar links couldn't be loaded.</p>
            <button type="button" onClick={() => void run(api.get())} className="btn btn-quiet btn-small">Try again</button>
          </div>
        )}
      </div>
      {error && <p role="alert" className="text-danger mt-3">{error}</p>}
      {open === 'link' && links?.link && <ShowHalo calendars={calendars} zone={zone} onClose={close} />}
      {open === 'connect' && <Connect calendars={calendars} zone={zone} onClose={close} />}
      {source && <SourceWindow calendars={calendars} source={source} zone={zone} onClose={close} />}
    </section>
  );
};

export default CalendarLinksSettings;
