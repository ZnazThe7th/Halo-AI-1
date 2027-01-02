
import React, { useState, useEffect, useMemo, useTransition, useCallback, useRef } from 'react';
import { ViewState, Client, BusinessProfile, Appointment, Expense, ClientRating, AppointmentStatus, BonusEntry, TimeEntry } from './types';
import Dashboard from './components/Dashboard';
import BookingForm, { type BookingSource } from './components/BookingForm';
import ClientProfile from './components/ClientProfile';
import CalendarView from './components/CalendarView';
import SettingsView from './components/SettingsView';
import ClientList from './components/ClientList';
import MyBusinessView from './components/MyBusinessView';
import TeamView from './components/TeamView';
import Invitation from './components/Invitation';
import ConnectClaude from './components/ConnectClaude';
import LoginView from './components/LoginView';
import OnboardingTutorial from './components/OnboardingTutorial';
import Assistant from './components/Assistant';
import Wallpaper from './components/Wallpaper';
import HaloLogo from './components/HaloLogo';
import Notice, { type NoticeContent } from './components/Notice';
import { PWAInstallPrompt, OfflineIndicator } from './components/PWAInstallPrompt';
import { useAuth } from './services/authContext';
import { useAccount } from './services/useAccount';
import { useTeam } from './services/useTeam';
import { useCalendarLinks } from './services/useCalendarLinks';
import { useApplyLook, useLook } from './services/useLook';
import { demoAccount } from './services/demoData';
import { DEMO_TEAM, demoTeam } from './services/demoTeam';
import { onlineBooking } from './services/onlineBooking';
import { createBookingLink, teamApi, makeCopy, requestRating, restoreDailyCopy } from './services/apiService';
import type { Change } from './shared/assistant';
import { currentRates, priceOwn, type MyTeam } from './shared/team';
import { addBooking, publicBusiness } from './shared/booking';
import { DEFAULT_LOOK, paletteFor } from './shared/look';
import { appointmentPrice, earnings } from './shared/money';
import { durationText, finishTask, isRunning, minutesWorked, startTask, taskPay, timesOf, type NewTask } from './shared/tasks';
import { appointmentsOn, availableSlots, openDays } from './shared/scheduling';
import { LayoutDashboard, Users, Calendar as CalendarIcon, Settings, Briefcase, Sparkles, Globe, LogOut, BookOpen, Handshake } from 'lucide-react';
import { formatMoney, toLocalDateStr } from './constants';

/** `short` is for the phone's bar, where five labels share one row. */
const SCREENS = [
  { view: ViewState.DASHBOARD, name: 'Today', icon: LayoutDashboard },
  { view: ViewState.CLIENTS, name: 'Clients', icon: Users },
  { view: ViewState.CALENDAR, name: 'Calendar', icon: CalendarIcon },
  { view: ViewState.MY_BUSINESS, name: 'My Business', short: 'Business', icon: Briefcase },
  { view: ViewState.SETTINGS, name: 'Settings', icon: Settings },
];

/** The team has its own place in the computer's menu. On a phone it opens from Business, so the bar keeps its size. */
const TEAM_SCREEN = { view: ViewState.TEAM, name: 'Team', icon: Handshake };
/** An invitation to a team opens the owner's app at /join/:token. */
const invitedBy = () => window.location.pathname.match(/^\/join\/([^/]+)/)?.[1] ?? null;
/** Claude sends people to /connect with its request. */
const claudeAsks = () => (window.location.pathname === '/connect' ? window.location.search : null);

