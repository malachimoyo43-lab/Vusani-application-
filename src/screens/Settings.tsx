import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Camera,
  CheckCircle2,
  Database,
  Download,
  HelpCircle,
  LogOut,
  MessageCircle,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Trash2,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { APP_CONFIG, clearNonEssentialCache, formatStorageUsed } from '../lib/config.ts';
import { getUserMemory, saveUserMemory } from '../lib/assistantMemory.ts';
import { analyzeScamRisk, ScamAnalysis } from '../lib/decisionHelper.ts';
import { getLocalFinanceData, getLocalWorkspace, saveLocalWorkspace } from '../lib/offlineStore.ts';
import { useOnlineDiagnostics } from '../lib/online.ts';
import { scheduleDailyFriendNotifications, sendTestFriendNotification } from '../lib/planner.ts';
import {
  AiSourcePreference,
  AppFeatureId,
  checkAppPermission,
  getBottomNavConfig,
  getFunPrefs,
  getHomeLayout,
  getPickedFeatures,
  getSettings,
  getThemeConfig,
  PermissionName,
  pickOrTakePhoto,
  requestAppPermission,
  resetAllToDefaultVusani,
  resetBottomNavOnly,
  resetHomeLayoutOnly,
  resetInitialSetup,
  resetThemeOnly,
  saveBottomNavConfig,
  saveFunPrefs,
  saveHomeLayout,
  savePickedFeatures,
  saveSettings,
  saveThemeConfig,
  VoicePersona,
} from '../lib/settings.ts';
import { PickFeaturesScreen } from '../components/PickFeaturesScreen.tsx';
import { ThemePickerStep } from '../components/ThemePickerStep.tsx';
import { getStreakState } from '../lib/streaks.ts';
import { getTalkMode, setTalkMode, TalkLanguage, TalkMode } from '../lib/talkMode.ts';
import { getDataUsageStats, saveDataUsageStats } from '../lib/videoQuality.ts';
import { speakNaturally, stopSpeaking, VOICE_PERSONA_OPTIONS } from '../lib/voice.ts';
import { contactSupport, shareToWhatsApp } from '../lib/whatsapp.ts';

const ALL_NAV_CHOICES = [
  { path: '/', label: 'Home' },
  { path: '/ai', label: 'AI' },
  { path: '/market', label: 'Market (Shop)' },
  { path: '/reels', label: 'Reels' },
  { path: '/tutorials', label: 'Tutorials' },
  { path: '/wallet', label: 'Wallet' },
  { path: '/studios', label: 'Studios' },
  { path: '/jobs', label: 'Jobs' },
  { path: '/ecosystem', label: 'Mukando' },
  { path: '/planner', label: 'My Day' },
  { path: '/markets', label: 'Markets (Trading)' },
  { path: '/profile', label: 'Profile' },
];

