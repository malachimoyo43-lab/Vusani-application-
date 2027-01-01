import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { LocalNotifications } from '@capacitor/local-notifications';
import { readJson, writeJson } from './offlineStore.ts';
import { setTalkMode, TalkLanguage, TalkMode } from './talkMode.ts';
import { isRemoved } from './v01-scope.ts';

export const SETTINGS_KEY = 'vusani_settings';
export const THEME_PREF_KEY = 'vusani_theme';
export const HOME_LAYOUT_KEY = 'vusani_home_layout';
export const BOTTOM_NAV_KEY = 'vusani_bottom_nav';
export const FUN_PREFS_KEY = 'vusani_fun_prefs';
export const PICKED_FEATURES_KEY = 'vusani_picked_features';
export const SETUP_COMPLETED_KEY = 'vusani_initial_setup_done';

export type AppFeatureId =
  | 'ai-partner'
  | 'call-vusani'
  | 'marketplace'
  | 'reels'
  | 'tutorials'
  | 'wallet'
  | 'planner'
  | 'studios'
  | 'finance'
  | 'jobs'
  | 'mukando'
  | 'markets';

export interface AppFeature {
  id: AppFeatureId;
  title: string;
  subtitle: string;
  path: string;
  subTool?: string;
}

const ALL_APP_FEATURES: AppFeature[] = [
  { id: 'ai-partner', title: 'AI Partner', subtitle: 'Chat & business ideas', path: '/ai' },
  { id: 'call-vusani', title: 'Call Vusani', subtitle: 'Voice assistant', path: '/call' },
  { id: 'marketplace', title: 'Marketplace', subtitle: 'Buy & sell products', path: '/market' },
  { id: 'reels', title: 'Reels', subtitle: 'Watch & sell videos', path: '/reels' },
  { id: 'tutorials', title: 'Academy', subtitle: 'Guides & courses', path: '/studios?tool=academy' },
  { id: 'wallet', title: 'Wallet', subtitle: 'Earnings & payouts', path: '/wallet' },
  { id: 'planner', title: 'My Day', subtitle: 'Tasks & reminders', path: '/planner' },
  { id: 'studios', title: 'Business Studios', subtitle: 'Plans, docs & tools', path: '/studios' },
  { id: 'finance', title: 'Finance Ledger', subtitle: 'Sales, costs & profit', path: '/studios', subTool: 'finance' },
  { id: 'jobs', title: 'Jobs Board', subtitle: 'Verified listings', path: '/jobs' },
  { id: 'mukando', title: 'Safe Mukando', subtitle: 'Group savings', path: '/ecosystem' },
  { id: 'markets', title: 'Markets', subtitle: 'Charts & paper trading', path: '/markets' },
];

export const APP_FEATURES: AppFeature[] = ALL_APP_FEATURES.filter(
  (feature) => !(feature.id === 'markets' && isRemoved('markets'))
);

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
  appearanceMode: 'system' | 'light' | 'dark';
  materialYouEnabled: boolean;
  materialYouSeedColor: string;
  materialYouKeepBrandTrust: boolean;
  photoDataUrl?: string;
}

export interface VusaniThemeConfig {
  primaryColor: string;
  accentColor: string;
  deepColor: string;
  creamColor: string;
  darkBgColor?: string;
  darkCardColor?: string;
  accentHoverColor?: string;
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
  language: 'english',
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
  appearanceMode: 'light',
  materialYouEnabled: false,
  materialYouSeedColor: '#6B5344',
  materialYouKeepBrandTrust: true,
};

export const DEFAULT_THEME: VusaniThemeConfig = {
  primaryColor: '#1C1917',
  accentColor: '#C2512C',
  deepColor: '#1C1917',
  creamColor: '#F6F1E9',
  darkBgColor: '#141210',
  darkCardColor: '#1E1B18',
  accentHoverColor: '#A84222',
  presetName: 'Ink & Clay',
};

export const THEME_PRESETS: VusaniThemeConfig[] = [
  DEFAULT_THEME,
  {
    primaryColor: '#0369A1',
    accentColor: '#7DD3FC',
    deepColor: '#082F49',
    creamColor: '#F0F9FF',
    darkBgColor: '#071622',
    darkCardColor: '#0F2436',
    accentHoverColor: '#5BC4FA',
    presetName: 'Ocean Blue',
  },
  {
    primaryColor: '#B45309',
    accentColor: '#FCD34D',
    deepColor: '#451A03',
    creamColor: '#FFFBEB',
    darkBgColor: '#1C0D04',
    darkCardColor: '#29150A',
    accentHoverColor: '#FBBF24',
    presetName: 'Sunset Amber',
  },
  {
    primaryColor: '#6D28D9',
    accentColor: '#C4B5FD',
    deepColor: '#2E1065',
    creamColor: '#F5F3FF',
    darkBgColor: '#140B29',
    darkCardColor: '#1F133B',
    accentHoverColor: '#B39CF9',
    presetName: 'Royal Purple',
  },
];

