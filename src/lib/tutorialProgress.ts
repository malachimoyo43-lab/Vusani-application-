import type { RichTutorial } from '../data/tutorialsSeed.ts';

export interface TutorialProgressRecord {
  status: 'not_started' | 'in_progress' | 'done';
  currentStep: number;
  tickedSteps: number[];
  quizPassed: boolean;
  quizScore: number;
  completedAt?: string;
  xpClaimed: boolean;
}

const PROGRESS_KEY = 'vusani_tutorial_progress_v1';
const OFFLINE_KEY = 'vusani_offline_tutorials_v1';
const REQUESTS_KEY = 'vusani_local_tutorial_requests_v1';

export type TutorialProgressMap = Record<string, TutorialProgressRecord>;

export function getTutorialProgressMap(): TutorialProgressMap {
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getTutorialProgress(id: string): TutorialProgressRecord {
  const map = getTutorialProgressMap();
  return (
    map[id] || {
      status: 'not_started',
      currentStep: 0,
      tickedSteps: [],
      quizPassed: false,
      quizScore: 0,
      xpClaimed: false,
    }
  );
}

export function saveTutorialProgress(id: string, next: TutorialProgressRecord): TutorialProgressMap {
  const map = getTutorialProgressMap();
  map[id] = next;
  try {
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent('vusani-tutorial-progress'));
  } catch {
    // ignore quota
  }
  return map;
}

export function getProgressPercent(tut: RichTutorial, prog?: TutorialProgressRecord): number {
  const p = prog || getTutorialProgress(tut.id);
  if (p.status === 'done') return 100;
  const total = Math.max(1, tut.steps.length);
  const doneSteps = p.tickedSteps.length;
  const stepPct = Math.round((doneSteps / total) * 80);
  const quizPct = p.quizPassed ? 20 : 0;
  return Math.min(100, stepPct + quizPct);
}

export function getOfflineTutorials(): Record<string, RichTutorial> {
  try {
    const raw = window.localStorage.getItem(OFFLINE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function isTutorialSavedOffline(id: string): boolean {
  return Boolean(getOfflineTutorials()[id]);
}

export function toggleSaveTutorialOffline(tut: RichTutorial): boolean {
  const map = getOfflineTutorials();
  let saved = false;
  if (map[tut.id]) {
    delete map[tut.id];
    saved = false;
  } else {
    map[tut.id] = tut;
    saved = true;
  }
  try {
    window.localStorage.setItem(OFFLINE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota
  }
  return saved;
}

export function getLocalTutorialRequests(): Array<{ topic: string; category: string; createdAt: string }> {
  try {
    const raw = window.localStorage.getItem(REQUESTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function addLocalTutorialRequest(topic: string, category: string) {
  const list = getLocalTutorialRequests();
  list.unshift({ topic, category, createdAt: new Date().toISOString() });
  try {
    window.localStorage.setItem(REQUESTS_KEY, JSON.stringify(list.slice(0, 100)));
  } catch {
    // ignore
  }
}
