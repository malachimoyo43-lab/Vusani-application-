import React, { useState } from 'react';
import {
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  addPlannerItem,
  deletePlannerItem,
  getPlannerItems,
  PlannerItem,
  PlannerItemType,
  rescheduleMissedToToday,
  sendTestFriendNotification,
  togglePlannerItemDone,
} from '../lib/planner.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { getTalkMode } from '../lib/talkMode.ts';

const TYPES: PlannerItemType[] = ['Task', 'Appointment', 'Reminder', 'Goal'];

export const PlannerScreen: React.FC = () => {
  const { notify } = useAuth();
  const [items, setItems] = useState<PlannerItem[]>(() => getPlannerItems());
  const [filterDate, setFilterDate] = useState<'today' | 'upcoming' | 'all'>('today');
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('09:00');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [type, setType] = useState<PlannerItemType>('Task');
  const [notes, setNotes] = useState('');
  const [celebration, setCelebration] = useState<string | null>(null);

  const talkMode = getTalkMode();
  const todayStr = new Date().toISOString().slice(0, 10);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const res = addPlannerItem({ title, time, date, type, notes });
    setItems(res.items);
    setTitle('');
    setNotes('');
    notify(
      talkMode === 'friend'
        ? `Added "${res.created.title}"! I'll remind you 30 mins before.`
        : `Scheduled "${res.created.title}" for ${res.created.date} at ${res.created.time}.`,
      'success'
    );
  };

  const handleToggle = (id: string) => {
    const res = togglePlannerItemDone(id);
    setItems(res.items);
    if (res.celebrationMessage) {
      setCelebration(res.celebrationMessage);
      setTimeout(() => setCelebration(null), 4000);
    }
  };

  const handleDelete = (id: string) => {
    setItems(deletePlannerItem(id));
    notify('Removed from My Day.', 'info');
  };

  const handleReschedule = (id: string) => {
    setItems(rescheduleMissedToToday(id));
    notify('Moved to Today — no stress, keep moving!', 'success');
  };

  const handleTestReminder = async () => {
    const res = await sendTestFriendNotification();
    notify(res.message, res.sent ? 'success' : 'info');
  };

  const missedItems = items.filter((i) => !i.done && i.date < todayStr);
  const filtered = items
    .filter((i) => {
      if (filterDate === 'today') return i.date === todayStr;
      if (filterDate === 'upcoming') return i.date > todayStr;
      return true;
    })
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));

  const todayAll = items.filter((i) => i.date === todayStr);
  const todayDone = todayAll.filter((i) => i.done).length;

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="rounded-3xl bg-[#092A1A] text-[#F7F7F0] p-6 border border-[#0F5F2F] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#B7F36B]">MY DAY · PERSONAL PLANNER</p>
          <h1 className="font-display text-2xl font-bold mt-1">
            {talkMode === 'friend' ? "Today's Hustle Plan" : 'Daily Operations & Schedule'}
          </h1>
          <p className="text-xs text-white/75 mt-1">
            {todayDone} of {todayAll.length} done today · Offline reminders ready
          </p>
        </div>
        <button
          type="button"
          onClick={handleTestReminder}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold shrink-0"
        >
          <Bell className="w-4 h-4" />
          Test Reminder
        </button>
      </div>

      {celebration && (
        <div className="rounded-2xl bg-[#0F5F2F] text-[#B7F36B] px-5 py-3.5 text-sm font-bold shadow-md">
          {celebration}
        </div>
      )}

      {/* Missed tasks friendly reschedule */}
      {missedItems.length > 0 && (
        <div className="rounded-3xl border border-amber-500/30 bg-amber-50 dark:bg-amber-950/20 p-5 space-y-3">
          <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
            {talkMode === 'friend'
              ? `Missed ${missedItems.length} item(s) earlier — want to move them to today? No stress!`
              : `${missedItems.length} overdue schedule item(s)`}
          </p>
          <div className="space-y-2">
            {missedItems.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 rounded-2xl bg-white dark:bg-[#171C19] px-4 py-2.5 border border-black/10 dark:border-white/10"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold truncate">{m.title}</p>
                  <p className="text-[11px] opacity-60">
                    {m.date} · {m.time}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleReschedule(m.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  Move to Today
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Add Form */}
        <form
          onSubmit={handleAdd}
          className="lg:col-span-5 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4 h-fit"
        >
          <h2 className="font-display text-lg font-bold">Add to My Day</h2>
          <div>
            <label className="text-xs font-semibold opacity-75">Title</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Restock tomatoes at Mbare / Pay Mukando"
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2.5 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold opacity-75">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-semibold opacity-75">Time</label>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold opacity-75">Type</label>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setType(t)}
                  className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    type === t
                      ? 'bg-[#0F5F2F] text-white border-[#0F5F2F]'
                      : 'border-black/15 dark:border-white/15 opacity-75'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold opacity-75">Notes (optional)</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Address, EcoCash number, or quick reminder..."
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            className="w-full py-3 rounded-2xl bg-[#0F5F2F] hover:bg-[#092A1A] text-white text-sm font-bold inline-flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" />
            Save to My Day
          </button>
        </form>

        {/* Task List */}
        <div className="lg:col-span-7 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
              Schedule
            </h2>
            <div className="flex gap-1.5 p-1 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] text-xs">
              {(['today', 'upcoming', 'all'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilterDate(tab)}
                  className={`px-3 py-1.5 rounded-lg font-semibold capitalize ${
                    filterDate === tab ? 'bg-white dark:bg-[#171C19] shadow-sm text-[#0F5F2F] dark:text-[#B7F36B]' : 'opacity-65'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="py-12 text-center rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] border border-dashed border-black/15 dark:border-white/15">
              <p className="text-sm font-semibold">Nothing listed here yet</p>
              <p className="text-xs opacity-65 mt-1">
                Add a task, appointment, or business goal on the left!
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-start justify-between gap-3 p-4 rounded-2xl border transition-colors ${
                    item.done
                      ? 'bg-[#F7F7F0]/60 dark:bg-[#0D1310]/60 border-black/5 dark:border-white/5 opacity-75'
                      : 'bg-[#F7F7F0] dark:bg-[#0D1310] border-black/10 dark:border-white/10'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggle(item.id)}
                    className="flex items-start gap-3 text-left flex-1 min-w-0"
                  >
                    <CheckCircle2
                      className={`w-5 h-5 mt-0.5 shrink-0 ${
                        item.done ? 'text-[#0F5F2F] dark:text-[#B7F36B]' : 'text-black/25 dark:text-white/25'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className={`text-sm font-semibold ${item.done ? 'line-through' : ''}`}>
                        {item.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] opacity-70">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {item.date} at {item.time}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/15 text-[#0F5F2F] dark:text-[#B7F36B] font-semibold">
                          {item.type}
                        </span>
                      </div>
                      {item.notes && <p className="text-xs opacity-75 mt-1.5">{item.notes}</p>}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    aria-label="Delete schedule item"
                    className="p-2 rounded-xl text-red-600/70 hover:bg-red-500/10 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