export function getThemeSlug(theme?: Partial<VusaniThemeConfig> | null): 'forest' | 'ocean' | 'amber' | 'purple' {
  const name = (theme?.presetName || '').toLowerCase();
  if (name.includes('ocean') || name.includes('blue')) return 'ocean';
  if (name.includes('sunset') || name.includes('amber')) return 'amber';
  if (name.includes('royal') || name.includes('purple')) return 'purple';
  return 'forest';
}

export function normalizeThemeConfig(theme?: Partial<VusaniThemeConfig> | null): VusaniThemeConfig {
  const slug = getThemeSlug(theme);
  const matched =
    THEME_PRESETS.find((p) => getThemeSlug(p) === slug) || DEFAULT_THEME;
  return matched;
}

export const DEFAULT_HOME_LAYOUT: HomeSectionItem[] = [
  { id: 'overview', label: 'Financial Overview', visible: true },
  { id: 'todays_plan', label: "Today's Plan (My Day)", visible: true },
  { id: 'cashflow', label: 'Cashflow Chart', visible: true },
  { id: 'ai_insights', label: 'AI Growth Suggestions', visible: true },
  { id: 'transactions', label: 'Recent Ledger', visible: true },
  { id: 'challenges', label: 'Founder Challenges', visible: true },
  { id: 'quick_tools', label: 'Quick-Access Studios', visible: true },
];

export const DEFAULT_BOTTOM_TAB_FEATURES: AppFeatureId[] = ['marketplace', 'ai-partner', 'mukando'];

export const DEFAULT_BOTTOM_NAV: BottomNavConfig = {
  pinnedTabs: ['/', '/market', '/ai', '/ecosystem'],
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

export function applyAppearanceToDocument(isDark: boolean) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', isDark ? 'dark' : 'light');
  root.classList.toggle('dark', isDark);
  root.style.colorScheme = isDark ? 'dark' : 'light';
}

export function resolveEffectiveDarkMode(settings?: Partial<VusaniSettings>): boolean {
  const s = settings || getSettings();
  const mode = s.appearanceMode;
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  if (mode === 'system') {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return Boolean(s.darkMode);
  }
  if (typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem('theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  }
  return false;
}

export function syncStatusBarMeta(statusBarColor: string, isDark: boolean) {
  if (typeof document === 'undefined') return;
  applyAppearanceToDocument(isDark);
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach((m) => {
    if (!m.getAttribute('media')) {
      m.setAttribute('content', statusBarColor);
    }
  });
  const appleMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (appleMeta) {
    appleMeta.setAttribute('content', isDark ? 'black-translucent' : 'default');
  }
}

export function saveSettings(patch: Partial<VusaniSettings>): VusaniSettings {
  const next = { ...getSettings(), ...patch };
  if (patch.darkMode !== undefined && patch.appearanceMode === undefined) {
    next.appearanceMode = patch.darkMode ? 'dark' : 'light';
  }
  writeJson(SETTINGS_KEY, next);
  if (patch.darkMode !== undefined || patch.appearanceMode !== undefined) {
    const effDark = resolveEffectiveDarkMode(next);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('theme', effDark ? 'dark' : 'light');
      } catch {
        // ignore storage quota errors
      }
    }
    applyAppearanceToDocument(effDark);
  }
  notifySettingsChanged();
  return next;
}

export function applyThemeToDocument(theme: VusaniThemeConfig) {
  if (typeof document === 'undefined') return;
  const resolved = normalizeThemeConfig(theme);
  const slug = getThemeSlug(resolved);
  const isDark = document.documentElement.classList.contains('dark');
  document.documentElement.dataset.vusaniTheme = slug;
  const root = document.documentElement.style;
  const primary = isDark && slug === 'forest' ? resolved.accentColor : resolved.primaryColor;
  const onPrimary = !isDark && slug === 'forest' ? '#FFFCF7' : '#FFFFFF';
  root.setProperty('--primary', primary);
  root.setProperty('--accent', resolved.accentColor);
  root.setProperty('--on-primary', onPrimary);
  root.setProperty('--vusani-forest', resolved.primaryColor);
  root.setProperty('--vusani-deep', resolved.deepColor);
  root.setProperty('--vusani-lime', resolved.accentColor);
  root.setProperty('--vusani-lime-hover', resolved.accentHoverColor || resolved.accentColor);
}

