import React, { useState } from 'react';
import { Plus, Timer } from 'lucide-react';
import { formatMoney } from '../constants';
import type { MyFirm } from '../shared/firm';
import type { BusinessProfile, TaskType } from '../types';
import { TaskTypeForm } from './TaskForms';

/** What the owner clocks time on, and how the minutes are counted. */
const TaskSettings: React.FC<{ business: BusinessProfile; firm: MyFirm | null; onUpdate: (profile: BusinessProfile) => void }> = ({ business, firm, onUpdate }) => {
  const [open, setOpen] = useState<TaskType | 'new' | null>(null);
  const types = business.taskTypes ?? [];
  const store = (taskTypes: TaskType[]) => { onUpdate({ ...business, taskTypes }); setOpen(null); };
  return (
    <section id="task-rates" aria-labelledby="task-rates-title" className="mb-12">
      <div className="flex justify-between items-center gap-4 mb-4">
        <h2 id="task-rates-title" className="text-xl font-bold text-zinc-900 dark:text-white uppercase tracking-wide flex items-center gap-2"><Timer className="w-5 h-5 text-orange-700 dark:text-orange-600" /> Task rates</h2>
        <button type="button" onClick={() => setOpen('new')} className="btn btn-quiet btn-small"><Plus className="w-5 h-5" />Add task</button>
      </div>
      {firm && <p className="note mb-4">For your personal tasks. {firm.name}'s tasks and rates are on the Firm page.</p>}
      <div className="group-list text-ink">
        {types.map((t) => (
          <div key={t.id} className="flex items-center justify-between gap-4 min-h-[64px] px-4 py-2.5">
            <div className="min-w-0"><p className="font-semibold break-words">{t.name}</p><p className="note tabular-nums">{formatMoney(t.rate)} an hour</p></div>
            <button type="button" aria-label={`Edit ${t.name}`} onClick={() => setOpen(t)} className="btn btn-quiet btn-small">Edit</button>
          </div>
        ))}
        {!types.length && <p className="text-dim px-4 py-5">Add the tasks you're paid by the hour for, then start the clock on Today.</p>}
        <label className="flex items-center justify-between gap-4 min-h-[64px] px-4 py-3 cursor-pointer">
          <span className="min-w-0"><span id="round-up" className="block font-semibold">Round up to 6 minutes</span><span id="round-up-note" className="note block">50 minutes is paid as 54. Counts for tasks you start from now on.</span></span>
          <input type="checkbox" role="switch" aria-labelledby="round-up" aria-describedby="round-up-note" className="switch" checked={!!business.roundUpTasks} onChange={(e) => onUpdate({ ...business, roundUpTasks: e.target.checked })} />
        </label>
      </div>
      {open && (
        <TaskTypeForm
          type={open === 'new' ? undefined : open} types={types} onClose={() => setOpen(null)}
          onSave={(t) => store(types.some((x) => x.id === t.id) ? types.map((x) => (x.id === t.id ? t : x)) : [...types, t])}
          onRemove={(id) => store(types.filter((x) => x.id !== id))}
        />
      )}
    </section>
  );
};

export default TaskSettings;
