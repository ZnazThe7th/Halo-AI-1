
import React, { useState, useRef, useEffect } from 'react';
import { X, Send, Sparkles, Loader2, AlertTriangle } from 'lucide-react';
import { Appointment, BonusEntry, TimeEntry, Client, Expense, BusinessProfile, AppointmentStatus } from '../types';
import { toLocalDateStr } from '../constants';
import { askAi, type AiMessage } from '../services/apiService';
import { earnings } from '../shared/money';

interface AIChatPanelProps {
  isOpen: boolean;
  onClose: () => void;
  business: BusinessProfile;
  clients: Client[];
  appointments: Appointment[];
  bonusEntries: BonusEntry[];
  timeEntries: TimeEntry[];
  expenses: Expense[];
  onAddClient: (client: Client) => void;
  onAddAppointment: (appt: Appointment) => void;
}

interface ChatMessage {
    id: string;
    role: 'user' | 'assistant' | 'system' | 'tool';
    text: string;
    isError?: boolean;
    toolCallId?: string;
}

const MAX_HISTORY = 40;

const AIChatPanel: React.FC<AIChatPanelProps> = ({ 
  isOpen, 
  onClose, 
  business, 
  clients, 
  appointments, 
  bonusEntries,
  timeEntries,
  expenses,
  onAddClient, 
  onAddAppointment 
}) => {
  const [displayMessages, setDisplayMessages] = useState<ChatMessage[]>([
    { 
      id: '0', 
      role: 'assistant', 
      text: `Hello ${business.ownerName || 'there'}. I am Halo AI. I can analyze your business, add clients, or manage your calendar. How can I help?`
    }
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [aiStatus, setAiStatus] = useState<'connected' | 'error'>('connected');
  const scrollRef = useRef<HTMLDivElement>(null);
  
  // Conversation history, without the business context, which is rebuilt for every question
  const conversationRef = useRef<AiMessage[]>([]);

  const businessContext = (): AiMessage => ({
    role: 'system',
    content: `You are Halo, an AI business assistant for a service business.
Business name: ${business.name || 'Not set'}.
Owner: ${business.ownerName || 'Not set'}.
Services: ${business.services?.map(s => `${s.name} ($${s.price}${s.pricePerPerson ? '/person' : ''})`).join(', ') || 'None configured'}.
Monthly revenue goal: $${business.monthlyRevenueGoal || 0}.
Total clients: ${clients.length}. Total appointments: ${appointments.length}.
Current date: ${toLocalDateStr()}.

You are helpful, professional, and concise. You have access to tools to manage the business.
Always confirm when an action (like adding a client or booking) is done.
Keep responses short and actionable.`
  });

  /** Asks Halo's server, which holds the AI key. */
  const ask = async (): Promise<AiMessage> => {
    // Keep the request small. Start at something the owner said, so a tool result is never separated from its question.
    const recent = conversationRef.current.slice(-MAX_HISTORY);
    const start = Math.max(0, recent.findIndex(m => m.role === 'user'));
    const { data, error } = await askAi([businessContext(), ...recent.slice(start)], { tools: true });
    if (error || !data) throw new Error(error);
    return data.message;
  };

  // Scroll to bottom
  useEffect(() => {
    if (scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [displayMessages, isOpen]);

  // --- Tool Execution Logic ---
  const executeTool = (name: string, args: any): any => {
    switch (name) {
      case 'getFinancialStats': {
        const totals = earnings({ business, appointments, bonusEntries, expenses, timeEntries, today: toLocalDateStr() });
        return {
          grossRevenue: totals.gross,
          revenueThisMonth: totals.month,
          netEarnings: totals.net,
          appointmentsCount: appointments.length,
          completedCount: totals.completedCount,
          finishedTasks: totals.taskCount,
          clientCount: clients.length,
          monthlyGoal: business.monthlyRevenueGoal,
          goalProgress: `${Math.min(100, (totals.month / (business.monthlyRevenueGoal || 1)) * 100).toFixed(1)}%`
        };
      }

      case 'addClient': {
        const { name: clientName, email, phone } = args;
        const newClient: Client = {
          id: Math.random().toString(36).substr(2, 9),
          name: clientName,
          email: email || '',
          phone: phone || '',
          notes: [],
          preferences: 'Added via Halo AI',
          lastVisit: null
        };
        onAddClient(newClient);
        return { success: true, message: `Client ${clientName} added successfully.` };
      }

      case 'bookAppointment': {
        const { clientName, date, time, serviceName } = args;
        const service = business.services.find(s => s.name.toLowerCase().includes(serviceName?.toLowerCase() || '')) || business.services[0];
        if (!service) {
          return { error: 'No services configured. Please add a service in Settings first.' };
        }
        const newAppt: Appointment = {
          id: Math.random().toString(36).substr(2, 9),
          clientId: 'ai-generated',
          clientName: clientName,
          serviceId: service.id,
          date: date,
          time: time,
          status: AppointmentStatus.CONFIRMED
        };
        onAddAppointment(newAppt);
        return { success: true, message: `Booked ${clientName} for ${service.name} at ${time} on ${date}.` };
      }

      default:
        return { error: 'Unknown function' };
    }
  };

  const handleSend = async () => {
    if (!input.trim()) return;
    
    const userText = input;
    setDisplayMessages(prev => [...prev, { id: Date.now().toString(), role: 'user', text: userText }]);
    setInput('');
    setIsLoading(true);

    // Add user message to conversation history
    conversationRef.current.push({ role: 'user', content: userText });

    try {
      let assistantMessage = await ask();

      // Handle tool calls (may be multiple rounds)
      let maxRounds = 5; // Safety limit
      while (assistantMessage.tool_calls && assistantMessage.tool_calls.length > 0 && maxRounds > 0) {
        maxRounds--;
        
        // Add assistant's tool-call message to history
        conversationRef.current.push(assistantMessage);
        
        // Execute each tool call
        for (const toolCall of assistantMessage.tool_calls) {
          const fnName = toolCall.function.name;
          let fnArgs: any = {};
          try {
            fnArgs = JSON.parse(toolCall.function.arguments || '{}');
          } catch (e) {
            console.warn('Failed to parse tool arguments:', toolCall.function.arguments);
          }
          
          const result = executeTool(fnName, fnArgs);
          
          // Add tool response to history
          conversationRef.current.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: JSON.stringify(result)
          });
        }
        
        // Send tool results back to get final response
        assistantMessage = await ask();
      }

      // Display final text response
      const modelText = assistantMessage.content || "Done — I processed that request.";
      
      // Add to conversation history
      conversationRef.current.push({ role: 'assistant', content: modelText });
      
      // Add to display
      setDisplayMessages(prev => [...prev, { id: Date.now().toString(), role: 'assistant', text: modelText }]);

    } catch (error: any) {
      setAiStatus('error');
      setDisplayMessages(prev => [...prev, { id: Date.now().toString(), role: 'assistant', text: error.message, isError: true }]);
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 lg:inset-auto lg:bottom-24 lg:right-8 lg:z-50 lg:w-96 lg:h-[600px] z-50 flex flex-col bg-zinc-50 dark:bg-zinc-950 border-0 lg:border border-zinc-200 dark:border-zinc-800 shadow-2xl lg:rounded-sm overflow-hidden font-sans">
        
        {/* Header */}
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-black flex justify-between items-center">
            <div className="flex items-center gap-3">
                <div className={`w-8 h-8 flex items-center justify-center rounded-sm ${aiStatus === 'connected' ? 'bg-orange-600' : 'bg-zinc-200 dark:bg-zinc-700'}`}>
                    {aiStatus === 'error' ? (
                      <AlertTriangle className="w-4 h-4 text-yellow-800 dark:text-yellow-500" />
                    ) : (
                      <Sparkles className="w-4 h-4 text-black animate-pulse" />
                    )}
                </div>
                <div>
                    <h3 className="text-zinc-900 dark:text-white font-bold text-sm uppercase tracking-wider">Halo AI</h3>
                    <div className="flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${
                          aiStatus === 'connected' ? 'bg-green-500' : 
                          'bg-red-500'
                        }`}></span>
                        <span className="text-[10px] text-zinc-500 font-mono">
                          {aiStatus === 'connected' ? 'Online' : 'Not available'}
                        </span>
                    </div>
                </div>
            </div>
            <button onClick={onClose} className="text-zinc-500 hover:text-zinc-900 dark:hover:text-white transition-colors">
                <X className="w-5 h-5" />
            </button>
        </div>

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4 bg-white dark:bg-zinc-900/50">
            {displayMessages.map((msg) => (
                <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] p-3 text-sm leading-relaxed rounded-sm whitespace-pre-wrap ${
                        msg.role === 'user' 
                        ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-white border border-zinc-300 dark:border-zinc-700' 
                        : msg.isError
                        ? 'bg-red-100 dark:bg-red-950/50 text-red-200 border border-red-300/50 dark:border-red-900/50'
                        : 'bg-orange-600/10 text-zinc-800 dark:text-zinc-200 border border-orange-300/30 dark:border-orange-900/30'
                    }`}>
                        {msg.text}
                    </div>
                </div>
            ))}
            {isLoading && (
                <div className="flex justify-start">
                     <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 rounded-sm flex items-center gap-2">
                        <Loader2 className="w-4 h-4 text-orange-700 dark:text-orange-600 animate-spin" />
                        <span className="text-xs text-zinc-500 uppercase tracking-widest">Thinking...</span>
                     </div>
                </div>
            )}
        </div>

        {/* Input */}
        <div className="p-4 bg-zinc-50 dark:bg-black border-t border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center gap-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-2 rounded-sm focus-within:border-orange-600 transition-colors">
                <input 
                    type="text" 
                    className="flex-1 bg-transparent text-zinc-900 dark:text-white text-sm outline-none px-2 placeholder-zinc-500 dark:placeholder-zinc-600"
                    placeholder="Ask about revenue, add client, or book..."
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSend()}
                    disabled={isLoading}
                />
                <button 
                    onClick={handleSend}
                    disabled={isLoading || !input.trim()}
                    className="p-2 bg-orange-600 hover:bg-white text-black transition-colors rounded-sm disabled:opacity-50"
                >
                    <Send className="w-4 h-4" />
                </button>
            </div>
            <div className="flex justify-center mt-3 gap-3">
                <button onClick={() => setInput("How is my revenue this month?")} className="text-[10px] text-zinc-500 hover:text-orange-700 dark:hover:text-orange-500 uppercase tracking-wide border border-zinc-200 dark:border-zinc-800 px-2 py-1 rounded-sm">Analytics</button>
                <button onClick={() => setInput("Add client John Doe 555-0199")} className="text-[10px] text-zinc-500 hover:text-orange-700 dark:hover:text-orange-500 uppercase tracking-wide border border-zinc-200 dark:border-zinc-800 px-2 py-1 rounded-sm">Add Client</button>
                <button onClick={() => setInput("Book a haircut for tomorrow at 2pm")} className="text-[10px] text-zinc-500 hover:text-orange-700 dark:hover:text-orange-500 uppercase tracking-wide border border-zinc-200 dark:border-zinc-800 px-2 py-1 rounded-sm">Book</button>
            </div>
        </div>
    </div>
  );
};

export default AIChatPanel;