export const SettingsScreen: React.FC = () => {
  const { profile, refreshWorkspace, logout, notify } = useAuth();
  const navigate = useNavigate();
  const { diag, recheck, checking } = useOnlineDiagnostics();

  const [mem, setMem] = useState(() => getUserMemory());
  const [settings, setSettings] = useState(() => getSettings());
  const [talkMode, setTalkModeState] = useState<TalkMode>(() => getTalkMode());
  const [homeLayout, setHomeLayout] = useState(() => getHomeLayout());
  const [navConfig, setNavConfig] = useState(() => getBottomNavConfig());
  const [funPrefs, setFunPrefs] = useState(() => getFunPrefs());
  const [pickedFeatures, setPickedFeatures] = useState<AppFeatureId[]>(() => getPickedFeatures());
  const [themeConfig, setThemeConfig] = useState(() => getThemeConfig());
  const [dataStats, setDataStats] = useState(() => getDataUsageStats());
  const [storageUsed, setStorageUsed] = useState(() => formatStorageUsed());
  const [streak] = useState(() => getStreakState());

  const [perms, setPerms] = useState<Record<PermissionName, string>>({
    camera: 'prompt',
    microphone: 'prompt',
    notifications: 'prompt',
    photos: 'prompt',
  });

  const [scamInput, setScamInput] = useState('');
  const [scamResult, setScamResult] = useState<ScamAnalysis | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  useEffect(() => {
    Promise.all([
      checkAppPermission('camera'),
      checkAppPermission('microphone'),
      checkAppPermission('notifications'),
      checkAppPermission('photos'),
    ]).then(([c, m, n, p]) => {
      setPerms({ camera: c, microphone: m, notifications: n, photos: p });
    });
  }, []);

  const handleSaveProfileMemory = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = saveUserMemory(mem);
    setMem(updated);
    const ws = getLocalWorkspace();
    if (ws.user) {
      saveLocalWorkspace({
        ...ws,
        user: { ...ws.user, displayName: mem.fullName, city: mem.location },
      });
      refreshWorkspace().catch(() => {});
    }
    notify('✅ Profile & business memory saved cleanly!', 'success');
  };

  const handleUpdateSettings = (patch: Partial<typeof settings>) => {
    const next = saveSettings(patch);
    setSettings(next);
    if (patch.language) {
      saveUserMemory({ language: patch.language });
    }
    scheduleDailyFriendNotifications().catch(() => {});
  };

  const handlePickPhoto = async (source: 'camera' | 'gallery') => {
    const res = await pickOrTakePhoto(source);
    if (res.dataUrl) {
      handleUpdateSettings({ photoDataUrl: res.dataUrl });
      notify('Photo updated!', 'success');
    } else if (res.error && res.error !== 'use_file_input') {
      notify(res.error, 'info');
    }
  };

  const handleWebPhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      handleUpdateSettings({ photoDataUrl: String(reader.result || '') });
      notify('Profile photo saved locally!', 'success');
    };
    reader.readAsDataURL(f);
  };

  const handleRequestPerm = async (name: PermissionName) => {
    const status = await requestAppPermission(name);
    setPerms((p) => ({ ...p, [name]: status }));
    notify(
      status === 'granted'
        ? `✅ ${name} permission allowed!`
        : `Please enable ${name} in your phone Settings when ready.`,
      status === 'granted' ? 'success' : 'info'
    );
  };

  const handleExportAllData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      user: profile,
      memory: getUserMemory(),
      finance: getLocalFinanceData(),
      settings: getSettings(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Vusani_Business_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('📦 Business backup file downloaded!', 'success');
  };

  const handleClearCache = () => {
    const count = clearNonEssentialCache();
    setStorageUsed(formatStorageUsed());
    notify(`Cleared ${count} temporary cache items. Your business records are untouched.`, 'success');
  };

  const moveHomeSection = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= homeLayout.length) return;
    const copy = [...homeLayout];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    setHomeLayout(copy);
    saveHomeLayout(copy);
  };

  const toggleBottomNavPath = (path: string) => {
    const current = navConfig.pinnedTabs;
    let next: string[];
    if (current.includes(path)) {
      if (current.length <= 4) {
        notify('Keep at least 4 tabs in the bottom bar.', 'info');
        return;
      }
      next = current.filter((p) => p !== path);
    } else {
      if (current.length >= 6) {
        notify('Max 6 tabs fit cleanly on mobile — untap one first.', 'info');
        return;
      }
      next = [...current, path];
    }
    const cfg = { pinnedTabs: next };
    setNavConfig(cfg);
    saveBottomNavConfig(cfg);
  };

  const handleFullReset = () => {
    resetAllToDefaultVusani('friend');
    setSettings(getSettings());
    setTalkModeState('friend');
    setHomeLayout(getHomeLayout());
    setNavConfig(getBottomNavConfig());
    setFunPrefs(getFunPrefs());
    setPickedFeatures(getPickedFeatures());
    setThemeConfig(getThemeConfig());
    setConfirmResetAll(false);
    notify('🔄 Reset to Default Vusani! All your business sales, plans, and streaks stayed safe.', 'success');
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="rounded-3xl bg-[#092A1A] text-[#F7F7F0] p-6 border border-[#0F5F2F] flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold text-[#B7F36B]">VUSANI SETTINGS · FULL CONTROL</p>
          <h1 className="font-display text-2xl font-bold mt-1">Profile, Friend Mode, Data &amp; Safety</h1>
          <p className="text-xs text-white/75 mt-1">{APP_CONFIG.brandSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="px-4 py-2 rounded-xl bg-white/10 text-xs font-bold"
        >
          Done
        </button>
      </div>

      {/* SECTION A: MY PROFILE */}
      <form
        onSubmit={handleSaveProfileMemory}
        className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <User className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
            A. My Profile &amp; Business Memory
          </h2>
          <div className="flex items-center gap-2">
            {settings.photoDataUrl && (
              <img
                src={settings.photoDataUrl}
                alt="Founder"
                className="w-10 h-10 rounded-full object-cover border border-[#0F5F2F]"
              />
            )}
            <button
              type="button"
              onClick={() => handlePickPhoto('camera')}
              className="px-3 py-1.5 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1"
            >
              <Camera className="w-3.5 h-3.5" /> Camera
            </button>
            <label className="px-3 py-1.5 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold cursor-pointer">
              Gallery
              <input type="file" accept="image/*" onChange={handleWebPhotoFile} className="hidden" />
            </label>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold opacity-75">My Name</label>
            <input
              value={mem.fullName}
              onChange={(e) => setMem({ ...mem, fullName: e.target.value })}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-semibold opacity-75">Business Name</label>
            <input
              value={mem.businessName}
              onChange={(e) => setMem({ ...mem, businessName: e.target.value })}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-semibold opacity-75">What I Sell</label>
            <input
              value={mem.whatTheySell}
              onChange={(e) => setMem({ ...mem, whatTheySell: e.target.value })}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-semibold opacity-75">City / Location</label>
            <input
              value={mem.location}
              onChange={(e) => setMem({ ...mem, location: e.target.value })}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-semibold opacity-75">Monthly Income Goal</label>
            <input
              value={mem.monthlyIncomeGoal}
              onChange={(e) => setMem({ ...mem, monthlyIncomeGoal: e.target.value })}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-semibold opacity-75">Biggest Challenge Right Now</label>
            <input
              value={mem.biggestChallenge}
              onChange={(e) => setMem({ ...mem, biggestChallenge: e.target.value })}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" /> Save Changes
          </button>
          <button
            type="button"
            onClick={() => logout()}
            className="px-4 py-2 rounded-xl border border-red-500/30 text-red-600 dark:text-red-400 text-xs font-bold inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" /> Log Out / Switch Account
          </button>
        </div>
      </form>

      {/* SECTION B: HOW VUSANI TALKS TO ME */}
      <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
        <h2 className="font-display text-lg font-bold">B. How Vusani Talks To Me</h2>
        <div className="grid sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              setTalkMode('friend');
              setTalkModeState('friend');
            }}
            className={`p-3.5 rounded-2xl border text-left ${
              talkMode === 'friend'
                ? 'bg-[#092A1A] text-white border-[#092A1A]'
                : 'bg-[#F7F7F0] dark:bg-[#0D1310] border-black/10 dark:border-white/10'
            }`}
          >
            <p className="text-xs font-bold text-[#B7F36B]">😊 Friend Mode (Default)</p>
            <p className="text-[11px] opacity-80">Simple words, encouraging, Zim mix</p>
          </button>
          <button
            type="button"
            onClick={() => {
              setTalkMode('professional');
              setTalkModeState('professional');
            }}
            className={`p-3.5 rounded-2xl border text-left ${
              talkMode === 'professional'
                ? 'bg-[#092A1A] text-white border-[#092A1A]'
                : 'bg-[#F7F7F0] dark:bg-[#0D1310] border-black/10 dark:border-white/10'
            }`}
          >
            <p className="text-xs font-bold">💼 Professional Mode</p>
            <p className="text-[11px] opacity-80">Formal business English for banks</p>
          </button>
        </div>

        <div className="grid sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="font-semibold opacity-75">Language</label>
            <select
              value={settings.language}
              onChange={(e) => handleUpdateSettings({ language: e.target.value as TalkLanguage })}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2"
            >
              <option value="mix">Mixed (Eng + Shona/Ndebele)</option>
              <option value="english">English</option>
              <option value="shona">Shona Mix</option>
              <option value="ndebele">Ndebele Mix</option>
            </select>
          </div>
          <div>
            <label className="font-semibold opacity-75">Answer Length</label>
            <select
              value={settings.answerLength}
              onChange={(e) => handleUpdateSettings({ answerLength: e.target.value as any })}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2"
            >
              <option value="short">Short</option>
              <option value="medium">Medium</option>
              <option value="long">Long</option>
            </select>
          </div>
          <div>
            <label className="font-semibold opacity-75">Voice Speed ({settings.voiceSpeed}x)</label>
            <input
              type="range"
              min="0.7"
              max="1.4"
              step="0.1"
              value={settings.voiceSpeed}
              onChange={(e) => handleUpdateSettings({ voiceSpeed: Number(e.target.value) })}
              className="mt-3 w-full"
            />
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="font-semibold opacity-75">Natural Voice Speaker</label>
            <select
              value={settings.voicePersona}
              onChange={(e) => handleUpdateSettings({ voicePersona: e.target.value as VoicePersona })}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2"
            >
              {VOICE_PERSONA_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} — {v.description}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="font-semibold opacity-75">AI Engine Sourcing</label>
            <select
              value={settings.aiSourcePreference}
              onChange={(e) => handleUpdateSettings({ aiSourcePreference: e.target.value as AiSourcePreference })}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2"
            >
              <option value="auto">Open-Source AI First + Studio Fallback</option>
              <option value="opensource">Open-Source AI + Local Open Brain</option>
              <option value="offline">100% Offline Open Brain</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310]">
            <input
              type="checkbox"
              checked={settings.simpleWordsOnly}
              onChange={(e) => handleUpdateSettings({ simpleWordsOnly: e.target.checked })}
            />
            Simple Words Only
          </label>
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310]">
            <input
              type="checkbox"
              checked={settings.voiceEnabled}
              onChange={(e) => handleUpdateSettings({ voiceEnabled: e.target.checked })}
            />
            Voice Reading ON
          </label>
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310]">
            <input
              type="checkbox"
              checked={settings.autoSpeakReplies}
              onChange={(e) => handleUpdateSettings({ autoSpeakReplies: e.target.checked })}
            />
            Auto-Read AI Replies
          </label>
          <button
            type="button"
            onClick={() => {
              stopSpeaking();
              speakNaturally(
                `Hello ${mem.fullName || 'there'}! This is Vusani speaking in a natural voice. Ready to grow your business today!`,
                {
                  force: true,
                  expressive: true,
                  voice: settings.voicePersona,
                  onStart: (eng) =>
                    notify(
                      eng === 'device-natural'
                        ? 'Playing Device Natural Offline Voice'
                        : `Playing Real Neural Voice (${eng})`,
                      'info'
                    ),
                }
              );
            }}
            className="px-4 py-2 rounded-xl bg-[#092A1A] text-[#B7F36B] font-bold"
          >
            Test AI Voice 🔊
          </button>
        </div>
      </div>

      {/* SECTION C: MY DAY + NOTIFICATIONS + PERMISSIONS */}
      <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
            C. My Day, Streaks ({streak.currentStreak} days) &amp; Permissions
          </h2>
          <button
            type="button"
            onClick={async () => {
              const r = await sendTestFriendNotification();
              notify(r.message, r.sent ? 'success' : 'info');
            }}
            className="px-4 py-2 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold"
          >
            Test Notification
          </button>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          {[
            { key: 'streakReminderEnabled', label: 'Daily 8am Streak Alert 🔥' },
            { key: 'morningGreetingEnabled', label: 'Morning Plan Greeting ☀️' },
            { key: 'eveningCheckInEnabled', label: 'Evening 7pm Sales Check-in 🌙' },
            { key: 'plannerReminderEnabled', label: '30m Planner Event Reminders ⏰' },
            { key: 'businessTipsEnabled', label: 'Smart Business Nudges 💡' },
          ].map((row) => (
            <label
              key={row.key}
              className="flex items-center justify-between p-3 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310]"
            >
              <span className="font-semibold">{row.label}</span>
              <input
                type="checkbox"
                checked={Boolean((settings as any)[row.key])}
                onChange={(e) => handleUpdateSettings({ [row.key]: e.target.checked } as any)}
              />
            </label>
          ))}
          <div className="flex items-center justify-between p-3 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310]">
            <span className="font-semibold">Morning Greeting Time</span>
            <input
              type="time"
              value={settings.morningTime}
              onChange={(e) => handleUpdateSettings({ morningTime: e.target.value })}
              className="rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#171C19] px-2 py-1"
            />
          </div>
        </div>

        {/* Permissions Status */}
        <div className="pt-2 border-t border-black/10 dark:border-white/10">
          <p className="text-xs font-bold mb-2">Device Permissions (Requested only when you use each feature)</p>
          <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
            {(['camera', 'microphone', 'notifications', 'photos'] as PermissionName[]).map((perm) => (
              <div
                key={perm}
                className="flex items-center justify-between p-3 rounded-2xl border border-black/10 dark:border-white/10"
              >
                <span className="capitalize font-semibold">
                  {perm}:{' '}
                  <span className={perms[perm] === 'granted' ? 'text-[#0F5F2F] dark:text-[#B7F36B]' : 'opacity-70'}>
                    {perms[perm]}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => handleRequestPerm(perm)}
                  className="px-3 py-1 rounded-lg bg-[#0F5F2F]/10 text-[#0F5F2F] dark:text-[#B7F36B] font-bold"
                >
                  {perms[perm] === 'granted' ? 'Allowed ✓' : 'Allow'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION D: APP, DATA & CUSTOMIZATION */}
      <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-5">
        <h2 className="font-display text-lg font-bold flex items-center gap-2">
          <Database className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
          D. App, Data Saver &amp; Layout Customisation
        </h2>

        <div className="grid sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310]">
            <p className="opacity-65">Connection</p>
            <p className="font-bold mt-1">{diag.label}</p>
            <button
              type="button"
              onClick={() => recheck()}
              className="mt-2 text-[#0F5F2F] dark:text-[#B7F36B] font-bold underline"
            >
              {checking ? 'Checking...' : 'Sync / Check Now'}
            </button>
          </div>
          <div className="p-3.5 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310]">
            <p className="opacity-65">Storage Used</p>
            <p className="font-bold mt-1">{storageUsed}</p>
            <p className="opacity-70 mt-1">Version {APP_CONFIG.version}</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310]">
            <p className="opacity-65">Watch Video Quality</p>
            <select
              value={dataStats.watchQuality}
              onChange={(e) => setDataStats(saveDataUsageStats({ watchQuality: e.target.value as any }))}
              className="mt-1 w-full rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#171C19] px-2 py-1"
            >
              <option value="auto">Auto (Mobile Saver)</option>
              <option value="360p">360p Low Data</option>
              <option value="480p">480p Balanced</option>
              <option value="720p">720p HD (WiFi)</option>
              <option value="audio">Audio Only</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 text-xs">
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310]">
            <input
              type="checkbox"
              checked={settings.alwaysOfflineMode}
              onChange={(e) => {
                handleUpdateSettings({ alwaysOfflineMode: e.target.checked });
                recheck();
              }}
            />
            Always Offline Mode (Save Mobile Data)
          </label>
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310]">
            <input
              type="checkbox"
              checked={settings.darkMode}
              onChange={(e) => handleUpdateSettings({ darkMode: e.target.checked })}
            />
            Dark Mode
          </label>
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310]">
            <input
              type="checkbox"
              checked={funPrefs.funAnimations}
              onChange={(e) => setFunPrefs(saveFunPrefs({ funAnimations: e.target.checked }))}
            />
            Fun Animations
          </label>
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310]">
            <input
              type="checkbox"
              checked={funPrefs.emojiMode}
              onChange={(e) => setFunPrefs(saveFunPrefs({ emojiMode: e.target.checked }))}
            />
            Emoji Mode
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportAllData}
            className="px-4 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export My Business Data
          </button>
          <button
            type="button"
            onClick={handleClearCache}
            className="px-4 py-2 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear Cache
          </button>
        </div>

        {/* My Picked Features & Colour Theme */}
        <div className="space-y-5 pt-4 border-t border-black/10 dark:border-white/10">
          <PickFeaturesScreen
            embedded
            initialPicked={pickedFeatures}
            onChange={(ids) => {
              const saved = savePickedFeatures(ids);
              setPickedFeatures(saved);
            }}
          />
          <div className="pt-3 border-t border-black/10 dark:border-white/10">
            <ThemePickerStep
              embedded
              pickedFeatureIds={pickedFeatures}
              initialTheme={themeConfig}
              initialDarkMode={settings.darkMode}
              onInstantChange={(theme, nextDark) => {
                const savedTheme = saveThemeConfig(theme);
                setThemeConfig(savedTheme);
                handleUpdateSettings({ darkMode: nextDark });
              }}
            />
          </div>
        </div>

        {/* Home Layout Order & Bottom Nav Customization */}
        <div className="grid sm:grid-cols-2 gap-4 pt-3 border-t border-black/10 dark:border-white/10">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold flex items-center gap-1">
                <Sliders className="w-3.5 h-3.5" /> Home Screen Order
              </p>
              <button
                type="button"
                onClick={() => {
                  resetHomeLayoutOnly();
                  setHomeLayout(getHomeLayout());
                  notify('Home layout reset!', 'info');
                }}
                className="text-[11px] font-bold text-[#0F5F2F] dark:text-[#B7F36B] hover:underline"
              >
                Reset Layout Only
              </button>
            </div>
            <div className="space-y-1.5">
              {homeLayout.map((sec, idx) => (
                <div
                  key={sec.id}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] text-xs"
                >
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={sec.visible}
                      onChange={() => {
                        const next = homeLayout.map((s) => (s.id === sec.id ? { ...s, visible: !s.visible } : s));
                        setHomeLayout(next);
                        saveHomeLayout(next);
                      }}
                    />
                    {sec.label}
                  </label>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => moveHomeSection(idx, -1)} className="p-1 opacity-70 hover:opacity-100">
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button type="button" onClick={() => moveHomeSection(idx, 1)} className="p-1 opacity-70 hover:opacity-100">
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold">Bottom Bar Tabs (4–6 pinned)</p>
              <button
                type="button"
                onClick={() => {
                  resetBottomNavOnly();
                  setNavConfig(getBottomNavConfig());
                  notify('Bottom bar tabs reset!', 'info');
                }}
                className="text-[11px] font-bold text-[#0F5F2F] dark:text-[#B7F36B] hover:underline"
              >
                Reset Bottom Nav Only
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ALL_NAV_CHOICES.map((tab) => {
                const active = navConfig.pinnedTabs.includes(tab.path);
                return (
                  <button
                    key={tab.path}
                    type="button"
                    onClick={() => toggleBottomNavPath(tab.path)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                      active
                        ? 'bg-[#092A1A] text-[#B7F36B] border-[#092A1A]'
                        : 'border-black/15 dark:border-white/15 opacity-75'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="pt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  resetThemeOnly();
                  setSettings(getSettings());
                  setThemeConfig(getThemeConfig());
                  notify('Colours restored to Default Vusani Forest Green!', 'info');
                }}
                className="px-3 py-1.5 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold"
              >
                Reset Colours Only
              </button>
              <button
                type="button"
                onClick={() => {
                  resetInitialSetup();
                  notify('Setup reset! Taking you back to Welcome.', 'info');
                }}
                className="px-3 py-1.5 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold"
              >
                Re-run Welcome Setup
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetAll(true)}
                className="px-3 py-1.5 rounded-xl bg-amber-600/15 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset to Default Vusani
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION E: HELP, SCAM CHECKER & TRUST */}
      <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
        <h2 className="font-display text-lg font-bold flex items-center gap-2">
          <HelpCircle className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
          E. Help, Scam Checker &amp; Vusani Support
        </h2>

        {/* Scam Checker Tool */}
        <div className="p-4 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] space-y-3">
          <p className="text-xs font-bold flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            Ask Vusani Before You Pay Anyone (Scam Checker)
          </p>
          <textarea
            rows={2}
            value={scamInput}
            onChange={(e) => setScamInput(e.target.value)}
            placeholder='Paste any WhatsApp message or pitch (e.g. "Pay $20 registration fee on EcoCash to start job...")'
            className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#171C19] p-3 text-xs"
          />
          <button
            type="button"
            onClick={() => {
              if (!scamInput.trim()) return;
              setScamResult(analyzeScamRisk(scamInput, talkMode));
            }}
            className="px-4 py-2 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold"
          >
            Check Message Now
          </button>

          {scamResult && (
            <div className="p-3.5 rounded-xl bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/10 text-xs space-y-1.5">
              <p className="font-bold">{scamResult.verdictLabel}</p>
              {scamResult.redFlags.map((rf, i) => (
                <p key={i}>• {rf}</p>
              ))}
              <p className="opacity-85">{scamResult.advice}</p>
              <button
                type="button"
                onClick={() => shareToWhatsApp(scamResult.whatsappReportText)}
                className="text-[#0F5F2F] dark:text-[#B7F36B] font-bold inline-flex items-center gap-1 hover:underline"
              >
                <MessageCircle className="w-3.5 h-3.5" /> Warn Friends / Report on WhatsApp
              </button>
            </div>
          )}
        </div>

        {/* 5-step simple guide */}
        <div className="p-4 rounded-2xl border border-black/10 dark:border-white/10 text-xs space-y-1.5">
          <p className="font-bold">5-Step Vusani Friend Guide</p>
          <p>1. Open AI or Call Vusani anytime you want pricing, customer ideas, or a quick decision check.</p>
          <p>2. Log every sale &amp; kombi cost in Studios &gt; Finance (works 100% offline).</p>
          <p>3. Watch videos for free, or upload &amp; sell tutorials on Video Market (90% seller / 10% orphans).</p>
          <p>4. Check Jobs &amp; Safe Mukando to grow income without scam risks.</p>
          <p>5. Tap WhatsApp Support below anytime you get stuck.</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs">
          <div>
            <p className="font-bold">Vusani Youth Movement Support</p>
            <p className="opacity-85 flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5">
              <a
                href={`mailto:${APP_CONFIG.supportEmail}`}
                className="font-medium text-[#0F5F2F] dark:text-[#B7F36B] hover:underline"
              >
                {APP_CONFIG.supportEmail}
              </a>
              {APP_CONFIG.supportPhones.map((phone) => (
                <React.Fragment key={phone}>
                  <span>·</span>
                  <a href={`tel:${phone.replace(/\s+/g, '')}`} className="font-mono-num hover:underline">
                    {phone}
                  </a>
                </React.Fragment>
              ))}
            </p>
          </div>
          <button
            type="button"
            onClick={() => contactSupport('Help from Vusani Settings')}
            className="px-4 py-2.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <MessageCircle className="w-4 h-4" /> Chat Support on WhatsApp
          </button>
        </div>
      </div>

      {/* Confirm Reset Modal */}
      {confirmResetAll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#171C19] p-6 border border-black/10 dark:border-white/10 space-y-4">
            <h3 className="font-display text-lg font-bold">Reset to Default Vusani?</h3>
            <p className="text-xs opacity-80 leading-relaxed">
              This will restore Default Forest Green colours, Friend Mode, home layout, and bottom bar tabs. Your sales, ventures, planner, credits, Mukando, and streaks will NOT be deleted!
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleFullReset}
                className="flex-1 py-2.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold"
              >
                Yes, Reset Layout &amp; Settings
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetAll(false)}
                className="px-4 py-2.5 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
