
import React, { useState, useEffect, useMemo, useTransition, useCallback, useRef } from 'react';
import { ViewState, Client, BusinessProfile, Appointment, Expense, ClientRating, AppointmentStatus, BonusEntry } from './types';
import Dashboard from './components/Dashboard';
import BookingForm, { type BookingSource } from './components/BookingForm';
import ClientProfile from './components/ClientProfile';
import CalendarView from './components/CalendarView';
import SettingsView from './components/SettingsView';
import ClientList from './components/ClientList';
import MyBusinessView from './components/MyBusinessView';
import SavePointsView from './components/SavePointsView';
import LoginView from './components/LoginView';
import OnboardingTutorial from './components/OnboardingTutorial';
import AIChatPanel from './components/AIChatPanel'; // Import Chat Panel
import HaloLogo from './components/HaloLogo';
import Notice, { type NoticeContent } from './components/Notice';
import { PWAInstallPrompt, OfflineIndicator } from './components/PWAInstallPrompt';
import { useAuth } from './services/authContext';
import { useAccount } from './services/useAccount';
import { demoAccount } from './services/demoData';
import { onlineBooking } from './services/onlineBooking';
import { AppSnapshot } from './services/snapshotMigration';
import { createBookingLink, requestRating } from './services/apiService';
import { addBooking, publicBusiness } from './shared/booking';
import { appointmentPrice, earnings } from './shared/money';
import { appointmentsOn, availableSlots } from './shared/scheduling';
import { LayoutDashboard, Users, Calendar as CalendarIcon, Settings, Briefcase, Sparkles, Globe, LogIn, LogOut, X as XIcon, HardDrive, Play, BookOpen } from 'lucide-react';
import { toLocalDateStr } from './constants';