export function getThemeConfig(): VusaniThemeConfig {
  const saved = readJson<Partial<VusaniThemeConfig>>(THEME_PREF_KEY, {});
  return normalizeThemeConfig(saved);
}

export function saveThemeConfig(theme: Partial<VusaniThemeConfig>): VusaniThemeConfig {
  const next = normalizeThemeConfig({ ...getThemeConfig(), ...theme });
  writeJson(THEME_PREF_KEY, next);
  applyThemeToDocument(next);
  notifySettingsChanged();
  return next;
}

const VALID_FEATURE_IDS = new Set<string>(APP_FEATURES.map((f) => f.id));

export function hasSavedPickedFeatures(): boolean {
  const saved = readJson<unknown>(PICKED_FEATURES_KEY, null);
  return Array.isArray(saved) && saved.some((id) => typeof id === 'string' && VALID_FEATURE_IDS.has(id));
}

export function getPickedFeatures(): AppFeatureId[] {
  const saved = readJson<unknown>(PICKED_FEATURES_KEY, null);
  if (Array.isArray(saved)) {
    return Array.from(
      new Set(saved.filter((id): id is AppFeatureId => typeof id === 'string' && VALID_FEATURE_IDS.has(id)))
    );
  }
  return [];
}

export function isFeatureEnabled(id: AppFeatureId, current?: AppFeatureId[]): boolean {
  const list = current ?? getPickedFeatures();
  return list.includes(id);
}

export function savePickedFeatures(ids: string[]): AppFeatureId[] {
  const valid = Array.from(
    new Set(ids.filter((id): id is AppFeatureId => VALID_FEATURE_IDS.has(id)))
  );
  if (valid.length === 0) return getPickedFeatures();
  writeJson(PICKED_FEATURES_KEY, valid);
  notifySettingsChanged();
  return valid;
}

export function hasCompletedInitialSetup(): boolean {
  const done = readJson<boolean>(SETUP_COMPLETED_KEY, false);
  return Boolean(done) && getPickedFeatures().length >= 1;
}

export function markInitialSetupCompleted(
  pickedIds: AppFeatureId[],
  theme: VusaniThemeConfig,
  darkMode: boolean
) {
  const valid = Array.from(
    new Set(pickedIds.filter((id): id is AppFeatureId => VALID_FEATURE_IDS.has(id)))
  );
  if (valid.length === 0) return;
  writeJson(PICKED_FEATURES_KEY, valid);
  writeJson(THEME_PREF_KEY, theme);
  applyThemeToDocument(theme);
  const nextSettings = {
    ...getSettings(),
    darkMode,
    appearanceMode: (darkMode ? 'dark' : 'light') as 'dark' | 'light',
  };
  writeJson(SETTINGS_KEY, nextSettings);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem('theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }
  applyAppearanceToDocument(darkMode);
  writeJson(SETUP_COMPLETED_KEY, true);
  notifySettingsChanged();
}

export function resetPickedFeaturesOnly() {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(PICKED_FEATURES_KEY);
    localStorage.removeItem(SETUP_COMPLETED_KEY);
  }
  notifySettingsChanged();
}

export function resetInitialSetup() {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(SETUP_COMPLETED_KEY);
    localStorage.removeItem(PICKED_FEATURES_KEY);
  }
  notifySettingsChanged();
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
      ['/', '/ai', '/market', '/reels', '/tutorials', '/wallet'],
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
  applyThemeToDocument(DEFAULT_THEME);
  saveSettings({ appearanceMode: 'light', darkMode: false });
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
  applyThemeToDocument(DEFAULT_THEME);
  writeJson(HOME_LAYOUT_KEY, DEFAULT_HOME_LAYOUT);
  writeJson(BOTTOM_NAV_KEY, DEFAULT_BOTTOM_NAV);
  writeJson(FUN_PREFS_KEY, DEFAULT_FUN_PREFS);
  writeJson(SETTINGS_KEY, DEFAULT_SETTINGS);
  setTalkMode(defaultTalkMode);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem('theme', 'light');
    } catch {
      // ignore
    }
  }
  applyAppearanceToDocument(false);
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
