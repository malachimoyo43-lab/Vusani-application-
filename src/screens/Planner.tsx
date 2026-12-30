import React, { useState } from 'react';
import {
  Bell,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  List,
  Plus,
  RotateCcw,
  Target,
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
import { useTheme } from '../context/ThemeContext.tsx';
import { getTalkMode } from '../lib/talkMode.ts';
import {
  Card,
  EmptyState,
  GhostButton,
  Input,
  PrimaryButton,
  ScreenHeader,
  ToolChipItem,
  ToolChips,
  ToolPanel,
} from '../components/DesignSystem.tsx';
import { NumberCountUp, ScrollReveal } from '../components/MotionPrimitives.tsx';

const TYPE_CHIPS: Array<ToolChipItem<PlannerItemType>> = [
  { id: 'Task', label: 'Task', icon: CheckSquare },
  { id: 'Appointment', label: 'Appointment', icon: Calendar },
  { id: 'Reminder', label: 'Reminder', icon: Bell },
  { id: 'Goal', label: 'Goal', icon: Target },
];

type DateFilter = 'today' | 'upcoming' | 'all';
const FILTER_CHIPS: Array<ToolChipItem<DateFilter>> = [
  { id: 'today', label: 'Today', icon: Clock },
  { id: 'upcoming', label: 'Upcoming', icon: Calendar },
  { id: 'all', label: 'All', icon: List },
];

export const PlannerScreen: React.FC = () => {
  const { notify } = useAuth();
  const { theme: c, isDark } = useTheme();
  const [items, setItems] = useState<PlannerItem[]>(() => getPlannerItems());
  const [filterDate, setFilterDate] = useState<DateFilter>('today');
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('09:00');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [type, setType] = useState<PlannerItemType>('Task');
  const [notes, setNotes] = useState('');
  const [celebration, setCelebration] = useState<string | null>(null);

  const talkMode = getTalkMode();
  const todayStr = new Date().toISOString().slice(0, 10);
  const subtleBorder = isDark ? c.line : '#E8EDE9';

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const res = addPlannerItem({ title, time, date, type, notes });
    setItems(res.items);
    setTitle('');
    setNotes('');
    notify(
      talkMode === 'friend'
        ? `Added "${res.created.title}". Reminder set 30 minutes before.`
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
    notify('Moved to today.', 'success');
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
    <div className="space-y-4">
      <ScreenHeader
        title="My Day"
        subtitle={`${todayDone} of ${todayAll.length} completed today`}
        action={
          <GhostButton compact onClick={handleTestReminder}>
            <Bell className="w-4 h-4" />
            <span className="hidden sm:inline">Test Reminder</span>
          </GhostButton>
        }
      />

      {celebration && (
        <Card
          style={{
            borderColor: `${c.primary}55`,
            backgroundColor: `${c.primary}12`,
          }}
        >
          <p className="text-[14px] font-semibold" style={{ color: c.primary }}>
            {celebration}
          </p>
        </Card>
      )}

      {missedItems.length > 0 && (
        <Card className="space-y-3" style={{ borderColor: '#D9770644' }}>
          <p className="text-[13px] font-semibold" style={{ color: '#B45309' }}>
            {talkMode === 'friend'
              ? `Missed ${missedItems.length} item(s) earlier — move them to today when ready.`
              : `${missedItems.length} overdue schedule item(s)`}
          </p>
          <div className="space-y-2">
            {missedItems.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 rounded-[14px] px-3.5 py-2.5 border"
                style={{ borderColor: subtleBorder }}
              >
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold truncate" style={{ color: c.text }}>
                    {m.title}
                  </p>
                  <p className="text-[12px]" style={{ color: c.grey }}>
                    {m.date} · {m.time}
                  </p>
                </div>
                <GhostButton compact onClick={() => handleReschedule(m.id)}>
                  <RotateCcw className="w-3.5 h-3.5" />
                  Move to Today
                </GhostButton>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="flex items-center gap-8 py-3 border-y" style={{ borderColor: subtleBorder }}>
        <div>
          <p className="text-[12px] font-medium" style={{ color: c.grey }}>Today</p>
          <p className="text-[20px] font-semibold font-mono-num tracking-[-0.02em]" style={{ color: c.text }}>
            <NumberCountUp value={todayAll.length} />
          </p>
        </div>
        <div>
          <p className="text-[12px] font-medium" style={{ color: c.grey }}>Completed</p>
          <p className="text-[20px] font-semibold font-mono-num tracking-[-0.02em]" style={{ color: c.primary }}>
            <NumberCountUp value={todayDone} />
          </p>
        </div>
        <div>
          <p className="text-[12px] font-medium" style={{ color: c.grey }}>Overdue</p>
          <p className="text-[20px] font-semibold font-mono-num tracking-[-0.02em]" style={{ color: missedItems.length > 0 ? '#B45309' : c.text }}>
            <NumberCountUp value={missedItems.length} />
          </p>
        </div>
      </div>

      <ScrollReveal>
      <div className="grid lg:grid-cols-12 gap-4">
        {/* Add Form */}
        <Card className="lg:col-span-5 h-fit">
          <form onSubmit={handleAdd} className="space-y-3">
            <h2 className="text-[16px] font-semibold" style={{ color: c.text }}>
              Add to My Day
            </h2>

            <div>
              <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                Title
              </label>
              <Input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Restock tomatoes / Pay Mukando"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Date
                </label>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Time
                </label>
                <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </div>
            </div>

            <div>
              <label className="text-[12px] font-medium block mb-1.5" style={{ color: c.grey }}>
                Type
              </label>
              <ToolChips items={TYPE_CHIPS} value={type} onChange={setType} ariaLabel="Schedule item type" />
            </div>

            <div>
              <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                Notes (optional)
              </label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Address, phone number, or quick reminder..."
              />
            </div>

            <PrimaryButton type="submit" fullWidth>
              <Plus className="w-4 h-4" />
              Save to My Day
            </PrimaryButton>
          </form>
        </Card>

        {/* Task List */}
        <Card className="lg:col-span-7 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-[16px] font-semibold flex items-center gap-2" style={{ color: c.text }}>
              <Calendar className="w-4 h-4" style={{ color: c.primary }} />
              Schedule
            </h2>
          </div>

          <ToolChips items={FILTER_CHIPS} value={filterDate} onChange={setFilterDate} ariaLabel="Filter schedule" />

          <ToolPanel panelKey={filterDate}>
            {filtered.length === 0 ? (
              <EmptyState
                icon={Calendar}
                title="Nothing listed here yet"
                description="Add a task, appointment, or goal to plan your day."
              />
            ) : (
              <div className="space-y-3">
                {filtered.map((item) => (
                  <div
                    key={item.id}
                    className={`flex items-start justify-between gap-3 p-4 rounded-[16px] border transition-opacity duration-200 ${
                      item.done ? 'opacity-65' : ''
                    }`}
                    style={{ borderColor: subtleBorder }}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggle(item.id)}
                      className="flex items-start gap-3 text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <CheckCircle2
                        className="w-5 h-5 mt-0.5 shrink-0"
                        style={{ color: item.done ? c.primary : c.grey }}
                      />
                      <div className="min-w-0">
                        <p
                          className={`text-[14px] font-semibold ${item.done ? 'line-through' : ''}`}
                          style={{ color: c.text }}
                        >
                          {item.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px]" style={{ color: c.grey }}>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {item.date} at {item.time}
                          </span>
                          <span
                            className="px-2 py-0.5 rounded-full font-medium"
                            style={{ backgroundColor: `${c.primary}18`, color: c.primary }}
                          >
                            {item.type}
                          </span>
                        </div>
                        {item.notes && (
                          <p className="text-[12px] mt-1.5" style={{ color: c.grey }}>
                            {item.notes}
                          </p>
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      aria-label="Delete schedule item"
                      className="p-2 rounded-xl text-red-600/80 hover:bg-red-500/10 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </ToolPanel>
        </Card>
      </div>
      </ScrollReveal>
    </div>
  );
};
