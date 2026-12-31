import React, { useEffect, useState } from 'react';
import { CheckCircle, ArrowRight, ArrowLeft } from 'lucide-react';
import { formatTime } from '../constants';
import type { BookingRequest, Person, PublicBusiness, PublicService } from '../shared/booking';

type Result<T> = Promise<{ data?: T; error?: string }>;

/** Where bookings go: Halo's server for customers, or the example data in the demo. */
export interface BookingSource {
  getBusiness(): Result<PublicBusiness>;
  getSlots(serviceId: string, date: string): Result<string[]>;
  book(request: BookingRequest): Result<unknown>;
}

interface BookingFormProps {
  source: BookingSource;
  /** Only for the owner's own preview. */
  onExit?: () => void;
}

const MAX_DAYS_AHEAD = 90;
const NOBODY: Person = { name: '', email: '', phone: '' };

const lastBookableDay = (today: string) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + MAX_DAYS_AHEAD);
  return d.toISOString().slice(0, 10);
};
const longDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

const Message: React.FC<{ title: string; children?: React.ReactNode }> = ({ title, children }) => (
  <main className="min-h-screen bg-black text-white flex items-center justify-center p-6 text-center">
    <div role="status"><h1 className="text-xl font-bold mb-2">{title}</h1>{children}</div>
  </main>
);

