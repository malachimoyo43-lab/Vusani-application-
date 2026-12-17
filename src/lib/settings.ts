import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { LocalNotifications } from '@capacitor/local-notifications';
import { readJson, writeJson } from './offlineStore.ts';
import { setTalkMode, TalkLanguage, TalkMode } from './talkMode.ts';

export const SETTINGS_KEY = 'vusani_settings';
export const THEME_PREF_KEY = 'vusani_theme';
export const HOME_LAYOUT_KEY = 'vusani_home_layout';
export const BOTTOM_NAV_KEY = 'vusani_bottom_nav';
export const FUN_PREFS_KEY = 'vusani_fun_prefs';

export type GreetingStyle = 'funny' | 'motivational' | 'chill';
export type AnswerLength = 'short' | 'medium' | 'long';
export type VoicePersona = 'Kore' | 'Puck' | 'Zephyr' | 'Charon' | 'Fenrir';
export type AiSourcePreference = 'auto' | 'opensource' | 'offline';

export interface VusaniSettings {
  simpleWordsOnly: boolean;
  answerLength: AnswerLength;
  language: TalkLanguage;
  voiceEnabled: boolean;
  voiceSpeed: number;
  voiceLanguage: 'en-ZA' | 'en-GB' | 'en-US';
  voicePersona: VoicePersona;
  autoSpeakReplies: boolean;
  aiSourcePreference: AiSourcePreference;
  streakReminderEnabled: boolean;
  morningGreetingEnabled: boolean;
  morningTime: string;
  eveningCheckInEnabled: boolean;
  plannerReminderEnabled: boolean;
  businessTipsEnabled: boolean;
  alwaysOfflineMode: boolean;
  darkMode: boolean;
  photoDataUrl?: string;
}

export interface VusaniThemeConfig {
  primaryColor: string;
  accentColor: string;
  deepColor: string;
  creamColor: string;
  presetName: string;
}

export interface HomeSectionItem {
  id: string;
  label: string;
  visible: boolean;
}

export interface BottomNavConfig {
  pinnedTabs: string[]; // up to 6 paths
}

export interface FunPrefs {
  funAnimations: boolean;
  emojiMode: boolean;
  greetingStyle: GreetingStyle;
}

export const DEFAULT_SETTINGS: VusaniSettings = {
  simpleWordsOnly: true,
  answerLength: 'medium',
  language: 'mix',
  voiceEnabled: true,
  voiceSpeed: 1.0,
  voiceLanguage: 'en-ZA',
  voicePersona: 'Kore',
  autoSpeakReplies: false,
  aiSourcePreference: 'auto',
  streakReminderEnabled: true,
  morningGreetingEnabled: true,
  morningTime: '07:00',
  eveningCheckInEnabled: true,
  plannerReminderEnabled: true,
  businessTipsEnabled: true,
  alwaysOfflineMode: false,
  darkMode: false,
};

export const DEFAULT_THEME: VusaniThemeConfig = {
  primaryColor: '#0F5F2F',
  accentColor: '#B7F36B',
  deepColor: '#092A1A',
  creamColor: '#F7F7F0',
  presetName: 'Default Vusani (Forest Green)',
};

export const DEFAULT_HOME_LAYOUT: HomeSectionItem[] = [
  { id: 'overview', label: 'Financial Overview', visible: true },
  { id: 'todays_plan', label: "Today's Plan (My Day)", visible: true },
  { id: 'cashflow', label: 'Cashflow Chart', visible: true },
  { id: 'ai_insights', label: 'AI Growth Suggestions', visible: true },
  { id: 'transactions', label: 'Recent Ledger', visible: true },
  { id: 'challenges', label: 'Founder Challenges', visible: true },
  { id: 'quick_tools', label: 'Quick-Access Studios', visible: true },
];

export const DEFAULT_BOTTOM_NAV: BottomNavConfig = {
  pinnedTabs: ['/', '/ai', '/market', '/reels', '/tutorials', '/wallet'],
};

