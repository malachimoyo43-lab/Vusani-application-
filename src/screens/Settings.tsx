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
  FileText,
  HelpCircle,
  LogOut,
  MessageCircle,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { APP_CONFIG, clearNonEssentialCache, formatStorageUsed } from '../lib/config.ts';
import { getUserMemory, saveUserMemory } from '../lib/assistantMemory.ts';
import { analyzeScamRisk, ScamAnalysis } from '../lib/decisionHelper.ts';
import { getLocalFinanceData, getLocalWorkspace, saveLocalWorkspace } from '../lib/offlineStore.ts';
import { useOnlineDiagnostics } from '../lib/online.ts';
import { getWifiOnlyUploads, setWifiOnlyUploads } from '../lib/swrCache.ts';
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
import { BrandSystemPreview } from '../components/BrandSystemPreview.tsx';
import { getStreakState } from '../lib/streaks.ts';
import { getTalkMode, setTalkMode, TalkLanguage, TalkMode } from '../lib/talkMode.ts';
import { getDataUsageStats, saveDataUsageStats } from '../lib/videoQuality.ts';
import { speakNaturally, stopSpeaking, VOICE_PERSONA_OPTIONS } from '../lib/voice.ts';
import { contactSupport, shareToWhatsApp } from '../lib/whatsapp.ts';
import { getTapOrigin } from '../lib/motion.ts';
import { revokeAiConsent } from '../components/AIConsentModal.tsx';
import {
  BottomSheet,
  Card,
  GhostButton,
  Input,
  PrimaryButton,
  ScreenHeader,
  Select,
  Textarea,
} from '../components/DesignSystem.tsx';
import { ScrollReveal } from '../components/MotionPrimitives.tsx';

const ALL_NAV_CHOICES = [
  { path: '/', label: 'Home' },
  { path: '/ai', label: 'AI' },
  { path: '/market', label: 'Marketplace' },
  { path: '/reels', label: 'Reels' },
  { path: '/tutorials', label: 'Tutorials' },
  { path: '/wallet', label: 'Wallet' },
  { path: '/studios', label: 'Studios' },
  { path: '/jobs', label: 'Jobs' },
  { path: '/ecosystem', label: 'Mukando' },
  { path: '/planner', label: 'My Day' },
  { path: '/markets', label: 'Markets' },
  { path: '/profile', label: 'Profile' },
];

