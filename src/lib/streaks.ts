import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { readJson, writeJson } from './offlineStore.ts';
import { getSettings } from './settings.ts';

export const STREAK_KEY = 'vusani_streak';

export interface StreakState {
  currentStreak: number;
  longestStreak: number;
  lastActiveDate: string; // YYYY-MM-DD
  todayCompleted: boolean;
  totalDaysActive: number;
}

function todayStr(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}

export function getStreakState(): StreakState {
  const raw = readJson<Partial<StreakState>>(STREAK_KEY, {});
  const today = todayStr();
  const yesterday = todayStr(-1);
  const current = typeof raw.currentStreak === 'number' ? raw.currentStreak : 1;
  const last = raw.lastActiveDate || today;

  let effectiveStreak = current;
  if (last !== today && last !== yesterday) {
    effectiveStreak = 1;
  }

  return {
    currentStreak: effectiveStreak,
    longestStreak: Math.max(effectiveStreak, Number(raw.longestStreak || 1)),
    lastActiveDate: last,
    todayCompleted: last === today && Boolean(raw.todayCompleted),
    totalDaysActive: Math.max(1, Number(raw.totalDaysActive || 1)),
  };
}

export function touchStreak(markLessonOrTaskDone = false): {
  state: StreakState;
  justSaved: boolean;
} {
  const prev = readJson<Partial<StreakState>>(STREAK_KEY, {});
  const today = todayStr();
  const yesterday = todayStr(-1);
  const last = prev.lastActiveDate || '';
  let nextStreak = Number(prev.currentStreak || 0);
  let totalDays = Number(prev.totalDaysActive || 0);

  if (!last) {
    nextStreak = 1;
    totalDays = 1;
  } else if (last === today) {
    nextStreak = Math.max(1, nextStreak);
    totalDays = Math.max(1, totalDays);
  } else if (last === yesterday) {
    nextStreak += 1;
    totalDays += 1;
  } else {
    nextStreak = 1;
    totalDays += 1;
  }

  const wasDoneToday = prev.lastActiveDate === today && Boolean(prev.todayCompleted);
  const nextCompleted = markLessonOrTaskDone ? true : wasDoneToday;

  const state: StreakState = {
    currentStreak: nextStreak,
    longestStreak: Math.max(nextStreak, Number(prev.longestStreak || 1)),
    lastActiveDate: today,
    todayCompleted: nextCompleted,
    totalDaysActive: totalDays,
  };
  writeJson(STREAK_KEY, state);
  scheduleDailyStreakNotification(state).catch(() => {});
  return { state, justSaved: markLessonOrTaskDone && !wasDoneToday };
}

export async function scheduleDailyStreakNotification(state?: StreakState): Promise<void> {
  const settings = getSettings();
  if (!settings.streakReminderEnabled) return;
  const current = state || getStreakState();
  if (!Capacitor.isNativePlatform()) return;
  try {
    const perms = await LocalNotifications.checkPermissions();
    if (perms.display !== 'granted') return;

    const tomorrowMorning = new Date();
    tomorrowMorning.setDate(tomorrowMorning.getDate() + 1);
    tomorrowMorning.setHours(8, 0, 0, 0);

    await LocalNotifications.schedule({
      notifications: [
        {
          id: 8001,
          title: '🔥 Your Vusani streak is at risk!',
          body: `Open today for 1 lesson or log 1 sale to keep your ${current.currentStreak}-day streak alive!`,
          schedule: { at: tomorrowMorning, repeats: true, every: 'day' },
        },
      ],
    });
  } catch {
    // ignore native notification errors
  }
}