const App: React.FC = () => {
  // Use auth context instead of local state to prevent auth loops
  const { loading: authLoading, isAuthenticated, email, signedIn, sessionEnded, logout } = useAuth();
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [currentView, setCurrentView] = useState<ViewState>(ViewState.DASHBOARD);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [, startTransition] = useTransition();
  const notifiedEventKeysRef = useRef<Set<string>>(new Set());

  // Navigate to a view without blocking the main thread (fixes INP on nav buttons)
  const navigateTo = useCallback((view: ViewState) => {
    startTransition(() => {
      setCurrentView(view);
    });
  }, []);

  // App State
  const {
    businessProfile, setBusinessProfile, clients, setClients, appointments, setAppointments, expenses, setExpenses,
    ratings, setRatings, bonusEntries, setBonusEntries, timeEntries, setTimeEntries, setAll, status, newProfile, sync,
  } = useAccount(email);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [notice, setNotice] = useState<NoticeContent | null>(null);
  const [bookingSlug, setBookingSlug] = useState<string | null>(null);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [invitation, setInvitation] = useState(invitedBy);
  const [connecting, setConnecting] = useState(claudeAsks);

  // The shared team
  const own = useTeam(email, (name) => setNotice({ text: `You're no longer in ${name}. Your entries are still in your account.` }));
  const team = isDemoMode ? DEMO_TEAM : own.team;
  // The team's rates count, so a person's own screens show the same amounts
  useEffect(() => { if (team) setTimeEntries((prev) => priceOwn(prev, team)); }, [team, timeEntries, setTimeEntries]);
  const calendars = useCalendarLinks(email, isDemoMode);
  const saveFirst = email && !isDemoMode ? async () => !!await sync.current?.flush() : undefined;
  const savedFirst = useMemo(() => ({
    ...teamApi,
    month: async (month: string) => { await sync.current?.flush(); return teamApi.month(month); },
    leave: async () => { await sync.current?.flush(); return teamApi.leave(); },
  }), [sync]);
  const teamSource = useMemo(() => (isDemoMode ? demoTeam({ timeEntries, expenses }) : savedFirst), [isDemoMode, isDemoMode && timeEntries, isDemoMode && expenses, savedFirst]);
  const openTeam = () => { navigateTo(ViewState.TEAM); window.scrollTo(0, 0); };
  const closeConnecting = () => { setConnecting(null); window.history.replaceState(null, '', '/'); };
  const closeInvitation = () => { setInvitation(null); window.history.replaceState(null, '', '/'); };
  const joined = (next: MyTeam, text?: string) => { own.adopt(next); openTeam(); if (text) setNotice({ text }); };

  // The session ended on the server. Unsaved work stays on this device and is sent after signing in again.
  useEffect(() => {
    if (status !== 'signed-out' || !email) return;
    sessionEnded();
    setAll({});
    setShowLoginModal(true);
    setNotice({ text: 'Please sign in again to continue.' });
  }, [status, email, sessionEnded, setAll]);

  // Chat State
  const [isChatOpen, setIsChatOpen] = useState(false);

  // Each sign-in has its own look. Until one is chosen, the day or night setting from before still counts.
  const ownLook = useLook(email);
  const look = useMemo(
    () => ownLook.look ?? { ...DEFAULT_LOOK, color: businessProfile.themePreference === 'light' ? '#ffffff' : DEFAULT_LOOK.color },
    [ownLook.look, businessProfile.themePreference]);
  useApplyLook(currentView === ViewState.BOOKING_PUBLIC ? DEFAULT_LOOK : look); // Customers never see it

  // Browser calendar reminders (10 minutes before start time)
  useEffect(() => {
    if (!businessProfile.calendarNotificationsEnabled) {
      notifiedEventKeysRef.current.clear();
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    const notifyWindowMs = 10 * 60 * 1000;

    const checkUpcomingEvents = () => {
      const now = new Date();
      const today = toLocalDateStr(now);

      appointmentsOn(appointments, today).forEach(appt => {
        if (
          appt.status === AppointmentStatus.CANCELLED ||
          appt.status === AppointmentStatus.COMPLETED ||
          appt.status === AppointmentStatus.BLOCKED
        ) {
          return;
        }

        const startTime = new Date(`${today}T${appt.time}:00`);
        const timeUntilStart = startTime.getTime() - now.getTime();
        if (timeUntilStart <= 0 || timeUntilStart > notifyWindowMs) return;

        const reminderKey = `${appt.id}_${today}_${appt.time}`;
        if (notifiedEventKeysRef.current.has(reminderKey)) return;

        const serviceName = businessProfile.services.find(s => s.id === appt.serviceId)?.name;
        const label = appt.eventType === 'TASK' ? 'Task reminder' : 'Calendar reminder';
        const detail = appt.eventType === 'TASK'
          ? (appt.notes || 'Your task starts soon.')
          : `${appt.clientName || serviceName || 'Scheduled event'} at ${appt.time}`;

        new Notification(label, {
          body: detail,
          tag: reminderKey,
          icon: '/icon-192.svg',
          badge: '/icon-192.svg'
        });
        notifiedEventKeysRef.current.add(reminderKey);
      });
    };

    checkUpcomingEvents();
    const intervalId = window.setInterval(checkUpcomingEvents, 30 * 1000);
    return () => window.clearInterval(intervalId);
  }, [appointments, businessProfile.calendarNotificationsEnabled, businessProfile.services]);

  // Handlers
  const handleLogin = (address: string) => {
    setIsDemoMode(false);
    setShowLoginModal(false);
    signedIn(address);
  };

  const handleSignup = (ownerName: string, name: string, address: string) => {
    newProfile.current = { ownerName, name };
    handleLogin(address);
    setShowOnboarding(!invitation && connecting === null);
  };

  const handleLogout = async () => {
    const saved = await sync.current?.flush();
    if (saved === false && !confirm('Some changes on this device have not been saved to your account. Sign out and lose them?')) return;
    sync.current?.forget();
    await ownLook.forget();
    own.adopt(null);
    await logout();
    setAll({});
    setBookingSlug(null);
    setCurrentView(ViewState.DASHBOARD);
  };

  const handleUpdateBusiness = (updatedProfile: BusinessProfile) => {
    setBusinessProfile(updatedProfile);
  };

  const handleAddClient = (newClient: Client) => {
    setClients(prev => [...prev, newClient]);
  };

  const handleUpdateClient = (updatedClient: Client) => {
    setClients(prev => prev.map(c => c.id === updatedClient.id ? updatedClient : c));
    if (selectedClient && selectedClient.id === updatedClient.id) {
        setSelectedClient(updatedClient);
    }
  };

  const handleRemoveClient = (clientId: string) => {
    setClients(prev => prev.filter(c => c.id !== clientId));
  };

  // Completing an appointment asks the customer for a rating, once the completed visit has been saved.
  const [justCompleted, setJustCompleted] = useState<Appointment | null>(null);
  useEffect(() => {
    if (!justCompleted) return;
    setJustCompleted(null);
    const client = clients.find(c => c.id === justCompleted.clientId);
    const name = client?.name || justCompleted.clientName;
    void (async () => {
      if (!await sync.current?.flush()) return setNotice({ text: `Completed. The rating link for ${name} couldn't be created because Halo is offline.` });
      const { data, error } = await requestRating(justCompleted.id);
      if (!data) return setNotice({ text: `Completed, but the rating link for ${name} couldn't be created. ${error}` });
      if (data.emailed) return setNotice({ text: `Emailed ${name} a link to rate their visit.` });
      const why = client?.email ? "The email couldn't be sent." : 'They have no email address saved.';
      setNotice({ text: `Rating link ready for ${name}. ${why}`, link: window.location.origin + data.path });
    })();
  }, [justCompleted, clients, sync]);

  const askForRatingIfCompleted = (appt: Appointment, previous?: Appointment) => {
    const isVisit = !appt.eventType || appt.eventType === 'APPOINTMENT';
    if (email && isVisit && appt.status === AppointmentStatus.COMPLETED && previous?.status !== AppointmentStatus.COMPLETED) setJustCompleted(appt);
  };

  const handleUpdateAppointment = (updatedAppt: Appointment) => {
    askForRatingIfCompleted(updatedAppt, appointments.find(a => a.id === updatedAppt.id));
    setAppointments(prev => prev.some(a => a.id === updatedAppt.id)
      ? prev.map(a => (a.id === updatedAppt.id ? updatedAppt : a))
      : [...prev, updatedAppt]);
  };

  const handleAddAppointment = (newAppt: Appointment) => {
    askForRatingIfCompleted(newAppt);
    setAppointments(prev => [...prev, newAppt]);
  };

  const handleRemoveAppointment = (appointmentId: string) => {
    setAppointments(prev => prev.filter(a => a.id !== appointmentId));
  };

  const handleAddExpense = (newExpense: Expense) => {
    setExpenses(prev => [...prev, newExpense]);
  };

  const handleUpdateExpense = (updated: Expense) => {
    setExpenses(prev => prev.map(e => e.id === updated.id ? updated : e));
  };

  const handleDeleteExpense = (id: string) => {
    setExpenses(prev => prev.filter(e => e.id !== id));
  };

  const handleAddBonus = (entry: BonusEntry) => {
    setBonusEntries(prev => [...prev, entry]);
  };

  const handleUpdateBonus = (updated: BonusEntry) => {
    setBonusEntries(prev => prev.map(b => b.id === updated.id ? updated : b));
  };

  const handleDeleteBonus = (id: string) => {
    setBonusEntries(prev => prev.filter(b => b.id !== id));
  };

  const handleSaveTask = (entry: TimeEntry) => setTimeEntries(prev => prev.map(e => e.id === entry.id ? entry : e));
  const taskActions = {
    start: (task: NewTask) => {
      const forTeam = team && task.team === team.id;
      const known = businessProfile.taskTypes ?? [];
      if (!forTeam && !known.some(t => t.id === task.type.id)) setBusinessProfile({ ...businessProfile, taskTypes: [...known, task.type] });
      setTimeEntries(startTask(timeEntries, { ...task, roundUp: forTeam ? currentRates(team.rates).roundUp : businessProfile.roundUpTasks }, new Date()));
    },
    finish: (entry: TimeEntry) => handleSaveTask(finishTask(entry, new Date())),
    save: handleSaveTask,
    remove: (id: string) => setTimeEntries(prev => prev.filter(e => e.id !== id)),
  };

  /** Carries out a change the person confirmed in the assistant. */
  const makeChange = (change: Change): string | void => {
    switch (change.kind) {
      case 'appointments': return change.save.forEach(handleUpdateAppointment);
      case 'start': return taskActions.start(change.task);
      case 'client': return handleAddClient(change.client);
      case 'expense': return handleAddExpense(change.expense);
      case 'finish': {
        const done = finishTask(change.entry, new Date());
        handleSaveTask(done);
        return `${durationText(minutesWorked(done))}, ${formatMoney(taskPay(done))}.`;
      }
    }
  };

  // Let people without an account explore the app
  const loadDemoData = () => {
    setAll(demoAccount());
    setIsDemoMode(true);
    navigateTo(ViewState.DASHBOARD);
  };

  const exitDemoMode = () => {
    void ownLook.forget();
    setAll({});
    setIsDemoMode(false);
    navigateTo(ViewState.DASHBOARD);
  };

  /** Goes back to a daily copy. Resolves to what went wrong, if anything. */
  const handleRestoreCopy = async (id: string): Promise<string | undefined> => {
    if (!await sync.current?.flush()) return "Halo can't be reached right now, so nothing was changed. Try again when you're back online.";
    const { error } = await restoreDailyCopy(id);
    if (error) return error;
    await sync.current?.refresh();
    setNotice({ text: 'Restored. To undo it, restore the newest copy.' });
  };

  const handleResetEarnings = async () => {
    const shared = (x: { team?: string; personal?: boolean }) => !!team && x.team === team.id && !x.personal;
    if (!confirm(`Reset all earnings? This removes every completed appointment, finished task, expense and bonus.${team ? ` Work shared with ${team.name} stays.` : ''}`)) return;

    const kept = !!await sync.current?.flush() && !(await makeCopy()).error;
    const completed = appointments.filter(a => a.status === AppointmentStatus.COMPLETED);
    const finished = timeEntries.filter(t => !isRunning(t));
    const totals = earnings({ business: businessProfile, appointments, bonusEntries, expenses, timeEntries, today: toLocalDateStr() });
    const { sendEmail, generateEarningsResetEmailHTML } = await import('./services/emailService');
    const emailed = await sendEmail({
      to: businessProfile.email,
      subject: `Earnings Reset - ${businessProfile.name}`,
      html: generateEarningsResetEmailHTML(
        businessProfile.name,
        businessProfile.ownerName,
        new Date().toLocaleString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
        completed.length + finished.length,
        totals.gross,
        totals.expenses,
        totals.tax,
        totals.net,
        [
          ...completed.map(appt => ({
            date: appt.date,
            time: appt.time,
            clientName: appt.clientName || 'Unknown Client',
            serviceName: businessProfile.services.find(s => s.id === appt.serviceId)?.name || 'Unknown Service',
            amount: appointmentPrice(appt, businessProfile.services)
          })),
          ...finished.map(t => ({ date: t.date, time: timesOf(t).start, clientName: t.client ?? '', serviceName: `${t.task}, ${durationText(minutesWorked(t))}`, amount: taskPay(t) })),
        ],
        expenses.map(({ name, category, amount, date }) => ({ name, category, amount, date }))
      )
    });
    if (!kept && !emailed && !confirm("Halo couldn't keep a copy first, so this can't be undone. Reset anyway? Choose Cancel to download your report first.")) return;

    setAppointments(prev => prev.filter(a => a.status !== AppointmentStatus.COMPLETED));
    setTimeEntries(prev => prev.filter(t => isRunning(t) || shared(t)));
    setExpenses(prev => prev.filter(shared));
    setBonusEntries([]);
    setNotice({ text: `Earnings reset.${kept ? ' You can bring them back from Settings for 7 days.' : ''}${emailed ? ' A summary is in your email.' : ''}` });
  };

  const handleAddRating = (rating: Omit<ClientRating, 'id'>) => {
    const newRating: ClientRating = {
      ...rating,
      id: `rating_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
    };
    setRatings([...ratings, newRating]);
    // Also update the appointment with the rating
    setAppointments(prev => prev.map(a => 
      a.id === rating.appointmentId 
        ? { ...a, rating: newRating } 
        : a
    ));
  };

  /** The owner's public link. Saves first, so customers see the latest services and hours. */
  const getBookingLink = async () => {
    await sync.current?.flush();
    const { data, error } = await createBookingLink();
    if (!data) { setNotice({ text: error! }); return null; }
    void sync.current?.refresh();
    return data;
  };

  const handleCopyLink = async () => {
    const link = await getBookingLink();
    if (!link) return;
    const url = window.location.origin + link.path;
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 3000);
    } catch {
      setNotice({ text: 'Your booking link', link: url }); // Some browsers refuse a copy that needed a request first
    }
  };

  const handleOpenBookingPage = async () => {
    if (isDemoMode) return navigateTo(ViewState.BOOKING_PUBLIC);
    if (!isAuthenticated) return setShowLoginModal(true);
    const link = await getBookingLink();
    if (!link) return;
    setBookingSlug(link.slug);
    navigateTo(ViewState.BOOKING_PUBLIC);
  };

  // The demo books into the example data. Everyone else uses the same page and server rules as their customers.
  const calendarSources = calendars?.links?.sources;
  const demoBusy = useMemo(() => (isDemoMode ? calendarSources?.flatMap(s => s.next) : undefined), [isDemoMode, calendarSources]);
  const demoBooking = useMemo<BookingSource>(() => ({
    getBusiness: async () => ({ data: publicBusiness(businessProfile, new Date()) }),
    getOpenDays: async (serviceId, from) => {
      const service = businessProfile.services.find(s => s.id === serviceId)!;
      return { data: openDays({ business: businessProfile, appointments, service, from, now: new Date(), busy: demoBusy }) };
    },
    getSlots: async (serviceId, date) => {
      const service = businessProfile.services.find(s => s.id === serviceId)!;
      return { data: availableSlots({ business: businessProfile, appointments, service, date, now: new Date(), busy: demoBusy }) };
    },
    book: async (request) => {
      try {
        const next = addBooking({ businessProfile, clients, appointments, expenses, ratings, bonusEntries, timeEntries }, businessProfile, request, new Date(), demoBusy);
        setAll(next);
        return { data: { id: next.appointments.at(-1)!.id } };
      } catch (e) { return { error: (e as Error).message }; }
    },
  }), [businessProfile, clients, appointments, expenses, ratings, bonusEntries, timeEntries, setAll, demoBusy]);
  const ownerBooking = useMemo(() => (bookingSlug ? onlineBooking(bookingSlug) : null), [bookingSlug]);

  // 1. The booking page, as customers see it
  if (currentView === ViewState.BOOKING_PUBLIC && (isDemoMode || ownerBooking)) {
    return <BookingForm source={ownerBooking ?? demoBooking} onExit={() => { void sync.current?.refresh(); navigateTo(ViewState.DASHBOARD); }} />;
  }

  // 2. Show loading state while auth is being restored (prevents redirect loops)
  const isLoadingData = isAuthenticated && status === 'loading';
  if (authLoading || isLoadingData) {
    return (
      <div role="status" className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-page text-dim">
        <div className="w-9 h-9 border-[3px] border-brand border-t-transparent rounded-full animate-spin" />
        <p>{authLoading ? 'Signing you in...' : 'Loading your day...'}</p>
      </div>
    );
  }

  // 3. Never show an empty business when loading failed: it looks like everything was deleted
  if (isAuthenticated && status === 'load-failed') {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-page text-ink p-6">
        <div className="text-center max-w-sm" role="alert">
          <h1 className="heading mb-2">We couldn't load your data</h1>
          <p className="text-dim mb-6">Your data is safe and nothing has been changed. Check your connection and try again.</p>
          <button onClick={() => void sync.current?.load()} className="btn">Try again</button>
        </div>
      </div>
    );
  }

  // Simple Router Switch for Authenticated Views
  const renderContent = () => {
    switch (currentView === ViewState.TEAM && !team ? ViewState.MY_BUSINESS : currentView) {
      case ViewState.TEAM:
        return <TeamView
          key={team!.id}
          team={team!}
          source={teamSource}
          onTeam={own.adopt}
          onGone={(text) => { own.adopt(null); setNotice({ text }); navigateTo(ViewState.MY_BUSINESS); }}
        />;

      case ViewState.CALENDAR:
        return <CalendarView 
            appointments={appointments} 
            business={businessProfile} 
            onUpdateAppointment={handleUpdateAppointment}
            onAddAppointment={handleAddAppointment}
            onRemoveAppointment={handleRemoveAppointment}
            saveFirst={saveFirst}
        />;

      case ViewState.SETTINGS:
        return <SettingsView 
          business={businessProfile} 
          onUpdate={handleUpdateBusiness} 
          onLogout={handleLogout}
          isAuthenticated={isAuthenticated}
          look={look}
          onChangeLook={ownLook.change}
          lookSaveFailed={ownLook.saveFailed}
          onRestoreCopy={handleRestoreCopy}
          team={team}
          calendars={calendars}
          saveFirst={async () => sync.current?.flush()}
          onTeamStarted={(f) => joined(f)}
          onOpenTeam={openTeam}
        />;

      case ViewState.MY_BUSINESS:
        return <MyBusinessView 
            business={businessProfile} 
            appointments={appointments} 
            expenses={expenses}
            bonusEntries={bonusEntries}
            timeEntries={timeEntries}
            clients={clients}
            team={team ?? undefined}
            onOpenTeam={openTeam}
            onSaveTask={handleSaveTask}
            onRemoveTask={taskActions.remove}
            onAddExpense={handleAddExpense}
            onUpdateExpense={handleUpdateExpense}
            onDeleteExpense={handleDeleteExpense}
            onUpdateBusiness={handleUpdateBusiness}
            onResetEarnings={handleResetEarnings}
            onUpdateAppointment={handleUpdateAppointment}
            onAddBonus={handleAddBonus}
            onUpdateBonus={handleUpdateBonus}
            onDeleteBonus={handleDeleteBonus}
        />;

      case ViewState.CLIENTS:
        if (selectedClient) {
            return (
                <ClientProfile 
                    client={selectedClient}
                    appointments={appointments}
                    business={businessProfile}
                    onBack={() => setSelectedClient(null)} 
                    onUpdateClient={handleUpdateClient}
                    onAddRating={handleAddRating}
                />
            );
        }
        return (
            <ClientList 
                clients={clients} 
                onSelectClient={setSelectedClient}
                onAddClient={handleAddClient}
                onRemoveClient={handleRemoveClient}
                business={businessProfile}
                onCopyLink={handleCopyLink}
                linkCopied={linkCopied}
                isAuthenticated={isAuthenticated}
            />
        );

      case ViewState.DASHBOARD:
      default:
        return <Dashboard 
            business={businessProfile} 
            appointments={appointments}
            bonusEntries={bonusEntries}
            timeEntries={timeEntries}
            clients={clients}
            tasks={taskActions}
            team={team ?? undefined}
            ratings={ratings}
            onUpdateAppointment={handleUpdateAppointment}
            onAddAppointment={handleAddAppointment}
            onRemoveAppointment={handleRemoveAppointment}
            saveFirst={saveFirst}
            calendarProblem={calendars?.links?.sources.find(s => s.overdue)?.company}
            onFixCalendar={() => openScreen(ViewState.SETTINGS)}
            onNavigateToCalendar={() => navigateTo(ViewState.CALENDAR)}
        />;
    }
  };

  const openScreen = (view: ViewState) => {
    if (view === ViewState.CLIENTS) setSelectedClient(null);
    navigateTo(view);
    window.scrollTo(0, 0);
  };
  // Today and the calendar set their own spacing, edge to edge on phones
  const ownSpacing = currentView === ViewState.DASHBOARD || currentView === ViewState.CALENDAR;
  const logo = businessProfile.avatarUrl
    ? <img src={businessProfile.avatarUrl} alt="" className="w-10 h-10 rounded-[10px] object-cover" />
    : <span className="w-10 h-10 flex items-center justify-center bg-brand rounded-[10px]"><HaloLogo size={32} /></span>;

  return (
    <div className={`relative isolate min-h-dvh font-sans text-zinc-900 dark:text-white ${ownSpacing ? 'bg-page' : 'bg-zinc-50 dark:bg-black'}`}>
      {look.design && <Wallpaper key={look.design} design={look.design} dark={paletteFor(look).dark} />}
      <aside className="hidden lg:flex flex-col fixed inset-y-0 left-0 z-30 w-60 px-3 pt-7 pb-6 bg-panel overflow-y-auto">
        <button onClick={() => openScreen(ViewState.DASHBOARD)} className="row-press flex items-center gap-3 px-3 py-1.5 mb-5 rounded-xl text-ink">
          {logo}<span className="text-xl font-bold tracking-[-0.014em]">Halo</span>
        </button>
        <nav aria-label="Main" className="space-y-0.5">
          {(team ? [...SCREENS.slice(0, 4), TEAM_SCREEN, ...SCREENS.slice(4)] : SCREENS).map(({ view, name, icon: Icon }) => {
            const on = currentView === view;
            return (
              <button key={view} onClick={() => openScreen(view)} aria-current={on ? 'page' : undefined} className={`row-press w-full flex items-center gap-3 min-h-[46px] px-3.5 rounded-xl text-[0.9375rem] font-medium ${on ? 'bg-quiet text-ink' : 'text-dim'}`}>
                <Icon className={`w-5 h-5 shrink-0 ${on ? 'text-accent' : ''}`} />{name}
              </button>
            );
          })}
        </nav>
        <button onClick={handleOpenBookingPage} className="btn mt-auto"><Globe className="w-5 h-5" />Booking page</button>
      </aside>

      <main className="relative min-h-dvh lg:ml-60">
        <div className="flex items-center justify-between gap-3 px-5 pr-3 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 lg:absolute lg:top-6 lg:right-7 lg:z-20 lg:p-0">
          <button onClick={() => openScreen(ViewState.DASHBOARD)} aria-label="Halo, go to today" className="lg:hidden min-w-[44px] min-h-[44px] flex items-center">{logo}</button>
          <div className="flex items-center gap-1">
            {isAuthenticated || isDemoMode ? (
              <>
                <button onClick={() => setShowOnboarding(true)} aria-label="Tutorial" title="Tutorial" className="btn-icon"><BookOpen className="w-5 h-5" /></button>
                {isAuthenticated
                  ? <button onClick={handleLogout} aria-label="Sign out" title={`Sign out${businessProfile.email ? ` of ${businessProfile.email}` : ''}`} className="btn-icon"><LogOut className="w-5 h-5" /></button>
                  : <button onClick={exitDemoMode} className="btn btn-quiet btn-small ml-1 mr-2 lg:mr-0">Exit demo</button>}
              </>
            ) : (
              <div className="flex gap-2 pr-2 lg:pr-0">
                <button onClick={loadDemoData} className="btn btn-quiet btn-small">Try demo</button>
                <button onClick={() => setShowLoginModal(true)} className="btn btn-small">Sign in</button>
              </div>
            )}
          </div>
        </div>
        {/* My Business has a wide table, which must scroll inside the page and not push the menu aside */}
        <div className={ownSpacing ? '' : 'overflow-x-auto p-4 pb-28 lg:p-8 lg:pt-20'}>{renderContent()}</div>
      </main>

      <nav aria-label="Main" className="glass lg:hidden fixed bottom-0 inset-x-0 z-40 flex px-1 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))]">
        {SCREENS.map(({ view, name, short, icon: Icon }) => {
          const on = currentView === view || (currentView === ViewState.TEAM && view === ViewState.MY_BUSINESS);
          return (
            <button key={view} onClick={() => openScreen(view)} aria-current={on ? 'page' : undefined} className={`flex-1 min-w-0 min-h-[50px] flex flex-col items-center justify-center gap-1 text-xs font-medium select-none transition-opacity active:opacity-60 ${on ? 'text-accent' : 'text-dim'}`}>
              <Icon className="w-[22px] h-[22px]" />{short ?? name}
            </button>
          );
        })}
      </nav>

      {!isChatOpen && (
        <button onClick={() => setIsChatOpen(true)} aria-label="Ask Halo's assistant" className="btn !fixed !p-0 w-[52px] h-[52px] right-4 bottom-[calc(76px+env(safe-area-inset-bottom))] lg:right-7 lg:bottom-7 z-30 shadow-[0_6px_20px_rgb(0_0_0/.25)]">
          <Sparkles className="w-6 h-6" />
        </button>
      )}

      <Assistant
        key={email ?? ''} open={isChatOpen} onClose={() => setIsChatOpen(false)}
        signedIn={!!email && !isDemoMode} onSignIn={() => { setIsChatOpen(false); setShowLoginModal(true); }}
        hideNames={!!businessProfile.hideNamesFromAi} team={team ?? null} onConfirm={makeChange}
        account={{ businessProfile, clients, appointments, expenses, ratings, bonusEntries, timeEntries }}
      />

      {invitation && !showLoginModal && <Invitation token={invitation} email={email} onSignIn={() => setShowLoginModal(true)} onClose={closeInvitation} onJoined={(f) => { closeInvitation(); joined(f, `You joined ${f.name}.`); }} />}

      {connecting !== null && !showLoginModal && <ConnectClaude search={connecting} email={email} onSignIn={() => setShowLoginModal(true)} onClose={closeConnecting} />}

      {/* Login Modal */}
      {showLoginModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto" onClick={() => setShowLoginModal(false)}>
          <div className="relative w-full max-w-md my-auto" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setShowLoginModal(false)}
              className="absolute -top-10 lg:-top-12 right-0 text-white hover:text-orange-600 transition-colors text-sm uppercase tracking-widest font-bold z-10 p-2"
            >
              Close
            </button>
            <div className="relative">
              <LoginView 
                onLogin={handleLogin}
                onSignup={handleSignup}
              />
            </div>
          </div>
        </div>
      )}

      {/* Onboarding Tutorial */}
      {showOnboarding && (
        <OnboardingTutorial
          ownerName={businessProfile.ownerName || 'there'}
          businessName={businessProfile.name || 'your business'}
          onComplete={() => setShowOnboarding(false)}
        />
      )}

      {/* PWA: Offline indicator + Install prompt */}
      {notice && <Notice {...notice} onClose={() => setNotice(null)} />}
      {isAuthenticated && status === 'offline' && (
        <p role="status" className="fixed bottom-20 lg:bottom-4 left-4 z-50 max-w-[calc(100%-6rem)] bg-zinc-900 text-white text-sm px-4 py-3 border border-zinc-700">
          Halo can't be reached. Your changes are kept on this device and will be saved when it's back.
        </p>
      )}
      <OfflineIndicator />
      <PWAInstallPrompt />
    </div>
  );
};

export default App;