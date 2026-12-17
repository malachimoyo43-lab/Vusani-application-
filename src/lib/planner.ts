import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { readJson, writeJson } from './offlineStore.ts';
import { getSettings } from './settings.ts';
import { getTalkMode } from './talkMode.ts';

export const PLANNER_KEY = 'vusani_planner';

export type PlannerItemType = 'Task' | 'Appointment' | 'Reminder' | 'Goal';

export interface PlannerItem {
  id: string;
  title: string;
  time: string; // HH:mm
  date: string; // YYYY-MM-DD
  type: PlannerItemType;
  done: boolean;
  notes?: string;
  createdAt: string;
}

function getTodayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function getPlannerItems(): PlannerItem[] {
  const list = readJson<PlannerItem[] | null>(PLANNER_KEY, null);
  if (Array.isArray(list)) return list;
  const today = getTodayIso();
  const starter: PlannerItem[] = [
    {
      id: 'plan-starter-1',
      title: 'Post morning prices on WhatsApp Status',
      time: '08:00',
      date: today,
      type: 'Task',
      done: false,
      notes: 'Include clear USD & ZiG prices + EcoCash info',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'plan-starter-2',
      title: 'Count cash box & log today’s sales in Vusani',
      time: '17:30',
      date: today,
      type: 'Reminder',
      done: false,
      notes: 'Keep restock cash separate from profit',
      createdAt: new Date().toISOString(),
    },
  ];
  writeJson(PLANNER_KEY, starter);
  return starter;
}

export function savePlannerItems(items: PlannerItem[]): PlannerItem[] {
  writeJson(PLANNER_KEY, items);
  return items;
}

export function addPlannerItem(input: {
  title: string;
  time: string;
  date: string;
  type: PlannerItemType;
  notes?: string;
}): { items: PlannerItem[]; created: PlannerItem } {
  const created: PlannerItem = {
    id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: input.title.trim(),
    time: input.time || '09:00',
    date: input.date || getTodayIso(),
    type: input.type || 'Task',
    done: false,
    notes: input.notes?.trim() || '',
    createdAt: new Date().toISOString(),
  };
  const next = [created, ...getPlannerItems()];
  savePlannerItems(next);
  schedulePlannerItemReminders(created).catch(() => {});
  return { items: next, created };
}

export function togglePlannerItemDone(id: string): {
  items: PlannerItem[];
  toggled?: PlannerItem;
  celebrationMessage?: string;
} {
  const current = getPlannerItems();
  let toggled: PlannerItem | undefined;
  const next = current.map((item) => {
    if (item.id !== id) return item;
    toggled = { ...item, done: !item.done };
    return toggled;
  });
  savePlannerItems(next);

  if (toggled?.done) {
    const today = getTodayIso();
    const todayList = next.filter((i) => i.date === today);
    const doneCount = todayList.filter((i) => i.done).length;
    const leftCount = Math.max(0, todayList.length - doneCount);
    const mode = getTalkMode();
    const celebrationMessage =
      mode === 'friend'
        ? leftCount === 0
          ? `✅ Boom! All ${doneCount} done for today — sharp sharp!`
          : `✅ Done! ${doneCount} down, ${leftCount} to go — you're moving!`
        : `Completed (${doneCount} of ${todayList.length} tasks finished today).`;
    return { items: next, toggled, celebrationMessage };
  }

  return { items: next, toggled };
}

export function deletePlannerItem(id: string): PlannerItem[] {
  const next = getPlannerItems().filter((i) => i.id !== id);
  savePlannerItems(next);
  return next;
}

export function rescheduleMissedToToday(id: string): PlannerItem[] {
  const today = getTodayIso();
  const next = getPlannerItems().map((i) => (i.id === id ? { ...i, date: today } : i));
  savePlannerItems(next);
  return next;
}