const App: React.FC = () => {
  // Use auth context instead of local state to prevent auth loops
  const { loading: authLoading, isAuthenticated, email, signedIn, sessionEnded, logout } = useAuth();
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [currentView, setCurrentView] = useState<ViewState>(ViewState.DASHBOARD);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [, startTransition] = useTransition();
  const notifiedEventKeysRef = useRef<Set<string>>(new Set());

  // Navigate to a view without blocking the main thread (fixes INP on nav buttons)
  const navigateTo = useCallback((view: ViewState) => {
    setIsMobileMenuOpen(false);
    startTransition(() => {
      setCurrentView(view);
    });
  }, []);

  // App State
  const {
    businessProfile, setBusinessProfile, clients, setClients, appointments, setAppointments, expenses, setExpenses,
    ratings, setRatings, bonusEntries, setBonusEntries, setAll, status, newProfile, sync,
  } = useAccount(email);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [notice, setNotice] = useState<NoticeContent | null>(null);
  const [bookingSlug, setBookingSlug] = useState<string | null>(null);
  const [showLoginModal, setShowLoginModal] = useState(false);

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

  // Apply Theme Effect
  useEffect(() => {
    if (businessProfile.themePreference === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [businessProfile.themePreference]);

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
    setShowOnboarding(true);
  };

  const handleLogout = async () => {
    const saved = await sync.current?.flush();
    if (saved === false && !confirm('Some changes on this device have not been saved to your account. Sign out and lose them?')) return;
    sync.current?.forget();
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

  // Let people without an account explore the app
  const loadDemoData = () => {
    setAll(demoAccount());
    setIsDemoMode(true);
    navigateTo(ViewState.DASHBOARD);
  };

  const exitDemoMode = () => {
    setAll({});
    setIsDemoMode(false);
    navigateTo(ViewState.DASHBOARD);
  };

  // Restore from a Save Point snapshot — replaces entire local state
  const handleRestoreSnapshot = (snapshot: AppSnapshot) => {
    if (snapshot.businessProfile) setBusinessProfile(snapshot.businessProfile);
    setClients(snapshot.clients || []);
    setAppointments(snapshot.appointments || []);
    setExpenses(snapshot.expenses || []);
    setRatings(snapshot.ratings || []);
    setBonusEntries(snapshot.bonusEntries || []);
    // State will auto-save to backend via the debounced useEffect
  };

  const handleResetEarnings = async () => {
    if (!confirm('Reset all earnings? This removes every completed appointment, expense and bonus. Halo will email you a summary first.')) return;

    const completed = appointments.filter(a => a.status === AppointmentStatus.COMPLETED);
    const totals = earnings({ business: businessProfile, appointments, bonusEntries, expenses, today: toLocalDateStr() });
    const { sendEmail, generateEarningsResetEmailHTML } = await import('./services/emailService');
    const emailed = await sendEmail({
      to: businessProfile.email,
      subject: `Earnings Reset - ${businessProfile.name}`,
      html: generateEarningsResetEmailHTML(
        businessProfile.name,
        businessProfile.ownerName,
        new Date().toLocaleString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
        completed.length,
        totals.gross,
        totals.expenses,
        totals.tax,
        totals.net,
        completed.map(appt => ({
          date: appt.date,
          time: appt.time,
          clientName: appt.clientName || 'Unknown Client',
          serviceName: businessProfile.services.find(s => s.id === appt.serviceId)?.name || 'Unknown Service',
          amount: appointmentPrice(appt, businessProfile.services)
        })),
        expenses.map(({ name, category, amount, date }) => ({ name, category, amount, date }))
      )
    });
    if (!emailed && !confirm("The summary email couldn't be sent, so you won't have a copy. Reset anyway? Choose Cancel to download your report or create a Save Point first.")) return;

    setAppointments(prev => prev.filter(a => a.status !== AppointmentStatus.COMPLETED));
    setExpenses([]);
    setBonusEntries([]);
    setNotice({ text: emailed ? 'Earnings reset. A summary is in your email.' : 'Earnings reset.' });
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
  const demoBooking = useMemo<BookingSource>(() => ({
    getBusiness: async () => ({ data: publicBusiness(businessProfile, new Date()) }),
    getSlots: async (serviceId, date) => {
      const service = businessProfile.services.find(s => s.id === serviceId)!;
      return { data: availableSlots({ business: businessProfile, appointments, service, date, now: new Date() }) };
    },
    book: async (request) => {
      try {
        setAll(addBooking({ businessProfile, clients, appointments, expenses, ratings, bonusEntries }, businessProfile, request, new Date()));
        return {};
      } catch (e) { return { error: (e as Error).message }; }
    },
  }), [businessProfile, clients, appointments, expenses, ratings, bonusEntries, setAll]);
  const ownerBooking = useMemo(() => (bookingSlug ? onlineBooking(bookingSlug) : null), [bookingSlug]);

  // 1. The booking page, as customers see it
  if (currentView === ViewState.BOOKING_PUBLIC && (isDemoMode || ownerBooking)) {
    return <BookingForm source={ownerBooking ?? demoBooking} onExit={() => { void sync.current?.refresh(); navigateTo(ViewState.DASHBOARD); }} />;
  }

  // 2. Show loading state while auth is being restored (prevents redirect loops)
  const isLoadingData = isAuthenticated && status === 'loading';
  if (authLoading || isLoadingData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-black">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-orange-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-zinc-500 dark:text-zinc-400 uppercase tracking-wider text-sm">{authLoading ? 'Authenticating...' : 'Loading your data...'}</p>
        </div>
      </div>
    );
  }

  // 3. Never show an empty business when loading failed: it looks like everything was deleted
  if (isAuthenticated && status === 'load-failed') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-black p-6">
        <div className="text-center max-w-sm" role="alert">
          <h1 className="text-xl font-bold mb-2">We couldn't load your data</h1>
          <p className="text-zinc-600 dark:text-zinc-400 mb-6">Your data is safe and nothing has been changed. Check your connection and try again.</p>
          <button onClick={() => void sync.current?.load()} className="px-6 py-3 bg-orange-600 text-black font-bold">Try again</button>
        </div>
      </div>
    );
  }

  // Simple Router Switch for Authenticated Views
  const renderContent = () => {
    switch (currentView) {
      case ViewState.CALENDAR:
        return <CalendarView 
            appointments={appointments} 
            business={businessProfile} 
            onUpdateAppointment={handleUpdateAppointment}
            onAddAppointment={handleAddAppointment}
        />;

      case ViewState.SETTINGS:
        return <SettingsView 
          business={businessProfile} 
          onUpdate={handleUpdateBusiness} 
          onLogout={handleLogout}
          isAuthenticated={isAuthenticated}
        />;

      case ViewState.SAVE_POINTS:
        return <SavePointsView
            businessProfile={businessProfile}
            clients={clients}
            appointments={appointments}
            expenses={expenses}
            ratings={ratings}
            bonusEntries={bonusEntries}
            onRestore={handleRestoreSnapshot}
            isAuthenticated={isAuthenticated}
        />;

      case ViewState.MY_BUSINESS:
        return <MyBusinessView 
            business={businessProfile} 
            appointments={appointments} 
            expenses={expenses}
            bonusEntries={bonusEntries}
            onAddExpense={handleAddExpense}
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
            ratings={ratings}
            onViewAllAppointments={() => navigateTo(ViewState.CLIENTS)} 
            onUpdateAppointment={handleUpdateAppointment}
            onAddAppointment={handleAddAppointment}
            onRemoveAppointment={handleRemoveAppointment}
            onNavigateToCalendar={() => navigateTo(ViewState.CALENDAR)}
        />;
    }
  };

  // Admin Layout (Only renders if authenticated)
  return (
    <div className="min-h-screen flex font-sans text-zinc-900 dark:text-white bg-zinc-50 dark:bg-black transition-colors duration-300">
      {/* Mobile Menu Overlay */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`w-72 lg:w-72 bg-white dark:bg-zinc-950 border-r border-zinc-200 dark:border-zinc-800 flex flex-col fixed h-full z-30 transition-all duration-300 ${
        isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
      }`}>
        <div className="p-4 lg:p-8 flex items-center justify-between gap-3">
          <button
            onClick={() => navigateTo(ViewState.DASHBOARD)}
            className="flex items-center gap-3 hover:opacity-80 transition-opacity"
          >
            {businessProfile.avatarUrl ? (
              <img src={businessProfile.avatarUrl} alt="Logo" className="w-10 h-10 rounded-sm object-cover" />
            ) : (
              <div className="w-10 h-10 flex items-center justify-center bg-orange-600 rounded-sm">
                <HaloLogo size={40} className="flex-shrink-0" />
              </div>
            )}
            <span className="font-bold text-2xl uppercase tracking-widest hidden lg:block dark:text-white text-zinc-900">Halo</span>
          </button>
          <button
            onClick={() => setIsMobileMenuOpen(false)}
            className="lg:hidden text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
          >
            <XIcon className="w-6 h-6" />
          </button>
        </div>

        <nav className="flex-1 mt-4 lg:mt-8 px-2 lg:px-4 space-y-1 lg:space-y-2">
          <button 
            onClick={() => navigateTo(ViewState.DASHBOARD)}
            className={`w-full flex items-center gap-3 lg:gap-4 p-3 lg:p-4 transition-all duration-200 border-l-2 ${currentView === ViewState.DASHBOARD ? 'border-orange-600 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white' : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-50 dark:hover:bg-zinc-900'}`}
          >
            <LayoutDashboard className="w-5 h-5 flex-shrink-0" />
            <span className="font-medium uppercase tracking-wide text-sm">Dashboard</span>
          </button>
          
          <button 
            onClick={() => { setSelectedClient(null); navigateTo(ViewState.CLIENTS); }}
            className={`w-full flex items-center gap-3 lg:gap-4 p-3 lg:p-4 transition-all duration-200 border-l-2 ${currentView === ViewState.CLIENTS ? 'border-orange-600 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white' : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-50 dark:hover:bg-zinc-900'}`}
          >
            <Users className="w-5 h-5 flex-shrink-0" />
            <span className="font-medium uppercase tracking-wide text-sm">Clients</span>
          </button>

          <button 
            onClick={() => navigateTo(ViewState.CALENDAR)}
            className={`w-full flex items-center gap-3 lg:gap-4 p-3 lg:p-4 transition-all duration-200 border-l-2 ${currentView === ViewState.CALENDAR ? 'border-orange-600 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white' : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-50 dark:hover:bg-zinc-900'}`}
          >
            <CalendarIcon className="w-5 h-5 flex-shrink-0" />
            <span className="font-medium uppercase tracking-wide text-sm">Calendar</span>
          </button>
          
          <button 
            onClick={() => navigateTo(ViewState.MY_BUSINESS)}
            className={`w-full flex items-center gap-3 lg:gap-4 p-3 lg:p-4 transition-all duration-200 border-l-2 ${currentView === ViewState.MY_BUSINESS ? 'border-orange-600 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white' : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-50 dark:hover:bg-zinc-900'}`}
          >
            <Briefcase className="w-5 h-5 flex-shrink-0" />
            <span className="font-medium uppercase tracking-wide text-sm">My Business</span>
          </button>

          <button 
            onClick={() => navigateTo(ViewState.SAVE_POINTS)}
            className={`w-full flex items-center gap-3 lg:gap-4 p-3 lg:p-4 transition-all duration-200 border-l-2 ${currentView === ViewState.SAVE_POINTS ? 'border-orange-600 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white' : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-50 dark:hover:bg-zinc-900'}`}
          >
            <HardDrive className="w-5 h-5 flex-shrink-0" />
            <span className="font-medium uppercase tracking-wide text-sm">Save Points</span>
          </button>

          <button 
            onClick={() => navigateTo(ViewState.SETTINGS)}
            className={`w-full flex items-center gap-3 lg:gap-4 p-3 lg:p-4 transition-all duration-200 border-l-2 ${currentView === ViewState.SETTINGS ? 'border-orange-600 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white' : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-50 dark:hover:bg-zinc-900'}`}
          >
            <Settings className="w-5 h-5 flex-shrink-0" />
            <span className="font-medium uppercase tracking-wide text-sm">Settings</span>
          </button>
        </nav>

        {/* Public Booking Actions */}
        <div className="p-4 lg:p-6 border-t border-zinc-200 dark:border-zinc-800 space-y-2 lg:space-y-3">
             <button 
                onClick={handleOpenBookingPage}
                className="w-full flex items-center justify-center lg:justify-start gap-3 p-3 bg-orange-600 text-black hover:bg-white transition-colors uppercase font-bold text-xs tracking-widest shadow-lg"
             >
                <Globe className="w-4 h-4 flex-shrink-0" />
                <span>Order Page</span>
            </button>
        </div>
      </aside>


      {/* Mobile Logo Button (Top Left) */}
      <button
        onClick={() => navigateTo(ViewState.DASHBOARD)}
        className="lg:hidden fixed top-4 left-4 z-30 w-10 h-10 flex items-center justify-center hover:opacity-80 transition-opacity bg-orange-600 rounded-sm"
      >
        <HaloLogo size={32} />
      </button>

      {/* Main Content Area */}
      <main className="flex-1 lg:ml-72 bg-zinc-50 dark:bg-black min-h-screen relative overflow-auto transition-colors duration-300 pt-16 lg:pt-0 pb-20 lg:pb-0">
         {/* Background accent element */}
         <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-orange-600/5 blur-[150px] pointer-events-none"></div>
         
         {/* Top Right Actions */}
         <div className="fixed lg:absolute top-4 right-4 z-30">
           {isAuthenticated ? (
             <div className="flex items-center gap-3">
               {businessProfile.email && businessProfile.email !== 'demo@halo.app' && (
                 <span className="hidden md:block text-sm text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">
                   {businessProfile.email}
                 </span>
               )}
               <button
                 onClick={() => setShowOnboarding(true)}
                 className="flex items-center gap-2 px-3 lg:px-4 py-2 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors uppercase text-xs font-bold tracking-widest border border-zinc-200 dark:border-zinc-700"
                 title="Tutorial"
               >
                 <BookOpen className="w-4 h-4 flex-shrink-0" />
                 <span className="hidden sm:inline">Tutorial</span>
               </button>
               <button
                 onClick={handleLogout}
                 className="flex items-center gap-2 px-3 lg:px-4 py-2 bg-zinc-900 dark:bg-zinc-800 text-white hover:bg-zinc-800 dark:hover:bg-zinc-700 transition-colors uppercase text-xs font-bold tracking-widest border border-zinc-700"
               >
                 <LogOut className="w-4 h-4 flex-shrink-0" />
                 <span className="hidden sm:inline">Sign Out</span>
               </button>
             </div>
           ) : isDemoMode ? (
             <div className="flex items-center gap-2">
               <span className="hidden md:block text-sm text-orange-500 uppercase tracking-wide font-bold">Demo Mode</span>
               <button
                 onClick={() => setShowOnboarding(true)}
                 className="flex items-center gap-2 px-3 lg:px-4 py-2 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors uppercase text-xs font-bold tracking-widest border border-zinc-200 dark:border-zinc-700"
                 title="Tutorial"
               >
                 <BookOpen className="w-4 h-4 flex-shrink-0" />
                 <span className="hidden sm:inline">Tutorial</span>
               </button>
               <button
                 onClick={exitDemoMode}
                 className="flex items-center gap-2 px-3 lg:px-4 py-2 bg-zinc-900 dark:bg-zinc-800 text-white hover:bg-zinc-800 dark:hover:bg-zinc-700 transition-colors uppercase text-xs font-bold tracking-widest border border-zinc-700"
               >
                 <XIcon className="w-4 h-4 flex-shrink-0" />
                 <span className="hidden sm:inline">Exit Demo</span>
               </button>
             </div>
           ) : (
             <div className="flex items-center gap-2">
               <button
                 onClick={loadDemoData}
                 className="flex items-center gap-2 px-3 lg:px-4 py-2 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors uppercase text-xs font-bold tracking-widest border border-zinc-200 dark:border-zinc-700"
               >
                 <Play className="w-4 h-4 flex-shrink-0" />
                 <span className="hidden sm:inline">Try Demo</span>
               </button>
               <button
                 onClick={() => setShowLoginModal(true)}
                 className="flex items-center gap-2 px-3 lg:px-4 py-2 bg-orange-600 text-black hover:bg-white transition-colors uppercase text-xs font-bold tracking-widest shadow-lg"
               >
                 <LogIn className="w-4 h-4 flex-shrink-0" />
                 <span className="hidden sm:inline">Sign In</span>
               </button>
             </div>
           )}
         </div>

        <div className="p-4 lg:p-8">
          {renderContent()}
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 bg-white dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-800 z-40 flex items-center justify-around px-1 py-2 safe-area-inset-bottom">
        <button
          onClick={() => navigateTo(ViewState.DASHBOARD)}
          className={`flex flex-col items-center justify-center gap-1 p-1.5 min-w-[48px] transition-colors ${
            currentView === ViewState.DASHBOARD 
              ? 'text-orange-600 dark:text-orange-500' 
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <LayoutDashboard className="w-5 h-5" />
          <span className="text-[10px] font-bold uppercase tracking-wider">Home</span>
        </button>
        
        <button
          onClick={() => { setSelectedClient(null); navigateTo(ViewState.CLIENTS); }}
          className={`flex flex-col items-center justify-center gap-1 p-1.5 min-w-[48px] transition-colors ${
            currentView === ViewState.CLIENTS 
              ? 'text-orange-600 dark:text-orange-500' 
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Users className="w-5 h-5" />
          <span className="text-[10px] font-bold uppercase tracking-wider">Clients</span>
        </button>

        <button
          onClick={() => navigateTo(ViewState.CALENDAR)}
          className={`flex flex-col items-center justify-center gap-1 p-1.5 min-w-[48px] transition-colors ${
            currentView === ViewState.CALENDAR 
              ? 'text-orange-600 dark:text-orange-500' 
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <CalendarIcon className="w-5 h-5" />
          <span className="text-[10px] font-bold uppercase tracking-wider">Cal</span>
        </button>

        <button
          onClick={() => navigateTo(ViewState.MY_BUSINESS)}
          className={`flex flex-col items-center justify-center gap-1 p-1.5 min-w-[48px] transition-colors ${
            currentView === ViewState.MY_BUSINESS 
              ? 'text-orange-600 dark:text-orange-500' 
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Briefcase className="w-5 h-5" />
          <span className="text-[10px] font-bold uppercase tracking-wider">Biz</span>
        </button>

        <button
          onClick={() => navigateTo(ViewState.SAVE_POINTS)}
          className={`flex flex-col items-center justify-center gap-1 p-2 min-w-[48px] transition-colors ${
            currentView === ViewState.SAVE_POINTS 
              ? 'text-orange-600 dark:text-orange-500' 
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <HardDrive className="w-5 h-5" />
          <span className="text-[10px] font-bold uppercase tracking-wider">Saves</span>
        </button>

        <button
          onClick={() => navigateTo(ViewState.SETTINGS)}
          className={`flex flex-col items-center justify-center gap-1 p-2 min-w-[48px] transition-colors ${
            currentView === ViewState.SETTINGS 
              ? 'text-orange-600 dark:text-orange-500' 
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Settings className="w-5 h-5" />
          <span className="text-[10px] font-bold uppercase tracking-wider">Settings</span>
        </button>
      </nav>

      {/* Floating AI Chat Button - Always visible, even when editing calendar */}
      {!isChatOpen && (
          <button 
            onClick={() => setIsChatOpen(true)}
            className="fixed bottom-20 lg:bottom-8 right-4 lg:right-8 z-[60] w-12 h-12 lg:w-14 lg:h-14 bg-orange-600 hover:bg-white text-black transition-all duration-300 shadow-[0_0_20px_rgba(234,88,12,0.4)] flex items-center justify-center rounded-full group"
          >
            <Sparkles className="w-5 h-5 lg:w-6 lg:h-6 group-hover:rotate-12 transition-transform" />
          </button>
      )}

      {/* AI Chat Panel */}
      <AIChatPanel 
        isOpen={isChatOpen} 
        onClose={() => setIsChatOpen(false)} 
        business={businessProfile}
        clients={clients}
        appointments={appointments}
        bonusEntries={bonusEntries}
        expenses={expenses}
        onAddClient={handleAddClient}
        onAddAppointment={handleAddAppointment}
      />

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