export const DEFAULT_FUN_PREFS: FunPrefs = {
  funAnimations: true,
  emojiMode: true,
  greetingStyle: 'motivational',
};

const settingsListeners = new Set<() => void>();

export function notifySettingsChanged() {
  settingsListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore
    }
  });
}

export function subscribeSettings(listener: () => void): () => void {
  settingsListeners.add(listener);
  return () => {
    settingsListeners.delete(listener);
  };
}

export function getSettings(): VusaniSettings {
  return { ...DEFAULT_SETTINGS, ...readJson<Partial<VusaniSettings>>(SETTINGS_KEY, {}) };
}

export function saveSettings(patch: Partial<VusaniSettings>): VusaniSettings {
  const next = { ...getSettings(), ...patch };
  writeJson(SETTINGS_KEY, next);
  if (typeof document !== 'undefined' && patch.darkMode !== undefined) {
    if (patch.darkMode) document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  }
  notifySettingsChanged();
  return next;
}

export function getThemeConfig(): VusaniThemeConfig {
  return { ...DEFAULT_THEME, ...readJson<Partial<VusaniThemeConfig>>(THEME_PREF_KEY, {}) };
}

export function saveThemeConfig(theme: Partial<VusaniThemeConfig>): VusaniThemeConfig {
  const next = { ...getThemeConfig(), ...theme };
  writeJson(THEME_PREF_KEY, next);
  notifySettingsChanged();
  return next;
}

export function getHomeLayout(): HomeSectionItem[] {
  const saved = readJson<HomeSectionItem[] | null>(HOME_LAYOUT_KEY, null);
  return Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_HOME_LAYOUT;
}

export function saveHomeLayout(layout: HomeSectionItem[]) {
  writeJson(HOME_LAYOUT_KEY, layout);
  notifySettingsChanged();
}

export function getBottomNavConfig(): BottomNavConfig {
  const saved = readJson<BottomNavConfig | null>(BOTTOM_NAV_KEY, null);
  if (saved && Array.isArray(saved.pinnedTabs) && saved.pinnedTabs.length >= 4) {
    const legacyDefaults = [
      ['/', '/ai', '/studios', '/reels', '/jobs', '/profile'],
      ['/', '/ai', '/market', '/studios', '/reels', '/profile'],
    ];
    const matchesLegacy = legacyDefaults.some(
      (def) =>
        saved.pinnedTabs.length === def.length &&
        def.every((p, i) => saved.pinnedTabs[i] === p)
    );
    if (matchesLegacy) return DEFAULT_BOTTOM_NAV;
    return saved;
  }
  return DEFAULT_BOTTOM_NAV;
}

export function saveBottomNavConfig(cfg: BottomNavConfig) {
  writeJson(BOTTOM_NAV_KEY, cfg);
  notifySettingsChanged();
}

export function getFunPrefs(): FunPrefs {
  return { ...DEFAULT_FUN_PREFS, ...readJson<Partial<FunPrefs>>(FUN_PREFS_KEY, {}) };
}

export function saveFunPrefs(patch: Partial<FunPrefs>): FunPrefs {
  const next = { ...getFunPrefs(), ...patch };
  writeJson(FUN_PREFS_KEY, next);
  notifySettingsChanged();
  return next;
}

export function resetThemeOnly() {
  writeJson(THEME_PREF_KEY, DEFAULT_THEME);
  saveSettings({ darkMode: false });
}

export function resetHomeLayoutOnly() {
  writeJson(HOME_LAYOUT_KEY, DEFAULT_HOME_LAYOUT);
  notifySettingsChanged();
}

export function resetBottomNavOnly() {
  writeJson(BOTTOM_NAV_KEY, DEFAULT_BOTTOM_NAV);
  notifySettingsChanged();
}