export async function schedulePlannerItemReminders(item: PlannerItem): Promise<void> {
  const settings = getSettings();
  if (!settings.plannerReminderEnabled) return;

  const target = new Date(`${item.date}T${item.time || '09:00'}:00`);
  if (Number.isNaN(target.getTime())) return;

  const thirtyBefore = new Date(target.getTime() - 30 * 60000);
  const oneHourAfter = new Date(target.getTime() + 60 * 60000);
  const now = Date.now();
  const baseId = Math.abs(item.id.split('').reduce((a, c) => a + c.charCodeAt(0), 0) * 10) % 90000;

  if (Capacitor.isNativePlatform()) {
    try {
      const perms = await LocalNotifications.checkPermissions();
      if (perms.display !== 'granted') return;
      const batch: any[] = [];
      if (thirtyBefore.getTime() > now) {
        batch.push({
          id: baseId + 1,
          title: `⏰ 30 mins until: ${item.title}`,
          body: `Friendly nudge from Vusani: get ready for "${item.title}" at ${item.time}.`,
          schedule: { at: thirtyBefore },
        });
      }
      if (target.getTime() > now) {
        batch.push({
          id: baseId + 2,
          title: `📌 Time for: ${item.title}`,
          body: `It's ${item.time}! Open Vusani My Day when you finish.`,
          schedule: { at: target },
        });
      }
      if (oneHourAfter.getTime() > now) {
        batch.push({
          id: baseId + 3,
          title: `Did you finish "${item.title}"?`,
          body: `Tap to mark Done or move it to tomorrow — no stress!`,
          schedule: { at: oneHourAfter },
        });
      }
      if (batch.length > 0) {
        await LocalNotifications.schedule({ notifications: batch });
      }
    } catch {
      // ignore
    }
  }
}

export async function scheduleDailyFriendNotifications(): Promise<void> {
  const settings = getSettings();
  if (!Capacitor.isNativePlatform()) return;
  try {
    const perms = await LocalNotifications.checkPermissions();
    if (perms.display !== 'granted') return;

    const batch: any[] = [];
    if (settings.morningGreetingEnabled) {
      const [h, m] = (settings.morningTime || '07:00').split(':').map(Number);
      const morning = new Date();
      morning.setHours(Number.isFinite(h) ? h : 7, Number.isFinite(m) ? m : 0, 0, 0);
      if (morning.getTime() <= Date.now()) morning.setDate(morning.getDate() + 1);
      batch.push({
        id: 7101,
        title: '☀️ Mhoro! Your Vusani morning plan',
        body: 'Tap to see today’s quick business tip and your My Day tasks.',
        schedule: { at: morning, repeats: true, every: 'day' },
      });
    }
    if (settings.eveningCheckInEnabled) {
      const evening = new Date();
      evening.setHours(19, 0, 0, 0);
      if (evening.getTime() <= Date.now()) evening.setDate(evening.getDate() + 1);
      batch.push({
        id: 7102,
        title: '🌙 How was business today?',
        body: 'Take 20 seconds to log today’s sales in Vusani.',
        schedule: { at: evening, repeats: true, every: 'day' },
      });
    }
    if (batch.length > 0) {
      await LocalNotifications.schedule({ notifications: batch });
    }
  } catch {
    // ignore
  }
}

export async function sendTestFriendNotification(): Promise<{ sent: boolean; message: string }> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await LocalNotifications.requestPermissions();
      if (res.display !== 'granted') {
        return { sent: false, message: 'Notification permission denied — enable it in Android Settings.' };
      }
      await LocalNotifications.schedule({
        notifications: [
          {
            id: 9999,
            title: '🦅 Mhoro from Vusani!',
            body: 'Notifications work offline! Your reminders and streak alerts are ready.',
            schedule: { at: new Date(Date.now() + 1500) },
          },
        ],
      });
      return { sent: true, message: 'Test notification scheduled for 1.5 seconds!' };
    } catch {
      return { sent: false, message: 'Could not schedule native notification.' };
    }
  }
  if (typeof Notification !== 'undefined') {
    const p = await Notification.requestPermission();
    if (p === 'granted') {
      new Notification('🦅 Mhoro from Vusani!', {
        body: 'Notifications are active! Reminders & streak alerts are ready.',
      });
      return { sent: true, message: 'Test browser notification sent!' };
    }
  }
  return { sent: true, message: 'In-app test reminder fired: "Mhoro! Vusani reminders are active."' };
}
