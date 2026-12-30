import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  CloudOff,
  Download,
  ExternalLink,
  Lock,
  Plus,
  Search,
  Share2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { API_BASE, apiCall, apiFetch, buildAuthHeaders, isBackendUnavailableError } from '../lib/api.ts';
import { touchStreak } from '../lib/streaks.ts';
import { readSwrCache, useDebouncedValue, writeSwrCache } from '../lib/swrCache.ts';
import { shareToWhatsApp } from '../lib/whatsapp.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import {
  SEED_TUTORIALS,
  TUTORIAL_CATEGORIES,
  type RichTutorial,
  type TutorialCategory,
} from '../data/tutorialsSeed.ts';
import {
  addLocalTutorialRequest,
  getOfflineTutorials,
  getProgressPercent,
  getTutorialProgress,
  getTutorialProgressMap,
  isTutorialSavedOffline,
  saveTutorialProgress,
  toggleSaveTutorialOffline,
  type TutorialProgressMap,
} from '../lib/tutorialProgress.ts';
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
import { NumberCountUp, ScrollReveal } from '../components/MotionPrimitives.tsx';

export const TutorialsScreen: React.FC = () => {
  const { notify, profile } = useAuth();
  const { theme: c, isDark, logoTokens } = useTheme();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [query, setQuery] = useState('');
  const debouncedQuery = useDebouncedValue(query, 250);
  const [category, setCategory] = useState<'All' | TutorialCategory>('All');
  const [priceFilter, setPriceFilter] = useState<'all' | 'free' | 'paid'>('all');
  const [sortBy, setSortBy] = useState<'beginner' | 'shortest' | 'xp'>('beginner');
  const [visibleCount, setVisibleCount] = useState(10);

  const [dbTutorials, setDbTutorials] = useState<RichTutorial[]>(() => {
    const cached = readSwrCache<RichTutorial[]>('tutorials_list');
    return cached?.data || [];
  });
  const [paynowConfigured, setPaynowConfigured] = useState(false);
  const [progressMap, setProgressMap] = useState<TutorialProgressMap>(() => getTutorialProgressMap());
  const [offlineIds, setOfflineIds] = useState<string[]>(() => Object.keys(getOfflineTutorials()));

  // Active Tutorial Player state
  const [activeTut, setActiveTut] = useState<RichTutorial | null>(null);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [certificateCat, setCertificateCat] = useState<TutorialCategory | null>(null);

  // Paid course Paynow checkout state
  const [checkoutTut, setCheckoutTut] = useState<RichTutorial | null>(null);
  const [payMethod, setPayMethod] = useState<'ecocash' | 'onemoney' | 'innbucks' | 'paynow'>('ecocash');
  const [payPhone, setPayPhone] = useState('');
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [pendingPay, setPendingPay] = useState<{
    reference: string;
    instructions: string;
    browserUrl?: string | null;
  } | null>(null);
  const [polling, setPolling] = useState(false);

  // Request Tutorial sheet state
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestTopic, setRequestTopic] = useState('');
  const [requestCategory, setRequestCategory] = useState<string>('Money');
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestCount, setRequestCount] = useState<number>(0);

  // Creator Tutorial Upload sheet state
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [crTitle, setCrTitle] = useState('');
  const [crSummary, setCrSummary] = useState('');
  const [crDuration, setCrDuration] = useState('5 min');
  const [crType, setCrType] = useState<'free' | 'paid'>('paid');
  const [crPrice, setCrPrice] = useState('6');
  const [crStepsText, setCrStepsText] = useState('');
  const [crBusy, setCrBusy] = useState(false);

  const subtleBorder = isDark ? c.line : '#E8EDE9';

  const loadDbTutorials = useCallback(async () => {
    try {
      const data = await apiFetch<{ tutorials: any[]; paynowConfigured: boolean }>('/api/tutorials');
      setPaynowConfigured(Boolean(data?.paynowConfigured));
      const mapped: RichTutorial[] = (Array.isArray(data?.tutorials) ? data.tutorials : []).map((t) => ({
        id: `db-${t.id}`,
        dbId: Number(t.id),
        title: t.title,
        category: (TUTORIAL_CATEGORIES.includes(t.category) ? t.category : 'Money') as TutorialCategory,
        type: t.type === 'paid' ? 'paid' : 'free',
        priceUsd: Number(t.priceUsd || 0),
        level: t.level === 'Intermediate' ? 'Intermediate' : 'Beginner',
        duration: t.duration || '5 min',
        xpReward: t.type === 'paid' ? 100 : 30,
        instructor: t.instructor || 'Vusani Creator',
        summary: t.summary || '',
        accentHex: '#0A3D2C',
        steps:
          Array.isArray(t.modules) && t.modules[0]?.checklist?.length
            ? t.modules[0].checklist
            : ['Read the lesson overview', 'Apply the steps on your business', 'Record results daily', 'Check your USD/ZiG math', 'Review progress after 7 days'],
        example: {
          heading: 'Practical Zimbabwe takeaway',
          detail: t.summary || 'Test this process on one small batch first before scaling.',
        },
        commonMistake: 'Skipping written tracking — always write costs and income separately.',
        quiz: [
          {
            question: `What is the best first step after reading "${t.title}"?`,
            options: ['Apply one step today and track results', 'Wait 6 months', 'Ignore costs'],
            correctIndex: 0,
            explanation: 'Small daily action builds real profit fast.',
          },
          {
            question: 'Which split applies to Vusani creator courses?',
            options: ['90% creator / 10% orphans', '50/50', '0% creator'],
            correctIndex: 0,
            explanation: 'Creators earn 90% and 10% supports orphans.',
          },
          {
            question: 'Smart way to protect cashflow:',
            options: ['Track USD and ZiG separately', 'Mix personal cash with stock', 'Guess profits'],
            correctIndex: 0,
            explanation: 'Separate books prevent hidden losses.',
          },
        ],
        modules: Array.isArray(t.modules) ? t.modules : [],
        unlocked: Boolean(t.unlocked),
      }));
      setDbTutorials(mapped);
      writeSwrCache('tutorials_list', mapped);
    } catch (err) {
      if (!isBackendUnavailableError(err)) {
        // gracefully rely on seeded + offline tutorials
      }
    }
    apiFetch<{ total?: number }>('/api/tutorials/requests')
      .then((r) => setRequestCount(Number(r?.total || 0)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    void loadDbTutorials();
  }, [loadDbTutorials]);

  useEffect(() => {
    const onProgress = () => setProgressMap(getTutorialProgressMap());
    window.addEventListener('vusani-tutorial-progress', onProgress);
    return () => window.removeEventListener('vusani-tutorial-progress', onProgress);
  }, []);

  // Merge seeded 26+ tutorials with any extra DB-created tutorials
  const allTutorials = useMemo(() => {
    const seen = new Set(SEED_TUTORIALS.map((t) => t.title.toLowerCase()));
    const extras = dbTutorials.filter((d) => !seen.has(d.title.toLowerCase()));
    return [...SEED_TUTORIALS, ...extras];
  }, [dbTutorials]);

  // Deep-link open via /tutorials?id=...
  useEffect(() => {
    const targetId = searchParams.get('id');
    if (!targetId) return;
    const found = allTutorials.find((t) => t.id === targetId);
    if (found) openTutorial(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, allTutorials.length]);

  useEffect(() => {
    setVisibleCount(10);
  }, [debouncedQuery, category, priceFilter, sortBy]);

  const filtered = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const list = allTutorials.filter((t) => {
      const matchCat = category === 'All' || t.category === category;
      const matchPrice = priceFilter === 'all' || t.type === priceFilter;
      const matchQ =
        !q ||
        t.title.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q);
      return matchCat && matchPrice && matchQ;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'beginner') {
        if (a.level !== b.level) return a.level === 'Beginner' ? -1 : 1;
        return a.type === 'free' && b.type !== 'free' ? -1 : 0;
      }
      if (sortBy === 'shortest') {
        return parseInt(a.duration, 10) - parseInt(b.duration, 10);
      }
      return b.xpReward - a.xpReward;
    });
  }, [allTutorials, query, category, priceFilter, sortBy]);

  const recommended = useMemo(() => SEED_TUTORIALS.slice(0, 4), []);

  const openTutorial = (tut: RichTutorial) => {
    const p = getTutorialProgress(tut.id);
    setActiveTut(tut);
    setActiveStepIdx(Math.min(Math.max(0, p.currentStep), Math.max(0, tut.steps.length - 1)));
    setQuizAnswers({});
    setQuizSubmitted(p.quizPassed);
    if (p.status === 'not_started') {
      setProgressMap(
        saveTutorialProgress(tut.id, { ...p, status: 'in_progress', currentStep: p.currentStep })
      );
    }
  };

  const toggleStepTick = (stepIdx: number) => {
    if (!activeTut) return;
    const cur = getTutorialProgress(activeTut.id);
    const exists = cur.tickedSteps.includes(stepIdx);
    const tickedSteps = exists
      ? cur.tickedSteps.filter((i) => i !== stepIdx)
      : [...cur.tickedSteps, stepIdx];
    setActiveStepIdx(stepIdx);
    triggerHaptic('light');
    setProgressMap(
      saveTutorialProgress(activeTut.id, {
        ...cur,
        status: cur.status === 'done' ? 'done' : 'in_progress',
        currentStep: stepIdx,
        tickedSteps,
      })
    );
  };

  const handleSubmitQuiz = () => {
    if (!activeTut) return;
    const correct = activeTut.quiz.reduce(
      (sum, q, idx) => sum + (quizAnswers[idx] === q.correctIndex ? 1 : 0),
      0
    );
    const passed = correct >= 2;
    setQuizSubmitted(true);
    const cur = getTutorialProgress(activeTut.id);
    const nextMap = saveTutorialProgress(activeTut.id, {
      ...cur,
      quizPassed: passed || cur.quizPassed,
      quizScore: Math.max(cur.quizScore, correct),
      status: passed ? 'done' : 'in_progress',
      completedAt: passed ? new Date().toISOString() : cur.completedAt,
      xpClaimed: passed ? true : cur.xpClaimed,
    });
    setProgressMap(nextMap);

    if (passed) {
      triggerHaptic('success');
      if (!cur.xpClaimed) {
        touchStreak(true);
        notify(`Done! +${activeTut.xpReward} XP earned`, 'success');
      } else {
        notify(`Quiz passed (${correct}/3)!`, 'success');
      }

      // Check if ENTIRE category is now complete → award certificate!
      const catTuts = SEED_TUTORIALS.filter((t) => t.category === activeTut.category && t.type === 'free');
      const allCatDone = catTuts.length > 0 && catTuts.every((t) => nextMap[t.id]?.status === 'done');
      if (allCatDone) {
        setCertificateCat(activeTut.category);
      }
    } else {
      notify(`You scored ${correct}/3 — review the answers and retry!`, 'info');
    }
  };

  const handleToggleOffline = (tut: RichTutorial) => {
    const saved = toggleSaveTutorialOffline(tut);
    setOfflineIds(Object.keys(getOfflineTutorials()));
    notify(saved ? 'Saved for offline reading.' : 'Removed from offline library.', 'info');
  };

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requestTopic.trim().length < 3) return;
    setRequestBusy(true);
    try {
      const res = await apiFetch<{ total?: number }>('/api/tutorials/requests', {
        method: 'POST',
        body: JSON.stringify({ topic: requestTopic.trim(), category: requestCategory }),
      });
      if (typeof res?.total === 'number') setRequestCount(res.total);
    } catch {
      // backup locally
    } finally {
      addLocalTutorialRequest(requestTopic.trim(), requestCategory);
      notify('Tutorial request submitted.', 'success');
      setRequestTopic('');
      setRequestOpen(false);
      setRequestBusy(false);
    }
  };

  const handleCreatorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const steps = crStepsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (steps.length < 5 || steps.length > 8) {
      notify('Add between 5 and 8 checklist steps (one per line).', 'error');
      return;
    }
    const price = crType === 'paid' ? Number(crPrice) : 0;
    if (crType === 'paid' && (!Number.isFinite(price) || price < 5 || price > 10)) {
      notify('Paid full courses must be priced between $5 and $10 USD.', 'error');
      return;
    }
    setCrBusy(true);
    try {
      await apiCall('/api/tutorials', {
        title: crTitle.trim(),
        summary: crSummary.trim(),
        duration: crDuration.trim() || '5 min',
        type: crType,
        priceUsd: price,
        steps,
      });
      notify('Tutorial submitted for Vusani review (90/10 split on paid sales).', 'success');
      setCrTitle('');
      setCrSummary('');
      setCrStepsText('');
      setCreatorOpen(false);
      void loadDbTutorials();
    } catch (err: any) {
      notify(err?.message || 'Sign in as an approved creator to submit.', 'error');
    } finally {
      setCrBusy(false);
    }
  };

  const handlePayCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutTut) return;
    setPayError(null);
    if (!checkoutTut.dbId) {
      setPayError('Paid checkout requires a live Paynow course ID configured on the server.');
      return;
    }
    setPaying(true);
    try {
      const res = await fetch(`${API_BASE}/api/tutorials/paynow`, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          tutorialId: checkoutTut.dbId,
          phone: payPhone.trim(),
          method: payMethod,
        }),
      });
      const payment = await res.json().catch(() => ({}));
      if (!res.ok || !payment.success) {
        throw new Error(payment.error || 'Payment failed.');
      }
      setPendingPay({
        reference: payment.reference,
        instructions: payment.instructions,
        browserUrl: payment.browserUrl,
      });
    } catch (err: any) {
      setPayError(err?.message || 'Payment failed.');
    } finally {
      setPaying(false);
    }
  };

  const handleVerifyCourse = async () => {
    if (!pendingPay) return;
    setPolling(true);
    setPayError(null);
    try {
      const data = await apiCall<{ paid: boolean; status: string; error?: string }>(
        '/api/tutorials/paynow/poll',
        { reference: pendingPay.reference }
      );
      if (data.paid) {
        notify('Course unlocked.', 'success');
        setPendingPay(null);
        setCheckoutTut(null);
        await loadDbTutorials();
      } else if (data.status === 'failed') {
        setPayError(data.error || 'Payment failed.');
        setPendingPay(null);
      } else {
        setPayError('Waiting for EcoCash/Paynow approval on your phone.');
      }
    } catch (err: any) {
      setPayError(err?.message || 'Could not verify payment.');
    } finally {
      setPolling(false);
    }
  };

  const activeProg = activeTut ? progressMap[activeTut.id] || getTutorialProgress(activeTut.id) : null;
  const activePct = activeTut ? getProgressPercent(activeTut, activeProg || undefined) : 0;

  return (
    <div className="space-y-4 pb-28 min-w-0">
      <ScreenHeader
        title="Tutorials"
        subtitle="Practical guides, checklists, pricing examples, and quizzes."
        subdivision="learn"
        action={
          <GhostButton compact onClick={() => setCreatorOpen(true)}>
            <Upload className="w-4 h-4" /> Submit
          </GhostButton>
        }
      />

      {/* Search + Sort row */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: c.grey }}
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tutorials (e.g. broilers, EcoCash, scones)..."
            className="pl-10 border-transparent"
            style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#ECEAE3', borderColor: 'transparent' }}
          />
        </div>
        <div className="flex gap-2 shrink-0">
          <Select
            value={priceFilter}
            onChange={(e) => setPriceFilter(e.target.value as any)}
            aria-label="Filter free or exclusive"
            className="w-[126px]"
          >
            <option value="all">All</option>
            <option value="free">Free</option>
            <option value="paid">Exclusive</option>
          </Select>
          <Select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            aria-label="Sort tutorials"
            className="w-[144px]"
          >
            <option value="beginner">Beginner first</option>
            <option value="shortest">Shortest</option>
            <option value="xp">Most XP</option>
          </Select>
        </div>
      </div>

      {/* Category Chips — single horizontal scroll row with edge fade */}
      <div
        className="flex gap-2 overflow-x-auto pb-1 no-scrollbar"
        style={{
          maskImage: 'linear-gradient(to right, black 90%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to right, black 90%, transparent 100%)',
        }}
      >
        {TUTORIAL_CATEGORIES.map((cat) => {
          const active = category === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className="h-[38px] px-4 rounded-full text-[13px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              style={{
                backgroundColor: active ? logoTokens.logoBg : isDark ? c.card : '#FFFFFF',
                color: active ? '#FFFFFF' : c.text,
                borderWidth: 1,
                borderStyle: 'solid',
                borderColor: active ? logoTokens.logoBg : subtleBorder,
              }}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* Compact open summary band */}
      <div
        className="flex items-center gap-6 sm:gap-10 py-3 border-y"
        style={{ borderColor: subtleBorder }}
      >
        <div>
          <p className="text-[12px] font-medium" style={{ color: c.grey }}>Guides</p>
          <p className="text-[20px] font-semibold font-mono-num tracking-[-0.02em]" style={{ color: c.text }}>
            <NumberCountUp value={allTutorials.length} />
          </p>
        </div>
        <div>
          <p className="text-[12px] font-medium" style={{ color: c.grey }}>Completed</p>
          <p className="text-[20px] font-semibold font-mono-num tracking-[-0.02em]" style={{ color: c.primary }}>
            <NumberCountUp value={Object.values(progressMap).filter((p) => p?.status === 'done').length} />
          </p>
        </div>
        <div>
          <p className="text-[12px] font-medium" style={{ color: c.grey }}>Saved offline</p>
          <p className="text-[20px] font-semibold font-mono-num tracking-[-0.02em]" style={{ color: c.text }}>
            <NumberCountUp value={offlineIds.length} />
          </p>
        </div>
      </div>

      {/* Tutorial Grid — Empty state NEVER blank */}
      {filtered.length === 0 ? (
        <div className="space-y-4">
          <Card className="text-center space-y-3 py-6">
            <BookOpen className="w-8 h-8 mx-auto" style={{ color: c.primary }} />
            <div className="space-y-1">
              <p className="text-[16px] font-semibold" style={{ color: c.text }}>
                No exact match for &ldquo;{query || category}&rdquo;
              </p>
              <p className="text-[13px]" style={{ color: c.grey }}>
                Request this topic so our team can build it{requestCount > 0 ? ` (${requestCount} community requests logged)` : ''}.
              </p>
            </div>
            <PrimaryButton onClick={() => { setRequestTopic(query); setRequestOpen(true); }}>
              <Plus className="w-4 h-4" /> Request Tutorial
            </PrimaryButton>
          </Card>

          <div className="space-y-2.5">
            <p className="text-[15px] font-semibold" style={{ color: c.text }}>
              Recommended for you
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              {recommended.map((tut) => (
                <Card key={tut.id} className="space-y-2">
                  <p className="text-[15px] font-semibold" style={{ color: c.text }}>
                    {tut.title}
                  </p>
                  <p className="text-[12px]" style={{ color: c.grey }}>
                    {tut.category} · {tut.duration} · +{tut.xpReward} XP
                  </p>
                  <GhostButton compact onClick={() => openTutorial(tut)}>
                    Open Tutorial
                  </GhostButton>
                </Card>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <ScrollReveal>
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filtered.slice(0, visibleCount).map((tut) => {
              const p = progressMap[tut.id];
              const pct = getProgressPercent(tut, p);
              const isPaid = tut.type === 'paid' && tut.priceUsd > 0;
              const savedOffline = offlineIds.includes(tut.id);
              const statusLabel =
                p?.status === 'done'
                  ? 'Done ✓'
                  : p?.status === 'in_progress'
                    ? `In progress ${pct}%`
                    : 'Not started';

              return (
                <Card key={tut.id} className="flex flex-col justify-between gap-3 p-0 overflow-hidden">
                  {/* Thumbnail banner */}
                  <div
                    className="p-3.5 text-white flex flex-col justify-between gap-4"
                    style={{ backgroundColor: tut.accentHex }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="px-2.5 py-0.5 rounded-full text-[11px] font-bold"
                        style={{
                          backgroundColor: isPaid ? '#A8C61A' : 'rgba(255,255,255,0.2)',
                          color: isPaid ? '#0A3D2C' : '#FFFFFF',
                        }}
                      >
                        {isPaid ? `Exclusive · $${tut.priceUsd.toFixed(0)}` : 'Free'}
                      </span>
                    <span className="text-[11px] font-bold font-mono-num text-[#A8C61A]">
                      +{tut.xpReward} XP
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-white/90">
                    <span>{tut.category} · {tut.level}</span>
                    <span className="inline-flex items-center gap-1 font-mono-num">
                      <Clock className="w-3 h-3" /> {tut.duration}
                    </span>
                  </div>
                </div>

                {/* Body */}
                <div className="px-4 pb-4 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <h3 className="text-[16px] font-semibold leading-snug" style={{ color: c.text }}>
                      {tut.title}
                    </h3>
                    <p className="text-[12px] line-clamp-2" style={{ color: c.grey }}>
                      {tut.summary}
                    </p>
                  </div>

                  {/* Progress bar */}
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: `${c.primary}1F` }}>
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${pct}%`, backgroundColor: c.primary }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span style={{ color: p?.status === 'done' ? c.primary : c.grey, fontWeight: 600 }}>
                          {statusLabel}
                        </span>
                        {savedOffline && (
                          <span className="inline-flex items-center gap-1" style={{ color: c.primary }}>
                            <CloudOff className="w-3 h-3" /> Offline
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <PrimaryButton fullWidth onClick={() => openTutorial(tut)}>
                        {p?.status === 'in_progress'
                          ? `Continue Step ${(p.currentStep || 0) + 1}`
                          : p?.status === 'done'
                            ? 'Review'
                            : isPaid
                              ? 'Free Preview'
                              : 'Start'}
                      </PrimaryButton>
                    </div>
                  </div>
                </div>
              </Card>
              );
            })}
          </div>
          {filtered.length > visibleCount && (
            <div className="flex justify-center pt-1">
              <GhostButton onClick={() => setVisibleCount((n) => n + 10)}>
                Load more ({filtered.length - visibleCount} remaining)
              </GhostButton>
            </div>
          )}
        </div>
        </ScrollReveal>
      )}

      {/* Request Tutorial link at bottom */}
      <div className="text-center pt-2">
        <button
          type="button"
          onClick={() => setRequestOpen(true)}
          className="text-[13px] font-semibold hover:underline cursor-pointer"
          style={{ color: c.primary }}
        >
          Missing a topic? Request a Tutorial
        </button>
      </div>

      {/* ========================= INTERACTIVE TUTORIAL PLAYER ========================= */}
      <BottomSheet
        open={Boolean(activeTut)}
        onClose={() => setActiveTut(null)}
        fullHeight
        title={activeTut?.title || 'Tutorial'}
        subtitle={
          activeTut
            ? `${activeTut.category} · ${activeTut.duration} · +${activeTut.xpReward} XP · ${activePct}% done`
            : undefined
        }
      >
        {activeTut && activeProg && (
          <div className="space-y-4">
            {/* Action pills: Save Offline, Share WhatsApp, Ask AI */}
            <div className="flex flex-wrap gap-2">
              <GhostButton compact onClick={() => handleToggleOffline(activeTut)}>
                <Download className="w-3.5 h-3.5" />
                {isTutorialSavedOffline(activeTut.id) ? 'Saved Offline' : 'Save Offline'}
              </GhostButton>
              <GhostButton
                compact
                onClick={() =>
                  shareToWhatsApp(
                    `Check out the "${activeTut.title}" tutorial on Vusani (${activeTut.duration}, free checklist & quiz)!`
                  )
                }
              >
                <Share2 className="w-3.5 h-3.5" /> Share WhatsApp
              </GhostButton>
              <GhostButton
                compact
                onClick={() => {
                  const q = encodeURIComponent(
                    `Help me apply "${activeTut.title}" to my small business in ${profile?.city || 'Harare'}`
                  );
                  setActiveTut(null);
                  navigate(`/ai?q=${q}`);
                }}
              >
                <Sparkles className="w-3.5 h-3.5" /> Ask AI about this
              </GhostButton>
            </div>

            {/* Video if present */}
            {activeTut.videoUrl && (
              <div className="rounded-[16px] overflow-hidden bg-black aspect-video">
                <video src={activeTut.videoUrl} controls playsInline className="w-full h-full" />
              </div>
            )}

            {/* Paid Full Course modules preview (First lesson FREE!) */}
            {activeTut.type === 'paid' && Array.isArray(activeTut.modules) && activeTut.modules.length > 0 && (
              <Card className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[15px] font-semibold" style={{ color: c.text }}>
                    Course Modules ({activeTut.modules.length})
                  </p>
                  <span className="text-[12px] font-bold font-mono-num" style={{ color: c.primary }}>
                    ${activeTut.priceUsd.toFixed(0)} Full Access
                  </span>
                </div>
                {activeTut.modules.map((mod, idx) => {
                  const unlocked = idx === 0 || Boolean(mod.freePreview) || Boolean(activeTut.unlocked);
                  return (
                    <div
                      key={idx}
                      className="p-3 rounded-[14px] space-y-1.5"
                      style={{
                        borderWidth: 1,
                        borderStyle: 'solid',
                        borderColor: unlocked ? `${c.primary}55` : subtleBorder,
                      }}
                    >
                      <p className="text-[13px] font-bold flex items-center gap-1.5" style={{ color: c.text }}>
                        {!unlocked && <Lock className="w-3.5 h-3.5" style={{ color: c.grey }} />}
                        {mod.title}
                      </p>
                      {unlocked ? (
                        <p className="text-[12px]" style={{ color: c.grey }}>
                          {mod.lesson}
                        </p>
                      ) : (
                        <p className="text-[12px]" style={{ color: c.grey }}>
                          Unlock full course via EcoCash / Paynow to access this module.
                        </p>
                      )}
                    </div>
                  );
                })}
                {!activeTut.unlocked && (
                  <PrimaryButton
                    fullWidth
                    onClick={() => {
                      setCheckoutTut(activeTut);
                      setPayError(null);
                      setPendingPay(null);
                    }}
                  >
                    Unlock Full Course · ${activeTut.priceUsd.toFixed(0)}
                  </PrimaryButton>
                )}
              </Card>
            )}

            {/* Step Checklist (5-8 tickable steps) */}
            <Card className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[15px] font-semibold" style={{ color: c.text }}>
                  Checklist ({activeProg.tickedSteps.length}/{activeTut.steps.length})
                </p>
                <span className="text-[11px] font-semibold" style={{ color: c.primary }}>
                  Resumes at Step {activeStepIdx + 1}
                </span>
              </div>
              <div className="space-y-2">
                {activeTut.steps.map((step, idx) => {
                  const checked = activeProg.tickedSteps.includes(idx);
                  const isCurrent = activeStepIdx === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => toggleStepTick(idx)}
                      className="w-full p-3 rounded-[14px] flex items-start gap-3 text-left cursor-pointer transition-colors"
                      style={{
                        borderWidth: 1,
                        borderStyle: 'solid',
                        borderColor: checked ? `${c.primary}66` : isCurrent ? c.primary : subtleBorder,
                        backgroundColor: checked ? `${c.primary}12` : 'transparent',
                      }}
                    >
                      <CheckCircle2
                        className="w-5 h-5 shrink-0 mt-0.5"
                        style={{ color: checked ? c.primary : c.grey }}
                      />
                      <span
                        className={`text-[13px] leading-snug ${checked ? 'line-through opacity-75' : ''}`}
                        style={{ color: c.text }}
                      >
                        <strong>Step {idx + 1}:</strong> {step}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Card>

            {/* Real USD / ZiG worked example */}
            <Card className="space-y-1.5" style={{ backgroundColor: `${c.primary}0D` }}>
              <p className="text-[13px] font-bold" style={{ color: c.primary }}>
                Example · {activeTut.example.heading}
              </p>
              <p className="text-[13px] leading-relaxed" style={{ color: c.text }}>
                {activeTut.example.detail}
              </p>
            </Card>

            {/* Common Mistake callout */}
            <Card className="space-y-1" style={{ borderColor: '#D9770655' }}>
              <p className="text-[13px] font-bold flex items-center gap-1.5 text-amber-600">
                <AlertTriangle className="w-4 h-4" /> Common mistake
              </p>
              <p className="text-[13px]" style={{ color: c.text }}>
                {activeTut.commonMistake}
              </p>
            </Card>

            {/* Mini Quiz (3 questions) */}
            <Card className="space-y-3">
              <p className="text-[15px] font-semibold" style={{ color: c.text }}>
                Mini Quiz (pass 2/3 to claim +{activeTut.xpReward} XP)
              </p>
              {activeTut.quiz.map((q, qIdx) => {
                const picked = quizAnswers[qIdx];
                return (
                  <div key={qIdx} className="space-y-2 pb-3 border-b last:border-b-0 last:pb-0" style={{ borderColor: subtleBorder }}>
                    <p className="text-[13px] font-semibold" style={{ color: c.text }}>
                      {qIdx + 1}. {q.question}
                    </p>
                    <div className="space-y-1.5">
                      {q.options.map((opt, oIdx) => {
                        const selected = picked === oIdx;
                        const showCorrect = quizSubmitted && oIdx === q.correctIndex;
                        const showWrong = quizSubmitted && selected && oIdx !== q.correctIndex;
                        return (
                          <button
                            key={oIdx}
                            type="button"
                            onClick={() =>
                              setQuizAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))
                            }
                            className="w-full px-3 py-2 rounded-[12px] text-left text-[12px] font-medium cursor-pointer"
                            style={{
                              borderWidth: 1,
                              borderStyle: 'solid',
                              borderColor: showCorrect
                                ? '#15803D'
                                : showWrong
                                  ? '#DC2626'
                                  : selected
                                    ? c.primary
                                    : subtleBorder,
                              backgroundColor: showCorrect
                                ? '#15803D18'
                                : showWrong
                                  ? '#DC262618'
                                  : selected
                                    ? `${c.primary}14`
                                    : 'transparent',
                              color: c.text,
                            }}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    {quizSubmitted && (
                      <p className="text-[11px]" style={{ color: c.grey }}>
                        {q.explanation}
                      </p>
                    )}
                  </div>
                );
              })}

              <PrimaryButton
                fullWidth
                disabled={Object.keys(quizAnswers).length < activeTut.quiz.length}
                onClick={handleSubmitQuiz}
              >
                {activeProg.status === 'done'
                  ? 'Retake Quiz'
                  : `Finish & Claim +${activeTut.xpReward} XP`}
              </PrimaryButton>
            </Card>
          </div>
        )}
      </BottomSheet>

      {/* Category Certificate Modal */}
      <BottomSheet
        open={Boolean(certificateCat)}
        onClose={() => setCertificateCat(null)}
        title="Certificate Earned"
      >
        {certificateCat && (
          <div className="text-center space-y-4 py-3">
            <div
              className="w-16 h-16 mx-auto rounded-full flex items-center justify-center"
              style={{ backgroundColor: logoTokens.logoBg }}
            >
              <Award className="w-9 h-9 text-[#A8C61A]" />
            </div>
            <div className="space-y-1">
              <h3 className="text-[20px] font-bold" style={{ color: c.text }}>
                {certificateCat} Track Complete
              </h3>
              <p className="text-[13px]" style={{ color: c.grey }}>
                Awarded to <strong>{profile?.displayName || 'Vusani Learner'}</strong> for completing every free tutorial in {certificateCat}.
              </p>
            </div>
            <PrimaryButton
              fullWidth
              onClick={() =>
                shareToWhatsApp(
                  `I just completed the ${certificateCat} track on Vusani Tutorials and earned my certificate!`
                )
              }
            >
              <Share2 className="w-4 h-4" /> Share Certificate
            </PrimaryButton>
          </div>
        )}
      </BottomSheet>

      {/* Request Tutorial Sheet */}
      <BottomSheet
        open={requestOpen}
        onClose={() => setRequestOpen(false)}
        title="Request a Tutorial"
        subtitle="Popular requests are built next and counted for admins"
      >
        <form onSubmit={handleSendRequest} className="space-y-3">
          <Input
            value={requestTopic}
            onChange={(e) => setRequestTopic(e.target.value)}
            placeholder="e.g. How to register a company with DCIP"
            required
          />
          <Select value={requestCategory} onChange={(e) => setRequestCategory(e.target.value)}>
            {TUTORIAL_CATEGORIES.filter((cat) => cat !== 'All').map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </Select>
          <PrimaryButton fullWidth type="submit" loading={requestBusy}>
            Submit Request
          </PrimaryButton>
        </form>
      </BottomSheet>

      {/* Creator Tutorial Upload Sheet (90/10 split, 5-8 checklist steps required) */}
      <BottomSheet
        open={creatorOpen}
        onClose={() => setCreatorOpen(false)}
        fullHeight
        title="Submit Creator Tutorial"
        subtitle="Approved creators earn 90% · 10% Vusani Orphans · reviewed before publishing"
      >
        <form onSubmit={handleCreatorSubmit} className="space-y-3">
          <Input
            value={crTitle}
            onChange={(e) => setCrTitle(e.target.value)}
            placeholder="Tutorial or Course title"
            required
          />
          <Textarea
            rows={2}
            value={crSummary}
            onChange={(e) => setCrSummary(e.target.value)}
            placeholder="Short summary of what learners achieve"
            required
          />
          <div className="grid grid-cols-2 gap-2.5">
            <Select value={crType} onChange={(e) => setCrType(e.target.value as any)}>
              <option value="free">Free Tutorial</option>
              <option value="paid">Exclusive Course ($5–$10)</option>
            </Select>
            <Input
              value={crDuration}
              onChange={(e) => setCrDuration(e.target.value)}
              placeholder="e.g. 5 min"
            />
          </div>
          {crType === 'paid' && (
            <div className="space-y-1">
              <Input
                type="number"
                min={5}
                max={10}
                value={crPrice}
                onChange={(e) => setCrPrice(e.target.value)}
                placeholder="Price ($5–$10)"
              />
              <p className="text-[12px] font-mono-num" style={{ color: c.grey }}>
                You earn ${((Number(crPrice) || 0) * 0.9).toFixed(2)} (90%) · Orphans ${((Number(crPrice) || 0) * 0.1).toFixed(2)} (10%)
              </p>
            </div>
          )}
          <div className="space-y-1">
            <label className="text-[12px] font-semibold" style={{ color: c.text }}>
              Checklist steps (required: 5–8 steps, one per line)
            </label>
            <Textarea
              rows={6}
              value={crStepsText}
              onChange={(e) => setCrStepsText(e.target.value)}
              placeholder={'Step 1...\nStep 2...\nStep 3...\nStep 4...\nStep 5...'}
              required
            />
          </div>
          <PrimaryButton fullWidth type="submit" loading={crBusy}>
            Submit for Review
          </PrimaryButton>
        </form>
      </BottomSheet>

      {/* Paid Full Course Checkout Sheet */}
      <BottomSheet
        open={Boolean(checkoutTut)}
        onClose={() => {
          if (!paying && !polling) setCheckoutTut(null);
        }}
        title="Unlock Full Course"
      >
        {checkoutTut && (
          <div className="space-y-3.5">
            <div
              className="p-3.5 rounded-[14px] text-[13px] font-mono-num space-y-1"
              style={{ borderWidth: 1, borderStyle: 'solid', borderColor: subtleBorder }}
            >
              <div className="flex justify-between font-bold">
                <span>{checkoutTut.title}</span>
                <span>${checkoutTut.priceUsd.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-[12px]" style={{ color: c.grey }}>
                <span>Creator (90%)</span>
                <span>${(checkoutTut.priceUsd * 0.9).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-[12px]" style={{ color: c.grey }}>
                <span>Vusani Orphans (10%)</span>
                <span>${(checkoutTut.priceUsd * 0.1).toFixed(2)}</span>
              </div>
            </div>
            {!paynowConfigured && (
              <p className="text-[12px] font-medium text-amber-600">
                Paynow keys are not configured on this server yet.
              </p>
            )}
            {payError && <p className="text-[12px] font-semibold text-red-600">{payError}</p>}
            {pendingPay ? (
              <div className="space-y-3">
                <p className="text-[13px]">{pendingPay.instructions}</p>
                {pendingPay.browserUrl && (
                  <a
                    href={pendingPay.browserUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-11 rounded-[14px] flex items-center justify-center gap-1.5 text-[13px] font-semibold"
                    style={{
                      borderWidth: 1,
                      borderStyle: 'solid',
                      borderColor: c.primary,
                      color: c.primary,
                    }}
                  >
                    Open Paynow <ExternalLink className="w-4 h-4" />
                  </a>
                )}
                <PrimaryButton fullWidth loading={polling} onClick={() => void handleVerifyCourse()}>
                  Verify Payment
                </PrimaryButton>
              </div>
            ) : (
              <form onSubmit={handlePayCourse} className="space-y-3">
                <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as any)}>
                  <option value="ecocash">EcoCash</option>
                  <option value="onemoney">OneMoney</option>
                  <option value="innbucks">InnBucks</option>
                  <option value="paynow">Paynow Web</option>
                </Select>
                {payMethod !== 'paynow' && (
                  <Input
                    value={payPhone}
                    onChange={(e) => setPayPhone(e.target.value)}
                    placeholder="0771234567"
                  />
                )}
                <PrimaryButton fullWidth type="submit" loading={paying}>
                  Pay ${checkoutTut.priceUsd.toFixed(0)} Now
                </PrimaryButton>
              </form>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
};

export default TutorialsScreen;