export function resetAllToDefaultVusani(defaultTalkMode: TalkMode = 'friend') {
  // Keeps all business data, memory, ledger, planner, credits, jobs, mukando, and streaks untouched!
  writeJson(THEME_PREF_KEY, DEFAULT_THEME);
  writeJson(HOME_LAYOUT_KEY, DEFAULT_HOME_LAYOUT);
  writeJson(BOTTOM_NAV_KEY, DEFAULT_BOTTOM_NAV);
  writeJson(FUN_PREFS_KEY, DEFAULT_FUN_PREFS);
  writeJson(SETTINGS_KEY, DEFAULT_SETTINGS);
  setTalkMode(defaultTalkMode);
  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove('dark');
  }
  notifySettingsChanged();
}

export type PermissionName = 'camera' | 'microphone' | 'notifications' | 'photos';

export async function checkAppPermission(name: PermissionName): Promise<'granted' | 'denied' | 'prompt'> {
  try {
    if (name === 'camera' || name === 'photos') {
      if (Capacitor.isNativePlatform()) {
        const res = await Camera.checkPermissions();
        const status = name === 'camera' ? res.camera : res.photos;
        return status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'prompt';
      }
      return 'prompt';
    }
    if (name === 'notifications') {
      if (Capacitor.isNativePlatform()) {
        const res = await LocalNotifications.checkPermissions();
        return res.display === 'granted' ? 'granted' : res.display === 'denied' ? 'denied' : 'prompt';
      }
      if (typeof Notification !== 'undefined') {
        return Notification.permission === 'granted'
          ? 'granted'
          : Notification.permission === 'denied'
            ? 'denied'
            : 'prompt';
      }
    }
    if (name === 'microphone' && typeof navigator !== 'undefined' && navigator.permissions?.query) {
      const status = await navigator.permissions.query({ name: 'microphone' as globalThis.PermissionName });
      return status.state as 'granted' | 'denied' | 'prompt';
    }
  } catch {
    // ignore browser limitations
  }
  return 'prompt';
}

export async function requestAppPermission(name: PermissionName): Promise<'granted' | 'denied'> {
  try {
    if (name === 'camera' || name === 'photos') {
      if (Capacitor.isNativePlatform()) {
        const res = await Camera.requestPermissions({ permissions: [name] });
        const status = name === 'camera' ? res.camera : res.photos;
        return status === 'granted' ? 'granted' : 'denied';
      }
      if (name === 'camera' && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((t) => t.stop());
        return 'granted';
      }
      return 'granted';
    }
    if (name === 'notifications') {
      if (Capacitor.isNativePlatform()) {
        const res = await LocalNotifications.requestPermissions();
        return res.display === 'granted' ? 'granted' : 'denied';
      }
      if (typeof Notification !== 'undefined') {
        const p = await Notification.requestPermission();
        return p === 'granted' ? 'granted' : 'denied';
      }
    }
    if (name === 'microphone' && navigator.mediaDevices?.getUserMedia) {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      return 'granted';
    }
  } catch {
    return 'denied';
  }
  return 'denied';
}

export async function pickOrTakePhoto(source: 'camera' | 'gallery'): Promise<{ dataUrl?: string; error?: string }> {
  try {
    if (Capacitor.isNativePlatform()) {
      const perm = await requestAppPermission(source === 'camera' ? 'camera' : 'photos');
      if (perm !== 'granted') {
        return { error: 'Please allow Camera/Photo permission in Android Settings to attach a photo.' };
      }
      const photo = await Camera.getPhoto({
        quality: 75,
        allowEditing: false,
        resultType: CameraResultType.DataUrl,
        source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
      });
      return { dataUrl: photo.dataUrl };
    }
    // Web fallback handled by file input if not native; or try webcam snapshot cleanly
    return { error: 'use_file_input' };
  } catch {
    return { error: 'Could not open camera/gallery. You can also upload an image file directly.' };
  }
}
