/** The report an owner downloads and opens in Excel. */
import { formatMoney } from '../constants.js';
import { appointmentPrice, earnings, type EarningsInput } from './money.js';
import { durationText, isRunning, minutesWorked, taskPay } from './tasks.js';

/** Customers type some of these names, so none may be read as a formula or split into columns. */
function cell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
const side = (x: { personal?: boolean }) => (x.personal ? 'Personal' : 'Business');

export function financialReport(input: EarningsInput): string {
  const { business, appointments, bonusEntries, expenses, timeEntries } = input;
  const totals = earnings(input);
  const row = (type: string, date: string, what: string, category: string, whose: string, amount: number) => ({ date, line: [type, date, cell(what), cell(category), whose, amount.toFixed(2)].join(',') });
  const rows = [
    ...appointments.filter((a) => a.status === 'COMPLETED').map((a) => row('Income', a.date, `Client: ${a.clientName}`, business.services.find((s) => s.id === a.serviceId)?.name || 'Service', 'Business', appointmentPrice(a, business.services))),
    ...timeEntries.filter((t) => !isRunning(t)).map((t) => row('Task', t.date, `${[t.task, t.client, durationText(minutesWorked(t))].filter(Boolean).join(', ')} at ${formatMoney(t.rate)}/hour`, 'Task', side(t), taskPay(t))),
    ...bonusEntries.map((b) => row('Bonus', b.date, b.description, 'Bonus Income', 'Business', b.amount)),
    ...expenses.map((e) => row('Expense', e.date, e.name, e.category, side(e), -e.amount)),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const summary = ([['Gross Revenue', totals.gross], ['Total Expenses', -totals.expenses], ['Estimated Tax', -totals.tax], ['Net Earnings', totals.net]] as const)
    .map(([name, amount]) => `${name},,,,,${amount.toFixed(2)}`);
  return ['FINANCIAL SUMMARY,,,,,', ...summary, ',,,,,', 'TRANSACTION DETAILS,,,,,', 'Type,Date,Description,Category/Service,Business or personal,Amount', ...rows.map((r) => r.line)].join('\n');
}