const BookingForm: React.FC<BookingFormProps> = ({ source, onExit }) => {
  const [business, setBusiness] = useState<PublicBusiness | null>(null);
  const [loadError, setLoadError] = useState('');
  const [step, setStep] = useState<number>(1);
  const [selectedService, setSelectedService] = useState<PublicService | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [slots, setSlots] = useState<string[] | null>(null);
  const [slotsVersion, setSlotsVersion] = useState(0);
  const [people, setPeople] = useState<Person[]>([NOBODY]);
  const [error, setError] = useState('');
  const [isBooking, setIsBooking] = useState(false);

  useEffect(() => {
    let current = true;
    void source.getBusiness().then((r) => { if (current) { if (r.data) setBusiness(r.data); else setLoadError(r.error!); } });
    return () => { current = false; };
  }, [source]);

  useEffect(() => {
    if (!selectedService || !selectedDate) return;
    let current = true;
    setSlots(null);
    void source.getSlots(selectedService.id, selectedDate).then((r) => {
      if (!current) return;
      setSlots(r.data ?? []);
      if (r.error) setError(r.error);
    });
    return () => { current = false; };
  }, [source, selectedService, selectedDate, slotsVersion]);

  const updatePerson = (index: number, change: Partial<Person>) =>
    setPeople(people.map((p, i) => (i === index ? { ...p, ...change } : p)));

  const goTo = (next: number) => { setError(''); setStep(next); };

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBooking) return;
    setIsBooking(true);
    setError('');
    const r = await source.book({ serviceId: selectedService!.id, date: selectedDate, time: selectedTime, people });
    setIsBooking(false);
    if (!r.error) return setStep(4);
    setError(r.error);
    // Someone else may have taken the time, so go back and show what is left.
    const left = await source.getSlots(selectedService!.id, selectedDate);
    if (left.data && !left.data.includes(selectedTime)) {
      setSelectedTime('');
      setSlotsVersion(v => v + 1);
      setStep(2);
    }
  };

  const startAgain = () => {
    setSelectedService(null); setSelectedDate(''); setSelectedTime(''); setSlots(null); setPeople([NOBODY]); goTo(1);
  };

  if (loadError) return <Message title={loadError}>{onExit && <button onClick={onExit} className="underline p-3">Back to Halo</button>}</Message>;
  if (!business) return <Message title="Loading..." />;

  const total = selectedService ? selectedService.price * people.length : 0;
  const inputClass = 'w-full p-4 bg-zinc-900 border border-zinc-700 text-white focus:border-orange-600 outline-none';
  const labelClass = 'block text-xs font-bold text-zinc-400 mb-2 uppercase tracking-widest';

  return (
    <div className="min-h-screen bg-black flex flex-col items-center justify-center p-4 relative">
       {/* Industrial decorative elements */}
      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-orange-600 to-black"></div>
      <div className="absolute top-10 right-10 flex gap-2">
           <div className="w-2 h-2 bg-zinc-800"></div>
           <div className="w-2 h-2 bg-zinc-800"></div>
           <div className="w-2 h-2 bg-orange-600"></div>
      </div>

      <div className="w-full max-w-2xl bg-zinc-950 border border-zinc-800 relative z-10">
        
        {/* Header */}
        <div className="bg-zinc-900 border-b border-zinc-800 p-8 flex justify-between items-start">
            <div>
                <h1 className="text-3xl font-bold text-white uppercase tracking-wider">{business.name}</h1>
                <p className="text-zinc-500 mt-1 uppercase text-xs tracking-widest">Book an appointment</p>
            </div>
            {onExit && (
              <button onClick={onExit} className="text-zinc-400 hover:text-white text-xs uppercase tracking-widest font-bold">
                Back to Halo
              </button>
            )}
        </div>

        {/* Content */}
        <div className="p-8">
            {error && <p role="alert" className="mb-6 p-4 bg-red-950 border border-red-800 text-red-200 text-sm">{error}</p>}
            {step === 1 && (
                <div className="animate-fade-in">
                    <div className="flex items-center gap-4 mb-8">
                         <div className="w-8 h-8 bg-orange-600 text-black font-bold flex items-center justify-center">1</div>
                         <h2 className="text-xl font-bold text-white uppercase tracking-wide">Select Service</h2>
                    </div>
                    
                    <div className="grid grid-cols-1 gap-4">
                        {business.services.map(service => (
                            <button
                                key={service.id}
                                onClick={() => { 
                                  setSelectedService(service);
                                  setSelectedTime('');
                                  setPeople([people[0]]);
                                  goTo(2);
                                }}
                                className="w-full text-left p-6 border border-zinc-800 bg-zinc-900 hover:border-orange-600 hover:bg-zinc-800 transition-all group relative overflow-hidden"
                            >
                                <div className="flex justify-between items-center relative z-10">
                                    <span className="font-bold text-lg text-white group-hover:text-orange-500 uppercase tracking-wide">{service.name}</span>
                                    <span className="font-mono text-zinc-400 group-hover:text-white">${service.price}</span>
                                </div>
                                <p className="text-sm text-zinc-500 mt-2 font-mono group-hover:text-zinc-400">// {service.durationMin} MIN</p>
                                <div className="absolute bottom-0 right-0 w-0 h-[2px] bg-orange-600 transition-all group-hover:w-full"></div>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {step === 2 && (
                <div className="animate-fade-in">
                    <button onClick={() => goTo(1)} className="text-xs text-zinc-500 hover:text-white mb-8 flex items-center gap-2 uppercase tracking-widest font-bold">
                        <ArrowLeft className="w-4 h-4" /> Back
                    </button>
                    
                     <div className="flex items-center gap-4 mb-8">
                         <div className="w-8 h-8 bg-orange-600 text-black font-bold flex items-center justify-center">2</div>
                         <h2 className="text-xl font-bold text-white uppercase tracking-wide">Date & Time</h2>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
                         <div>
                            <label htmlFor="date" className={labelClass}>Select Date</label>
                            <input
                                id="date"
                                type="date"
                                min={business.today}
                                max={lastBookableDay(business.today)}
                                value={selectedDate}
                                className="w-full p-4 bg-zinc-900 border border-zinc-700 text-white focus:border-orange-600 outline-none appearance-none uppercase font-mono"
                                onChange={(e) => { setError(''); setSelectedTime(''); setSelectedDate(e.target.value); }}
                            />
                        </div>
                        {selectedDate && (
                            <div>
                                <p className={labelClass}>Select Time</p>
                                {!slots && <p role="status" className="text-zinc-400 text-sm">Checking times...</p>}
                                {slots?.length === 0 && <p role="status" className="text-zinc-400 text-sm">No times left on this day. Please try another date.</p>}
                                <div className="grid grid-cols-2 gap-2">
                                    {slots?.map(time => (
                                        <button
                                            key={time}
                                            aria-pressed={selectedTime === time}
                                            onClick={() => setSelectedTime(time)}
                                            className={`p-3 text-sm font-bold font-mono transition-colors border ${
                                                selectedTime === time 
                                                ? 'bg-orange-600 text-black border-orange-600' 
                                                : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:border-zinc-600'
                                            }`}
                                        >
                                            {formatTime(time)}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    <button 
                        disabled={!selectedDate || !selectedTime}
                        onClick={() => goTo(3)}
                        className="w-full bg-white text-black py-4 font-bold hover:bg-zinc-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed uppercase tracking-widest flex items-center justify-center gap-2"
                    >
                        Next Step <ArrowRight className="w-4 h-4"/>
                    </button>
                </div>
            )}

            {step === 3 && (
                <form onSubmit={handleBook} className="animate-fade-in">
                    <button type="button" onClick={() => goTo(2)} className="text-xs text-zinc-500 hover:text-white mb-8 flex items-center gap-2 uppercase tracking-widest font-bold">
                        <ArrowLeft className="w-4 h-4" /> Back
                    </button>

                     <div className="flex items-center gap-4 mb-8">
                         <div className="w-8 h-8 bg-orange-600 text-black font-bold flex items-center justify-center">3</div>
                         <h2 className="text-xl font-bold text-white uppercase tracking-wide">Finalize</h2>
                    </div>
                    
                    <div className="space-y-6 mb-8">
                        {people.map((person, index) => (
                          <fieldset key={index} className={people.length > 1 ? 'border border-zinc-800 p-4 bg-zinc-900/50' : ''}>
                            {people.length > 1 && (
                              <div className="flex justify-between items-center mb-4">
                                <legend className="text-sm font-bold text-white uppercase tracking-wider">Person {index + 1}</legend>
                                {index > 0 && (
                                  <button type="button" onClick={() => setPeople(people.filter((_, i) => i !== index))} className="text-xs text-red-400 hover:text-red-300 uppercase tracking-wider">
                                    Remove
                                  </button>
                                )}
                              </div>
                            )}
                            <div className="space-y-4">
                              <div>
                                <label htmlFor={`name-${index}`} className={labelClass}>Full Name</label>
                                <input id={`name-${index}`} type="text" autoComplete={index ? 'off' : 'name'} required maxLength={100} className={inputClass} value={person.name} onChange={e => updatePerson(index, { name: e.target.value })} />
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                  <label htmlFor={`email-${index}`} className={labelClass}>Email{index > 0 && ' (optional)'}</label>
                                  <input id={`email-${index}`} type="email" autoComplete={index ? 'off' : 'email'} required={index === 0} maxLength={254} className={inputClass} value={person.email} onChange={e => updatePerson(index, { email: e.target.value })} />
                                </div>
                                <div>
                                  <label htmlFor={`phone-${index}`} className={labelClass}>Phone (optional)</label>
                                  <input id={`phone-${index}`} type="tel" autoComplete={index ? 'off' : 'tel'} maxLength={40} className={inputClass} value={person.phone} onChange={e => updatePerson(index, { phone: e.target.value })} />
                                </div>
                              </div>
                            </div>
                          </fieldset>
                        ))}
                        {selectedService?.pricePerPerson && (
                          <button
                            type="button"
                            onClick={() => setPeople([...people, NOBODY])}
                            className="w-full py-3 border-2 border-dashed border-zinc-700 text-zinc-400 hover:border-orange-600 hover:text-orange-600 transition-colors uppercase tracking-widest text-xs font-bold"
                          >
                            + Add another person
                          </button>
                        )}
                    </div>

                    <div className="bg-zinc-900 border border-zinc-800 p-6 mb-8">
                        <h3 className="font-bold text-white uppercase tracking-wider mb-4 border-b border-zinc-800 pb-2">Booking Summary</h3>
                        <div className="space-y-2">
                             <div className="flex justify-between">
                                <span className="text-zinc-500 text-sm">Service</span>
                                <span className="text-white font-bold uppercase">{selectedService?.name}</span>
                             </div>
                             <div className="flex justify-between">
                                <span className="text-zinc-500 text-sm">Date</span>
                                <span className="text-white">{longDate(selectedDate)}</span>
                             </div>
                             <div className="flex justify-between">
                                <span className="text-zinc-500 text-sm">Time</span>
                                <span className="text-white font-mono">{formatTime(selectedTime)}</span>
                             </div>
                             <div className="flex justify-between pt-4 border-t border-zinc-800 mt-2">
                                <span className="text-white font-bold uppercase">Total</span>
                                <span className="text-orange-500 font-mono font-bold">
                                  ${total.toFixed(2)}
                                  {people.length > 1 && ` (${people.length} × $${selectedService?.price})`}
                                </span>
                             </div>
                        </div>
                    </div>

                    <button 
                        type="submit"
                        disabled={isBooking}
                        className="w-full bg-orange-600 text-black py-4 font-bold hover:bg-orange-500 transition-colors shadow-[0_0_20px_rgba(234,88,12,0.3)] uppercase tracking-widest"
                    >
                        {isBooking ? 'Booking...' : 'Confirm Booking'}
                    </button>
                </form>
            )}

            {step === 4 && (
                <div className="text-center py-12 animate-fade-in">
                    <div className="w-20 h-20 border-2 border-orange-600 rounded-full flex items-center justify-center mx-auto mb-6">
                        <CheckCircle className="w-10 h-10 text-orange-600" />
                    </div>
                    <h2 className="text-3xl font-bold text-white uppercase tracking-wider mb-4">Confirmed</h2>
                    <p className="text-zinc-300 mb-2">{selectedService?.name} at {business.name}</p>
                    <p className="text-white font-bold mb-8">{selectedDate && longDate(selectedDate)}, {formatTime(selectedTime)}</p>
                    <p className="text-sm text-zinc-400 mb-10">You're on the calendar. Save this page or take a screenshot to remember the time.</p>

                    <button onClick={startAgain} className="text-white font-bold uppercase tracking-widest text-xs hover:text-orange-600 border-b border-white hover:border-orange-600 pb-1 transition-all">
                        Book Another
                    </button>
                </div>
            )}

        </div>
      </div>
    </div>
  );
};

export default BookingForm;