export const SettingsScreen: React.FC = () => {
  const { profile, refreshWorkspace, logout, notify } = useAuth();
  const { theme: c, isDark } = useTheme();
  const navigate = useNavigate();
  const { diag, recheck, checking } = useOnlineDiagnostics();
  const subtleBorder = 'var(--border)';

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
  const [resetOrigin, setResetOrigin] = useState('50% 80%');
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deleteOrigin, setDeleteOrigin] = useState('50% 80%');
  const [legalBusy, setLegalBusy] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState<boolean>(Boolean(profile?.marketingOptIn));

  useEffect(() => {
    setMarketingOptIn(Boolean(profile?.marketingOptIn));
  }, [profile?.marketingOptIn]);

  const handleToggleMarketing = async () => {
    const next = !marketingOptIn;
    setMarketingOptIn(next);
    try {
      await apiFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ marketingOptIn: next }),
      });
      await refreshWorkspace().catch(() => {});
      notify(next ? 'Marketing updates enabled.' : 'Unsubscribed from marketing messages.', 'info');
    } catch (err: any) {
      setMarketingOptIn(!next);
      notify(err?.message || 'Could not update marketing preference.', 'error');
    }
  };

  const handleExportMyData = async () => {
    setLegalBusy(true);
    try {
      const data = await apiFetch<Record<string, any>>('/api/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vusani-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('Your data export has downloaded as JSON.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not export your data right now.', 'error');
    } finally {
      setLegalBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    setLegalBusy(true);
    try {
      await apiFetch('/api/me', { method: 'DELETE' });
      setConfirmDeleteAccount(false);
      await logout();
      navigate('/');
      notify('Your account has been deleted and profile anonymized.', 'info');
    } catch (err: any) {
      notify(err?.message || 'Could not delete account right now.', 'error');
    } finally {
      setLegalBusy(false);
    }
  };

  useEffect(() => {
    Promise.all([
      checkAppPermission('camera'),
      checkAppPermission('microphone'),
      checkAppPermission('notifications'),
      checkAppPermission('photos'),
    ]).then(([cam, mic, notif, pho]) => {
      setPerms({ camera: cam, microphone: mic, notifications: notif, photos: pho });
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
    notify('Profile & business memory saved.', 'success');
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
      notify('Photo updated.', 'success');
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
      notify('Profile photo saved locally.', 'success');
    };
    reader.readAsDataURL(f);
  };

  const handleRequestPerm = async (name: PermissionName) => {
    const status = await requestAppPermission(name);
    setPerms((p) => ({ ...p, [name]: status }));
    notify(
      status === 'granted'
        ? `${name} permission allowed.`
        : `Enable ${name} in your device settings when ready.`,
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
    notify('Business backup file downloaded.', 'success');
  };

  const handleClearCache = () => {
    const count = clearNonEssentialCache();
    setStorageUsed(formatStorageUsed());
    notify(`Cleared ${count} temporary cache items. Business records are untouched.`, 'success');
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
        notify('Max 6 tabs fit cleanly on mobile.', 'info');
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
    notify('Reset to Default Vusani. Business sales, plans, and streaks stayed intact.', 'success');
  };

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      <ScreenHeader
        title="Settings"
        subtitle={APP_CONFIG.brandSubtitle}
        action={
          <GhostButton compact onClick={() => navigate(-1)}>
            Done
          </GhostButton>
        }
      />

      {/* SECTION A: MY PROFILE */}
      <ScrollReveal>
      <Card>
        <form onSubmit={handleSaveProfileMemory} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[16px] font-semibold flex items-center gap-2" style={{ color: c.text }}>
              <User className="w-4 h-4" style={{ color: c.primary }} />
              Profile & Business Memory
            </h2>
            <div className="flex items-center gap-2">
              {settings.photoDataUrl && (
                <img
                  src={settings.photoDataUrl}
                  alt="Founder"
                  className="w-10 h-10 rounded-full object-cover border"
                  style={{ borderColor: c.primary }}
                />
              )}
              <GhostButton compact onClick={() => handlePickPhoto('camera')}>
                <Camera className="w-3.5 h-3.5" /> Camera
              </GhostButton>
              <label
                className="inline-flex items-center justify-center px-3.5 rounded-[12px] border text-[13px] font-semibold cursor-pointer"
                style={{ height: 40, borderColor: 'var(--border)', color: c.primary }}
              >
                Gallery
                <input type="file" accept="image/*" onChange={handleWebPhotoFile} className="hidden" />
              </label>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                My name
              </label>
              <Input value={mem.fullName} onChange={(e) => setMem({ ...mem, fullName: e.target.value })} />
            </div>
            <div>
              <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                Business name
              </label>
              <Input value={mem.businessName} onChange={(e) => setMem({ ...mem, businessName: e.target.value })} />
            </div>
            <div>
              <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                What I sell
              </label>
              <Input value={mem.whatTheySell} onChange={(e) => setMem({ ...mem, whatTheySell: e.target.value })} />
            </div>
            <div>
              <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                City / location
              </label>
              <Input value={mem.location} onChange={(e) => setMem({ ...mem, location: e.target.value })} />
            </div>
            <div>
              <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                Monthly income goal
              </label>
              <Input
                value={mem.monthlyIncomeGoal}
                onChange={(e) => setMem({ ...mem, monthlyIncomeGoal: e.target.value })}
              />
            </div>
            <div>
              <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                Biggest challenge right now
              </label>
              <Input
                value={mem.biggestChallenge}
                onChange={(e) => setMem({ ...mem, biggestChallenge: e.target.value })}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <PrimaryButton type="submit">
              <CheckCircle2 className="w-4 h-4" /> Save Changes
            </PrimaryButton>
            <GhostButton
              onClick={() => logout()}
              style={{ color: '#B91C1C', borderColor: '#FCA5A5' }}
            >
              <LogOut className="w-4 h-4" /> Log Out
            </GhostButton>
          </div>
        </form>
      </Card>
      </ScrollReveal>

      {/* SECTION B: HOW VUSANI TALKS TO ME */}
      <ScrollReveal delayMs={30}>
      <Card className="space-y-4">
        <h2 className="text-[16px] font-semibold" style={{ color: c.text }}>
          How Vusani Talks To Me
        </h2>

        <div className="grid sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              setTalkMode('friend');
              setTalkModeState('friend');
            }}
            className="p-4 rounded-[16px] border text-left cursor-pointer transition-colors duration-200"
            style={{
              borderColor: talkMode === 'friend' ? c.primary : subtleBorder,
              backgroundColor: talkMode === 'friend' ? `${c.primary}14` : undefined,
            }}
          >
            <p className="text-[14px] font-semibold" style={{ color: talkMode === 'friend' ? c.primary : c.text }}>
              Friend Mode (Default)
            </p>
            <p className="text-[12px] mt-0.5" style={{ color: c.grey }}>
              Simple words, encouraging tone, local mix
            </p>
          </button>
          <button
            type="button"
            onClick={() => {
              setTalkMode('professional');
              setTalkModeState('professional');
            }}
            className="p-4 rounded-[16px] border text-left cursor-pointer transition-colors duration-200"
            style={{
              borderColor: talkMode === 'professional' ? c.primary : subtleBorder,
              backgroundColor: talkMode === 'professional' ? `${c.primary}14` : undefined,
            }}
          >
            <p
              className="text-[14px] font-semibold"
              style={{ color: talkMode === 'professional' ? c.primary : c.text }}
            >
              Professional Mode
            </p>
            <p className="text-[12px] mt-0.5" style={{ color: c.grey }}>
              Formal business English for banks and reports
            </p>
          </button>
        </div>

        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
              Language
            </label>
            <Select
              value={settings.language}
              onChange={(e) => handleUpdateSettings({ language: e.target.value as TalkLanguage })}
            >
              <option value="mix">Mixed (Eng + Shona/Ndebele)</option>
              <option value="english">English</option>
              <option value="shona">Shona Mix</option>
              <option value="ndebele">Ndebele Mix</option>
            </Select>
          </div>
          <div>
            <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
              Answer length
            </label>
            <Select
              value={settings.answerLength}
              onChange={(e) => handleUpdateSettings({ answerLength: e.target.value as any })}
            >
              <option value="short">Short</option>
              <option value="medium">Medium</option>
              <option value="long">Long</option>
            </Select>
          </div>
          <div>
            <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
              Voice speed ({settings.voiceSpeed}x)
            </label>
            <input
              type="range"
              min="0.7"
              max="1.4"
              step="0.1"
              value={settings.voiceSpeed}
              onChange={(e) => handleUpdateSettings({ voiceSpeed: Number(e.target.value) })}
              className="mt-4 w-full"
            />
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
              Natural voice speaker
            </label>
            <Select
              value={settings.voicePersona}
              onChange={(e) => handleUpdateSettings({ voicePersona: e.target.value as VoicePersona })}
            >
              {VOICE_PERSONA_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} — {v.description}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
              AI engine sourcing
            </label>
            <Select
              value={settings.aiSourcePreference}
              onChange={(e) => handleUpdateSettings({ aiSourcePreference: e.target.value as AiSourcePreference })}
            >
              <option value="auto">Auto (Online + Offline Fallback)</option>
              <option value="opensource">Open-Source + Local Brain</option>
              <option value="offline">Offline Local Brain</option>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
          <label
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[14px] border cursor-pointer"
            style={{ borderColor: subtleBorder }}
          >
            <input
              type="checkbox"
              checked={settings.simpleWordsOnly}
              onChange={(e) => handleUpdateSettings({ simpleWordsOnly: e.target.checked })}
            />
            Simple words only
          </label>
          <label
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[14px] border cursor-pointer"
            style={{ borderColor: subtleBorder }}
          >
            <input
              type="checkbox"
              checked={settings.voiceEnabled}
              onChange={(e) => handleUpdateSettings({ voiceEnabled: e.target.checked })}
            />
            Voice reading on
          </label>
          <label
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[14px] border cursor-pointer"
            style={{ borderColor: subtleBorder }}
          >
            <input
              type="checkbox"
              checked={settings.autoSpeakReplies}
              onChange={(e) => handleUpdateSettings({ autoSpeakReplies: e.target.checked })}
            />
            Auto-read replies
          </label>
          <GhostButton
            compact
            onClick={() => {
              stopSpeaking();
              speakNaturally(
                `Hello ${mem.fullName || 'there'}. This is Vusani speaking in your selected voice.`,
                {
                  force: true,
                  expressive: true,
                  voice: settings.voicePersona,
                  onStart: (eng) =>
                    notify(
                      eng === 'device-natural'
                        ? 'Playing device offline voice.'
                        : `Playing voice (${eng}).`,
                      'info'
                    ),
                }
              );
            }}
          >
            Test AI Voice
          </GhostButton>
        </div>
      </Card>
      </ScrollReveal>

      {/* SECTION C: MY DAY + NOTIFICATIONS + PERMISSIONS */}
      <ScrollReveal delayMs={50}>
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[16px] font-semibold flex items-center gap-2" style={{ color: c.text }}>
            <Bell className="w-4 h-4" style={{ color: c.primary }} />
            Reminders, Streaks ({streak.currentStreak}d) & Permissions
          </h2>
          <GhostButton
            compact
            onClick={async () => {
              const r = await sendTestFriendNotification();
              notify(r.message, r.sent ? 'success' : 'info');
            }}
          >
            Test Notification
          </GhostButton>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 text-[13px]">
          {[
            { key: 'streakReminderEnabled', label: 'Daily 8am streak reminder' },
            { key: 'morningGreetingEnabled', label: 'Morning plan greeting' },
            { key: 'eveningCheckInEnabled', label: 'Evening 7pm sales check-in' },
            { key: 'plannerReminderEnabled', label: '30m planner reminders' },
            { key: 'businessTipsEnabled', label: 'Smart business nudges' },
          ].map((row) => (
            <label
              key={row.key}
              className="flex items-center justify-between px-3.5 py-3 rounded-[14px] border cursor-pointer"
              style={{ borderColor: subtleBorder }}
            >
              <span className="font-medium">{row.label}</span>
              <input
                type="checkbox"
                checked={Boolean((settings as any)[row.key])}
                onChange={(e) => handleUpdateSettings({ [row.key]: e.target.checked } as any)}
              />
            </label>
          ))}
          <div
            className="flex items-center justify-between px-3.5 py-2.5 rounded-[14px] border"
            style={{ borderColor: subtleBorder }}
          >
            <span className="font-medium">Morning time</span>
            <input
              type="time"
              value={settings.morningTime}
              onChange={(e) => handleUpdateSettings({ morningTime: e.target.value })}
              className="rounded-lg border px-2 py-1 bg-transparent"
              style={{ borderColor: 'var(--border)' }}
            />
          </div>
        </div>

        <div className="pt-3 border-t space-y-2.5" style={{ borderColor: subtleBorder }}>
          <p className="text-[13px] font-semibold">Device Permissions</p>
          <div className="grid sm:grid-cols-2 gap-2.5 text-[13px]">
            {(['camera', 'microphone', 'notifications', 'photos'] as PermissionName[]).map((perm) => (
              <div
                key={perm}
                className="flex items-center justify-between px-3.5 py-2.5 rounded-[14px] border"
                style={{ borderColor: subtleBorder }}
              >
                <span className="capitalize font-medium">
                  {perm}:{' '}
                  <span style={{ color: perms[perm] === 'granted' ? c.primary : c.grey }}>
                    {perms[perm]}
                  </span>
                </span>
                <GhostButton compact onClick={() => handleRequestPerm(perm)}>
                  {perms[perm] === 'granted' ? 'Allowed' : 'Allow'}
                </GhostButton>
              </div>
            ))}
          </div>
        </div>
      </Card>
      </ScrollReveal>

      {/* SECTION D: APP, DATA & CUSTOMIZATION */}
      <ScrollReveal delayMs={70}>
      <Card className="space-y-4">
        <h2 className="text-[16px] font-semibold flex items-center gap-2" style={{ color: c.text }}>
          <Database className="w-4 h-4" style={{ color: c.primary }} />
          App, Data Saver & Layout
        </h2>

        <div className="grid sm:grid-cols-3 gap-3 text-[13px]">
          <div className="p-3.5 rounded-[14px] border space-y-1" style={{ borderColor: subtleBorder }}>
            <p className="text-[12px]" style={{ color: c.grey }}>
              Connection
            </p>
            <p className="font-semibold">{diag.label}</p>
            <button
              type="button"
              onClick={() => recheck()}
              className="text-[12px] font-semibold hover:underline cursor-pointer"
              style={{ color: c.primary }}
            >
              {checking ? 'Checking...' : 'Check now'}
            </button>
          </div>
          <div className="p-3.5 rounded-[14px] border space-y-1" style={{ borderColor: subtleBorder }}>
            <p className="text-[12px]" style={{ color: c.grey }}>
              Storage used
            </p>
            <p className="font-semibold">{storageUsed}</p>
            <p className="text-[12px]" style={{ color: c.grey }}>
              Version {APP_CONFIG.version}
            </p>
          </div>
          <div className="p-3.5 rounded-[14px] border space-y-1" style={{ borderColor: subtleBorder }}>
            <p className="text-[12px]" style={{ color: c.grey }}>
              Video quality
            </p>
            <Select
              value={dataStats.watchQuality}
              onChange={(e) => setDataStats(saveDataUsageStats({ watchQuality: e.target.value as any }))}
              style={{ height: 40 }}
            >
              <option value="auto">Auto (Mobile Saver)</option>
              <option value="360p">360p Low Data</option>
              <option value="480p">480p Balanced</option>
              <option value="720p">720p HD</option>
              <option value="audio">Audio Only</option>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5 text-[13px]">
          <label
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[14px] border cursor-pointer"
            style={{ borderColor: subtleBorder }}
          >
            <input
              type="checkbox"
              checked={settings.alwaysOfflineMode}
              onChange={(e) => {
                handleUpdateSettings({ alwaysOfflineMode: e.target.checked });
                recheck();
              }}
            />
            Always offline mode
          </label>
          <label
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[14px] border cursor-pointer"
            style={{ borderColor: subtleBorder }}
          >
            <input
              type="checkbox"
              defaultChecked={getWifiOnlyUploads()}
              onChange={(e) => {
                setWifiOnlyUploads(e.target.checked);
                notify(e.target.checked ? 'Video uploads set to Wi-Fi only' : 'Video uploads allowed on mobile data', 'info');
              }}
            />
            Wi-Fi only video uploads
          </label>
          <label
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[14px] border cursor-pointer"
            style={{ borderColor: subtleBorder }}
          >
            <input
              type="checkbox"
              checked={settings.darkMode}
              onChange={(e) =>
                handleUpdateSettings({
                  appearanceMode: e.target.checked ? 'dark' : 'light',
                  darkMode: e.target.checked,
                })
              }
            />
            Dark mode
          </label>
          <label
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[14px] border cursor-pointer"
            style={{ borderColor: subtleBorder }}
          >
            <input
              type="checkbox"
              checked={funPrefs.funAnimations}
              onChange={(e) => setFunPrefs(saveFunPrefs({ funAnimations: e.target.checked }))}
            />
            Fun animations
          </label>
          <label
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[14px] border cursor-pointer"
            style={{ borderColor: subtleBorder }}
          >
            <input
              type="checkbox"
              checked={funPrefs.emojiMode}
              onChange={(e) => setFunPrefs(saveFunPrefs({ emojiMode: e.target.checked }))}
            />
            Emoji mode
          </label>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <PrimaryButton onClick={handleExportAllData}>
            <Download className="w-4 h-4" /> Export Business Backup
          </PrimaryButton>
          <GhostButton onClick={handleClearCache}>
            <Trash2 className="w-4 h-4" /> Clear Cache
          </GhostButton>
        </div>

        <div className="space-y-4 pt-4 border-t" style={{ borderColor: subtleBorder }}>
          <PickFeaturesScreen
            embedded
            initialPicked={pickedFeatures}
            onChange={(ids) => {
              const saved = savePickedFeatures(ids);
              setPickedFeatures(saved);
            }}
          />
          <div className="pt-3 border-t" style={{ borderColor: subtleBorder }}>
            <ThemePickerStep
              embedded
              pickedFeatureIds={pickedFeatures}
              initialTheme={themeConfig}
              initialDarkMode={settings.darkMode}
              onInstantChange={(theme, nextDark) => {
                const savedTheme = saveThemeConfig(theme);
                setThemeConfig(savedTheme);
                handleUpdateSettings({
                  appearanceMode: nextDark ? 'dark' : 'light',
                  darkMode: nextDark,
                });
              }}
            />
          </div>
          <div className="pt-3 border-t" style={{ borderColor: subtleBorder }}>
            <BrandSystemPreview />
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 pt-3 border-t" style={{ borderColor: subtleBorder }}>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5" style={{ color: c.primary }} /> Home screen order
              </p>
              <button
                type="button"
                onClick={() => {
                  resetHomeLayoutOnly();
                  setHomeLayout(getHomeLayout());
                  notify('Home layout reset.', 'info');
                }}
                className="text-[12px] font-semibold hover:underline cursor-pointer"
                style={{ color: c.primary }}
              >
                Reset layout
              </button>
            </div>
            <div className="space-y-1.5">
              {homeLayout.map((sec, idx) => (
                <div
                  key={sec.id}
                  className="flex items-center justify-between px-3 py-2 rounded-[14px] border text-[13px]"
                  style={{ borderColor: subtleBorder }}
                >
                  <label className="flex items-center gap-2 cursor-pointer">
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
                    <button
                      type="button"
                      onClick={() => moveHomeSection(idx, -1)}
                      aria-label={`Move ${sec.label} up`}
                      className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveHomeSection(idx, 1)}
                      aria-label={`Move ${sec.label} down`}
                      className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold">Bottom bar tabs (4–6 pinned)</p>
              <button
                type="button"
                onClick={() => {
                  resetBottomNavOnly();
                  setNavConfig(getBottomNavConfig());
                  notify('Bottom bar tabs reset.', 'info');
                }}
                className="text-[12px] font-semibold hover:underline cursor-pointer"
                style={{ color: c.primary }}
              >
                Reset tabs
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {ALL_NAV_CHOICES.map((t) => {
                const active = navConfig.pinnedTabs.includes(t.path);
                return (
                  <button
                    key={t.path}
                    type="button"
                    onClick={() => toggleBottomNavPath(t.path)}
                    className="px-3 rounded-full text-[12px] font-medium border cursor-pointer transition-colors duration-200"
                    style={{
                      height: 36,
                      backgroundColor: active ? `${c.primary}1F` : 'transparent',
                      color: active ? c.primary : c.text,
                      borderColor: active ? `${c.primary}55` : 'var(--border)',
                    }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="pt-3 flex flex-wrap gap-2">
              <GhostButton
                compact
                onClick={() => {
                  resetThemeOnly();
                  setSettings(getSettings());
                  setThemeConfig(getThemeConfig());
                  notify('Colours restored to default.', 'info');
                }}
              >
                Reset colours
              </GhostButton>
              <GhostButton
                compact
                onClick={(e) => {
                  setResetOrigin(getTapOrigin(e.currentTarget));
                  setConfirmResetAll(true);
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset defaults
              </GhostButton>
            </div>
          </div>
        </div>
      </Card>
      </ScrollReveal>

      {/* SECTION E: HELP, SCAM CHECKER & SUPPORT */}
      <ScrollReveal delayMs={90}>
      <Card className="space-y-4">
        <h2 className="text-[16px] font-semibold flex items-center gap-2" style={{ color: c.text }}>
          <HelpCircle className="w-4 h-4" style={{ color: c.primary }} />
          Help, Scam Checker & Support
        </h2>

        <div className="p-4 rounded-[16px] border space-y-3" style={{ borderColor: subtleBorder }}>
          <p className="text-[14px] font-semibold flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            Scam Checker
          </p>
          <Textarea
            rows={2}
            value={scamInput}
            onChange={(e) => setScamInput(e.target.value)}
            placeholder='Paste any WhatsApp message or pitch (e.g. "Pay $20 registration fee to start job...")'
          />
          <PrimaryButton
            onClick={() => {
              if (!scamInput.trim()) return;
              setScamResult(analyzeScamRisk(scamInput, talkMode));
            }}
          >
            Check Message
          </PrimaryButton>

          {scamResult && (
            <div
              className="p-3.5 rounded-[14px] border text-[13px] space-y-1.5"
              style={{ borderColor: subtleBorder }}
            >
              <p className="font-semibold">{scamResult.verdictLabel}</p>
              {scamResult.redFlags.map((rf, i) => (
                <p key={i}>• {rf}</p>
              ))}
              <p style={{ color: c.grey }}>{scamResult.advice}</p>
              <button
                type="button"
                onClick={() => shareToWhatsApp(scamResult.whatsappReportText)}
                className="font-semibold inline-flex items-center gap-1 hover:underline cursor-pointer"
                style={{ color: c.primary }}
              >
                <MessageCircle className="w-3.5 h-3.5" /> Warn friends on WhatsApp
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
          <div>
            <p className="font-semibold">Vusani Support</p>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5" style={{ color: c.grey }}>
              <a
                href={`mailto:${APP_CONFIG.supportEmail}`}
                className="font-medium hover:underline"
                style={{ color: c.primary }}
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
          <GhostButton compact onClick={() => contactSupport('Help from Vusani Settings')}>
            <MessageCircle className="w-4 h-4" /> WhatsApp Support
          </GhostButton>
        </div>
      </Card>
      </ScrollReveal>

      {/* SECTION F: LEGAL, PRIVACY & ACCOUNT DATA */}
      <ScrollReveal delayMs={110}>
      <Card className="space-y-4">
        <h2 className="text-[16px] font-semibold flex items-center gap-2" style={{ color: c.text }}>
          <ShieldCheck className="w-4 h-4" style={{ color: c.primary }} />
          Legal, Privacy & Account Data
        </h2>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {(
            [
              { tab: 'privacy', label: 'Privacy Policy' },
              { tab: 'terms', label: 'Terms of Service' },
              { tab: 'refunds', label: 'Refund Policy' },
              { tab: 'cookies', label: 'Cookies & Storage' },
              { tab: 'sdks', label: 'Third-Party SDKs' },
              { tab: 'business', label: 'Business Details' },
            ] as const
          ).map((item) => (
            <button
              key={item.tab}
              type="button"
              onClick={() => navigate(`/legal?tab=${item.tab}`)}
              className="min-h-[44px] px-3.5 py-2.5 rounded-[14px] border hover:bg-black/5 dark:hover:bg-white/5 text-left text-[13px] font-medium flex items-center gap-2 transition-colors duration-200 cursor-pointer"
              style={{ borderColor: subtleBorder, color: c.text }}
            >
              <FileText className="w-4 h-4 shrink-0" style={{ color: c.primary }} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div
          className="flex items-center justify-between gap-4 p-4 rounded-[16px] border"
          style={{ borderColor: subtleBorder }}
        >
          <div className="min-w-0">
            <p className="text-[14px] font-semibold">Marketing emails & tips</p>
            <p className="text-[12px] mt-0.5" style={{ color: c.grey }}>
              Separate from essential order receipts and delivery updates. Turn off anytime.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={marketingOptIn}
            aria-label="Toggle marketing emails and tips"
            onClick={handleToggleMarketing}
            className="min-h-[32px] w-14 rounded-full p-1 transition-colors duration-200 ease-out shrink-0 cursor-pointer"
            style={{ backgroundColor: marketingOptIn ? c.primary : isDark ? 'rgba(255,255,255,0.2)' : '#DDE5DF' }}
          >
            <span
              className={`block w-6 h-6 rounded-full bg-white shadow transition-transform duration-200 ease-out ${
                marketingOptIn ? 'translate-x-6' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <PrimaryButton disabled={legalBusy} onClick={handleExportMyData}>
            <Download className="w-4 h-4" /> Export My Data (JSON)
          </PrimaryButton>
          <GhostButton
            onClick={() => {
              revokeAiConsent();
              notify('AI privacy permission reset. You will be asked again next time you use AI.', 'info');
            }}
          >
            Reset AI Permission
          </GhostButton>
          <GhostButton
            disabled={legalBusy}
            onClick={(e) => {
              setDeleteOrigin(getTapOrigin(e.currentTarget));
              setConfirmDeleteAccount(true);
            }}
            style={{ color: '#B91C1C', borderColor: '#FCA5A5' }}
          >
            <Trash2 className="w-4 h-4" /> Delete Account
          </GhostButton>
        </div>
      </Card>
      </ScrollReveal>

      {/* Confirm Reset BottomSheet */}
      <BottomSheet
        open={confirmResetAll}
        onClose={() => setConfirmResetAll(false)}
        title="Reset to Default Vusani?"
        origin={resetOrigin}
      >
        <p className="text-[14px] leading-relaxed" style={{ color: c.grey }}>
          This restores default colours, Friend Mode, home layout, and bottom bar tabs. Your sales, ventures, planner, credits, Mukando, and streaks will not be deleted.
        </p>
        <div className="flex gap-2.5">
          <PrimaryButton fullWidth onClick={handleFullReset}>
            Yes, Reset
          </PrimaryButton>
          <GhostButton onClick={() => setConfirmResetAll(false)}>Cancel</GhostButton>
        </div>
      </BottomSheet>

      {/* Confirm Delete Account BottomSheet */}
      <BottomSheet
        open={confirmDeleteAccount}
        onClose={() => setConfirmDeleteAccount(false)}
        title="Delete Your Account?"
        origin={deleteOrigin}
      >
        <p className="text-[14px] leading-relaxed" style={{ color: c.grey }}>
          This permanently removes your profile access and anonymizes your personal details. Legally required order and payment records are retained solely for tax and accounting compliance.
        </p>
        <div className="flex gap-2.5">
          <PrimaryButton
            fullWidth
            disabled={legalBusy}
            onClick={handleDeleteAccount}
            style={{ backgroundColor: '#DC2626', color: '#FFFFFF' }}
          >
            {legalBusy ? 'Deleting...' : 'Delete Account'}
          </PrimaryButton>
          <GhostButton disabled={legalBusy} onClick={() => setConfirmDeleteAccount(false)}>
            Cancel
          </GhostButton>
        </div>
      </BottomSheet>
    </div>
  );
};
