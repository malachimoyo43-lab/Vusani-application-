import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  HistogramSeries,
  IChartApi,
  LineSeries,
  UTCTimestamp,
} from 'lightweight-charts';
import {
  Activity,
  Award,
  BookOpen,
  CheckCircle2,
  Download,
  Flame,
  GraduationCap,
  Info,
  Layers,
  Lock,
  NotebookPen,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import {
  awardLocalXp,
  enqueueSync,
  getLocalLeaderboard,
  getLocalWorkspace,
  getOfflineLiveMarketSnapshot,
  readJson,
  saveLocalWorkspace,
  STORAGE_KEYS,
  writeJson,
} from '../lib/offlineStore.ts';
import { streamAiChat } from '../lib/streamAi.ts';
import { FormattedAiMessage } from '../lib/formatAiMessage.tsx';
import { exportCertificatePDF } from '../lib/export.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { LessonLevel, MARKET_LESSONS_30, MarketLessonItem } from '../data/marketLessons.ts';

interface CandlePoint {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface OrderBookLevel {
  price: number;
  size: number;
  total: number;
}

interface LiveQuote {
  symbol: string;
  label: string;
  category: string;
  price: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  decimals: number;
  source: string;
}

interface VirtualTrade {
  id: number;
  symbol: string;
  direction: 'BUY' | 'SELL';
  units: number;
  entryPrice: number;
  exitPrice: number | null;
  pnl: number | null;
  status: 'open' | 'closed';
  notes: string;
  journalReason?: string;
  journalLesson?: string;
  createdAt: string;
}

interface LeaderboardTrader {
  id: number;
  displayName: string;
  city: string;
  country: string;
  virtualBalance: number;
  xp: number;
  streakDays: number;
}

const TIMEFRAMES = ['1m', '5m', '15m', '1h', '1d'];

function computeEMA(data: CandlePoint[], period: number) {
  const k = 2 / (period + 1);
  const res: Array<{ time: UTCTimestamp; value: number }> = [];
  let prev = data[0]?.close ?? 0;
  for (let i = 0; i < data.length; i++) {
    prev = i === 0 ? data[i].close : data[i].close * k + prev * (1 - k);
    res.push({ time: data[i].time as UTCTimestamp, value: prev });
  }
  return res;
}

export const MarketHubView: React.FC = () => {
  const { profile, notify, refreshWorkspace } = useAuth();
  const [symbol, setSymbol] = useState('BTCUSD');
  const [timeframe, setTimeframe] = useState('15m');
  const [chartType, setChartType] = useState<'candlestick' | 'line'>('candlestick');
  const [showIndicators, setShowIndicators] = useState(true);

  const [quotes, setQuotes] = useState<LiveQuote[]>([]);
  const [candles, setCandles] = useState<CandlePoint[]>([]);
  const [orderBook, setOrderBook] = useState<{
    bids: OrderBookLevel[];
    asks: OrderBookLevel[];
    spread: number;
    spreadPct: number;
  }>({ bids: [], asks: [], spread: 0, spreadPct: 0 });
  const [hudCandle, setHudCandle] = useState<CandlePoint | null>(null);

  const [virtualBalance, setVirtualBalance] = useState(10000);
  const [trades, setTrades] = useState<VirtualTrade[]>([]);
  const [topTraders, setTopTraders] = useState<LeaderboardTrader[]>([]);
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [orderUnits, setOrderUnits] = useState('0.05');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [journalReason, setJournalReason] = useState('');
  const [closingTrade, setClosingTrade] = useState<VirtualTrade | null>(null);
  const [closeLessonText, setCloseLessonText] = useState('');
  const [editingJournalId, setEditingJournalId] = useState<number | null>(null);
  const [editingLessonText, setEditingLessonText] = useState('');

  const [subTab, setSubTab] = useState<'simulator' | 'education' | 'educator'>('simulator');
  const [levelFilter, setLevelFilter] = useState<LessonLevel>('beginner');
  const [activeLessonId, setActiveLessonId] = useState<string>(MARKET_LESSONS_30[0].id);
  const [completedLessons, setCompletedLessons] = useState<string[]>([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [completingLesson, setCompletingLesson] = useState(false);

  const [eduPrompt, setEduPrompt] = useState('');
  const [eduMessages, setEduMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [eduBusy, setEduBusy] = useState(false);

  const chartSectionRef = useRef<HTMLDivElement | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  const loadSimulator = useCallback(async () => {
    const ws = getLocalWorkspace();
    const localTrades = readJson<VirtualTrade[]>(STORAGE_KEYS.MARKET_TRADES, []);
    setVirtualBalance(typeof ws.user?.virtualBalance === 'number' ? ws.user.virtualBalance : 10000);
    setTrades(Array.isArray(localTrades) ? localTrades : []);
    setTopTraders(getLocalLeaderboard());
    try {
      const [sim, lb] = await Promise.all([
        apiFetch<{ virtualBalance: number; trades: VirtualTrade[] }>('/api/market-hub/simulator'),
        apiFetch<{ traders: LeaderboardTrader[] }>('/api/market-hub/leaderboard'),
      ]);
      const simTrades = Array.isArray(sim?.trades) ? sim.trades : [];
      const simBal = typeof sim?.virtualBalance === 'number' ? sim.virtualBalance : 10000;
      setVirtualBalance(simBal);
      setTrades(simTrades);
      writeJson(STORAGE_KEYS.MARKET_TRADES, simTrades);
      setTopTraders(Array.isArray(lb?.traders) ? lb.traders : getLocalLeaderboard());
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load simulator.', 'error');
      }
    }
  }, [notify]);

  const loadLessonProgress = useCallback(async () => {
    const localCompleted = readJson<string[]>(STORAGE_KEYS.MARKET_LESSONS, []);
    setCompletedLessons(Array.isArray(localCompleted) ? localCompleted : []);
    try {
      const data = await apiFetch<{ completedLessonIds: string[] }>('/api/market-hub/lessons/progress');
      const ids = Array.isArray(data?.completedLessonIds) ? data.completedLessonIds : [];
      setCompletedLessons(ids);
      writeJson(STORAGE_KEYS.MARKET_LESSONS, ids);
    } catch {
      // keep local lesson progress
    }
  }, []);

  const loadLiveMarket = useCallback(async () => {
    try {
      const data = await apiFetch<{
        quotes: LiveQuote[];
        candles: CandlePoint[];
        orderBook: { bids: OrderBookLevel[]; asks: OrderBookLevel[]; spread: number; spreadPct: number };
      }>(`/api/market-hub/live?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(timeframe)}`);
      const safeQuotesData = Array.isArray(data?.quotes) ? data.quotes : [];
      const safeCandlesData = Array.isArray(data?.candles) ? data.candles : [];
      setQuotes(safeQuotesData);
      setCandles(safeCandlesData);
      setOrderBook({
        bids: Array.isArray(data?.orderBook?.bids) ? data.orderBook.bids : [],
        asks: Array.isArray(data?.orderBook?.asks) ? data.orderBook.asks : [],
        spread: Number(data?.orderBook?.spread ?? 0),
        spreadPct: Number(data?.orderBook?.spreadPct ?? 0),
      });
      if (safeCandlesData.length > 0) {
        setHudCandle(safeCandlesData[safeCandlesData.length - 1]);
      }
    } catch {
      const offlineSnap = getOfflineLiveMarketSnapshot(symbol, timeframe);
      setQuotes(offlineSnap.quotes);
      setCandles(offlineSnap.candles);
      setOrderBook(offlineSnap.orderBook);
      if (offlineSnap.candles.length > 0) {
        setHudCandle(offlineSnap.candles[offlineSnap.candles.length - 1]);
      }
    }
  }, [symbol, timeframe]);

  useEffect(() => {
    const snap = getOfflineLiveMarketSnapshot(symbol, timeframe);
    setQuotes(snap.quotes);
    setCandles(snap.candles);
    setOrderBook(snap.orderBook);
    if (snap.candles.length > 0) setHudCandle(snap.candles[snap.candles.length - 1]);
    loadSimulator();
    loadLessonProgress();
  }, [loadSimulator, loadLessonProgress, symbol, timeframe]);

  useEffect(() => {
    loadLiveMarket();
    const timer = setInterval(loadLiveMarket, 2500);
    return () => clearInterval(timer);
  }, [loadLiveMarket]);

  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el || candles.length === 0) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: '#071F13' },
        textColor: '#D6E2D9',
      },
      grid: {
        vertLines: { color: 'rgba(183, 243, 107, 0.06)' },
        horzLines: { color: 'rgba(183, 243, 107, 0.06)' },
      },
      crosshair: { mode: 0 },
      width: el.clientWidth,
      height: 390,
      timeScale: { timeVisible: true, secondsVisible: false },
    });
    chartRef.current = chart;

    if (chartType === 'candlestick') {
      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: '#B7F36B',
        downColor: '#EF4444',
        borderVisible: false,
        wickUpColor: '#B7F36B',
        wickDownColor: '#EF4444',
      });
      candleSeries.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
    } else {
      const lineSeries = chart.addSeries(LineSeries, {
        color: '#B7F36B',
        lineWidth: 2,
      });
      lineSeries.setData(candles.map((c) => ({ time: c.time as UTCTimestamp, value: c.close })));
    }

    const volSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });
    volSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(183, 243, 107, 0.28)' : 'rgba(239, 68, 68, 0.28)',
      }))
    );

    if (showIndicators && candles.length >= 20) {
      const ema9 = chart.addSeries(LineSeries, { color: '#B7F36B', lineWidth: 1 });
      ema9.setData(computeEMA(candles, 9));

      const sma20 = chart.addSeries(LineSeries, { color: '#F7F7F0', lineWidth: 1 });
      const smaData: Array<{ time: UTCTimestamp; value: number }> = [];
      for (let i = 19; i < candles.length; i++) {
        const avg = candles.slice(i - 19, i + 1).reduce((s, p) => s + p.close, 0) / 20;
        smaData.push({ time: candles[i].time as UTCTimestamp, value: avg });
      }
      sma20.setData(smaData);
    }

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) return;
      const match = candles.find((c) => c.time === Number(param.time));
      if (match) setHudCandle(match);
    });

    chart.timeScale().fitContent();

    const handleResize = () => {
      if (chartContainerRef.current) {
        chart.applyOptions({ width: chartContainerRef.current.clientWidth });
      }
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      chart.remove();
    };
  }, [candles, chartType, showIndicators]);

  const safeQuotes = Array.isArray(quotes) ? quotes : [];
  const safeCandles = Array.isArray(candles) ? candles : [];
  const safeTrades = Array.isArray(trades) ? trades : [];
  const safeCompletedLessons = Array.isArray(completedLessons) ? completedLessons : [];
  const safeTopTraders = Array.isArray(topTraders) ? topTraders : [];

  const activeQuote = safeQuotes.find((q) => q.symbol === symbol);
  const latestPrice = activeQuote?.price ?? safeCandles[safeCandles.length - 1]?.close ?? 0;
  const decimals = activeQuote?.decimals ?? 2;

  const quotePriceMap = new Map(safeQuotes.map((q) => [q.symbol, q.price]));
  const openTrades = safeTrades.filter((t) => t?.status === 'open');
  const closedTrades = safeTrades.filter((t) => t?.status === 'closed');
  const realizedPnl = closedTrades.reduce((acc, tr) => acc + (tr.pnl ?? 0), 0);
  const unrealizedPnl = openTrades.reduce((acc, tr) => {
    const live = quotePriceMap.get(tr.symbol) ?? tr.entryPrice;
    const pnl = tr.direction === 'BUY' ? (live - tr.entryPrice) * tr.units : (tr.entryPrice - live) * tr.units;
    return acc + pnl;
  }, 0);
  const weeklyPnlTotal = realizedPnl + unrealizedPnl;
  const equity = (virtualBalance ?? 10000) + unrealizedPnl;
  const usedMargin = openTrades.reduce((acc, tr) => acc + tr.entryPrice * tr.units * 0.2, 0);

  const goldQuote = safeQuotes.find((q) => q.symbol === 'XAUUSD');

  const loadDailyChallenge = () => {
    triggerHaptic('medium');
    setSymbol('XAUUSD');
    setTimeframe('15m');
    const goldPx = goldQuote?.price || 2650;
    const units = 1000 / goldPx;
    setOrderUnits(units.toFixed(3));
    setJournalReason('Daily Challenge: Gold (XAU/USD) $1,000 virtual test targeting +5% disciplined risk.');
    setSubTab('simulator');
    chartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    notify('Daily Gold Challenge loaded into Execution Desk ($1,000 notional).', 'info');
  };

  const setRiskSizePct = (pct: number) => {
    if (!latestPrice) return;
    triggerHaptic('light');
    const notional = equity * (pct / 100);
    const units = notional / latestPrice;
    setOrderUnits(units >= 1 ? units.toFixed(2) : units.toFixed(4));
  };

  const placeVirtualTrade = async (direction: 'BUY' | 'SELL') => {
    if (!latestPrice) return;
    if (!journalReason.trim()) {
      notify('Write a quick reason in the Trade Journal ("Why did you buy/sell?") first.', 'error');
      return;
    }
    triggerHaptic('medium');
    const slText = stopLoss ? `SL:${stopLoss}` : '';
    const tpText = takeProfit ? `TP:${takeProfit}` : '';
    const noteParts = [orderType.toUpperCase(), slText, tpText, journalReason.trim()].filter(Boolean).join(' · ');
    const tradePayload = {
      symbol,
      direction,
      units: Number(orderUnits || 0.05),
      entryPrice: latestPrice,
      notes: noteParts,
      journalReason: journalReason.trim(),
    };
    try {
      await apiFetch('/api/market-hub/simulator/trade', {
        method: 'POST',
        body: JSON.stringify(tradePayload),
      });
      setJournalReason('');
      triggerHaptic('success');
      await Promise.all([loadSimulator(), refreshWorkspace()]);
      notify(`Executed ${direction} ${orderUnits} ${symbol} @ ${latestPrice.toFixed(decimals)} (+25 XP).`, 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const localTrade: VirtualTrade = {
          id: -Date.now(),
          symbol,
          direction,
          units: tradePayload.units,
          entryPrice: latestPrice,
          exitPrice: null,
          pnl: null,
          status: 'open',
          notes: noteParts,
          journalReason: tradePayload.journalReason,
          createdAt: new Date().toISOString(),
        };
        const nextTrades = [localTrade, ...readJson<VirtualTrade[]>(STORAGE_KEYS.MARKET_TRADES, [])];
        writeJson(STORAGE_KEYS.MARKET_TRADES, nextTrades);
        setTrades(nextTrades);
        awardLocalXp(25, {
          key: 'first_virtual_trade',
          title: 'MARKET SIMULATOR TRADER (+25 XP)',
          description: 'Executed a practice trade with a Trade Journal thesis.',
        });
        enqueueSync('POST', '/api/market-hub/simulator/trade', tradePayload);
        setJournalReason('');
        triggerHaptic('success');
        await refreshWorkspace();
        notify(`Executed ${direction} ${orderUnits} ${symbol} locally (+25 XP).`, 'success');
      } else {
        notify(err.message || 'Could not place simulated order.', 'error');
      }
    }
  };

  const confirmCloseVirtualTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingTrade) return;
    triggerHaptic('medium');
    const exit = quotePriceMap.get(closingTrade.symbol) ?? latestPrice;
    const lessonText = closeLessonText.trim() || 'Reviewed execution outcome in virtual desk.';
    try {
      await apiFetch(`/api/market-hub/simulator/close/${closingTrade.id}`, {
        method: 'POST',
        body: JSON.stringify({
          exitPrice: exit,
          journalLesson: lessonText,
        }),
      });
      setClosingTrade(null);
      setCloseLessonText('');
      await Promise.all([loadSimulator(), refreshWorkspace()]);
      notify(`Closed ${closingTrade.symbol} position & saved Trade Journal lesson.`, 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const pnl =
          closingTrade.direction === 'BUY'
            ? (exit - closingTrade.entryPrice) * closingTrade.units
            : (closingTrade.entryPrice - exit) * closingTrade.units;
        const currTrades = readJson<VirtualTrade[]>(STORAGE_KEYS.MARKET_TRADES, []);
        const nextTrades = currTrades.map((t) =>
          t.id === closingTrade.id
            ? { ...t, status: 'closed' as const, exitPrice: exit, pnl: Number(pnl.toFixed(2)), journalLesson: lessonText }
            : t
        );
        writeJson(STORAGE_KEYS.MARKET_TRADES, nextTrades);
        setTrades(nextTrades);
        const ws = getLocalWorkspace();
        const nextBal = Number(((ws.user?.virtualBalance ?? virtualBalance) + pnl).toFixed(2));
        setVirtualBalance(nextBal);
        if (ws.user) {
          saveLocalWorkspace({ ...ws, user: { ...ws.user, virtualBalance: nextBal } });
        }
        if (closingTrade.id > 0) {
          enqueueSync('POST', `/api/market-hub/simulator/close/${closingTrade.id}`, {
            exitPrice: exit,
            journalLesson: lessonText,
          });
        }
        setClosingTrade(null);
        setCloseLessonText('');
        await refreshWorkspace();
        notify(`Closed ${closingTrade.symbol} locally & saved Trade Journal lesson.`, 'success');
      } else {
        notify(err.message || 'Could not close trade.', 'error');
      }
    }
  };

  const saveJournalReflection = async (tradeId: number) => {
    const text = editingLessonText.trim();
    const currTrades = readJson<VirtualTrade[]>(STORAGE_KEYS.MARKET_TRADES, []);
    const nextTrades = currTrades.map((t) => (t.id === tradeId ? { ...t, journalLesson: text } : t));
    writeJson(STORAGE_KEYS.MARKET_TRADES, nextTrades);
    setTrades(nextTrades);
    if (tradeId < 0) {
      setEditingJournalId(null);
      setEditingLessonText('');
      notify('Trade Journal reflection updated.', 'success');
      return;
    }
    try {
      await apiFetch(`/api/market-hub/simulator/trade/${tradeId}/journal`, {
        method: 'PATCH',
        body: JSON.stringify({ journalLesson: text }),
      });
      setEditingJournalId(null);
      setEditingLessonText('');
      await loadSimulator();
      notify('Trade Journal reflection updated.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        enqueueSync('PATCH', `/api/market-hub/simulator/trade/${tradeId}/journal`, { journalLesson: text });
        setEditingJournalId(null);
        setEditingLessonText('');
        notify('Trade Journal reflection saved locally.', 'success');
      } else {
        notify(err.message || 'Could not update journal.', 'error');
      }
    }
  };

  const sendEducatorPrompt = async (promptText: string) => {
    if (!promptText.trim() || eduBusy) return;
    const q = promptText.trim();
    setEduMessages((prev) => [...prev, { role: 'user', content: q }, { role: 'assistant', content: '' }]);
    setEduPrompt('');
    setEduBusy(true);
    try {
      await streamAiChat({
        message: `Market Terminal Context: ${symbol} (${timeframe} chart, Live Price ${latestPrice}, 24h ${activeQuote?.change24hPct ?? 0}%). Question: ${q}`,
        mode: 'market_educator',
        onChunk: (_chunk, accumulated) => {
          setEduMessages((prev) =>
            prev.map((m, idx) => (idx === prev.length - 1 ? { ...m, content: accumulated } : m))
          );
        },
      });
    } catch (err: any) {
      notify(err.message || 'Market Educator unavailable.', 'error');
    } finally {
      setEduBusy(false);
    }
  };

  const askEducator = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendEducatorPrompt(eduPrompt);
  };

  const loadLessonOnChart = (lesson: MarketLessonItem) => {
    triggerHaptic('medium');
    setSymbol(lesson.chartPreset.symbol);
    setTimeframe(lesson.chartPreset.timeframe);
    setShowIndicators(lesson.chartPreset.indicators);
    setChartType(lesson.chartPreset.chartType);
    chartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    notify(
      `Chart synced to Lesson ${lesson.number}: ${lesson.chartPreset.symbol} (${lesson.chartPreset.timeframe}).`,
      'info'
    );
  };

  const completeLesson = async (lesson: MarketLessonItem) => {
    if (completingLesson) return;
    if (lesson.order > 1 && !completedLessons.includes(`lesson-${lesson.order - 1}`)) {
      notify(`Finish Lesson ${lesson.order - 1} first to unlock Lesson ${lesson.number}.`, 'error');
      return;
    }
    const picked = quizAnswers[lesson.id];
    if ((lesson.type === 'Quiz' || lesson.type === 'Exam') && picked !== lesson.quiz.correctIndex) {
      notify('Pass the Knowledge Check quiz question above before completing this milestone.', 'error');
      return;
    }

    setCompletingLesson(true);
    triggerHaptic('success');
    const payload = {
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      xpReward: lesson.xpReward,
      virtualBonus: lesson.virtualBonus,
    };
    try {
      const res = await apiFetch<{
        completedLessonIds: string[];
        xpAwarded: number;
        virtualBonusAdded: number;
        virtualBalance: number;
        alreadyCompleted: boolean;
      }>('/api/market-hub/lessons/complete', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setCompletedLessons(res.completedLessonIds || []);
      writeJson(STORAGE_KEYS.MARKET_LESSONS, res.completedLessonIds || []);
      if (typeof res.virtualBalance === 'number') {
        setVirtualBalance(res.virtualBalance);
      }
      await Promise.all([loadSimulator(), refreshWorkspace()]);
      if (!res.alreadyCompleted) {
        notify(
          `Lesson ${lesson.number} complete! +${res.xpAwarded} XP & +$${res.virtualBonusAdded} virtual learning balance added.`,
          'success'
        );
      } else {
        notify(`Lesson ${lesson.number} already recorded in your achievements.`, 'info');
      }
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const currCompleted = readJson<string[]>(STORAGE_KEYS.MARKET_LESSONS, []);
        const alreadyCompleted = currCompleted.includes(lesson.id);
        const nextCompleted = alreadyCompleted ? currCompleted : [...currCompleted, lesson.id];
        writeJson(STORAGE_KEYS.MARKET_LESSONS, nextCompleted);
        setCompletedLessons(nextCompleted);

        if (!alreadyCompleted) {
          const ws = getLocalWorkspace();
          const nextBal = Number((ws.user?.virtualBalance ?? virtualBalance) + lesson.virtualBonus);
          setVirtualBalance(nextBal);
          if (ws.user) {
            saveLocalWorkspace({ ...ws, user: { ...ws.user, virtualBalance: nextBal } });
          }
          awardLocalXp(lesson.xpReward, {
            key: `forex_${lesson.id}`,
            title: `LESSON ${lesson.number}: ${lesson.title.slice(0, 28)}`,
            description: `Completed Vusani Forex School lesson (+${lesson.xpReward} XP).`,
          });
          enqueueSync('POST', '/api/market-hub/lessons/complete', payload);
          await refreshWorkspace();
          notify(
            `Lesson ${lesson.number} complete! +${lesson.xpReward} XP & +$${lesson.virtualBonus} virtual balance saved locally.`,
            'success'
          );
        } else {
          notify(`Lesson ${lesson.number} already completed.`, 'info');
        }
      } else {
        notify(err.message || 'Could not save lesson completion.', 'error');
      }
    } finally {
      setCompletingLesson(false);
    }
  };

  const lessonCompletedCount = MARKET_LESSONS_30.filter((l) => safeCompletedLessons.includes(l.id)).length;
  const completionPct = Math.round((lessonCompletedCount / MARKET_LESSONS_30.length) * 100);
  const nextIncompleteLesson =
    MARKET_LESSONS_30.find((l) => !safeCompletedLessons.includes(l.id)) || MARKET_LESSONS_30[0];

  const isLessonUnlocked = (lesson: MarketLessonItem) =>
    lesson.order === 1 || safeCompletedLessons.includes(`lesson-${lesson.order - 1}`);

  const visibleLessons = MARKET_LESSONS_30.filter((l) => l.level === levelFilter);
  const activeLesson = MARKET_LESSONS_30.find((l) => l.id === activeLessonId) || MARKET_LESSONS_30[0];
  const isLevel3Certified = safeCompletedLessons.includes('lesson-30');

  return (
    <div className="rounded-3xl bg-[#092A1A] text-[#F7F7F0] p-4 sm:p-6 lg:p-7 border border-[#0F5F2F] space-y-5">
      {/* Mandatory Educational Risk Disclaimer */}
      <div className="rounded-2xl bg-amber-400/15 border border-amber-300/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-amber-200 font-semibold">
          <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0" />
          <span>This is LEARNING only. No real money. Learn before you trade real money.</span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[#B7F36B] font-mono-num font-bold">
          <Flame className="w-3.5 h-3.5" />
          Daily Streak: {profile?.streakDays ?? 1}d
        </span>
      </div>

      {/* Account Telemetry Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/15 pb-4">
        <div>
          <p className="text-xs font-medium text-[#B7F36B] flex items-center gap-2">
            <Activity className="w-3.5 h-3.5" />
            Vusani Live Market Terminal · Educational Virtual Simulator
          </p>
          <h1 className="font-display text-xl sm:text-2xl font-bold mt-1">
            Real Global & African Market Feeds
          </h1>
          <p className="text-xs text-white/70 mt-1">
            Portfolio Performance:{' '}
            <span className={`font-mono-num font-bold ${weeklyPnlTotal >= 0 ? 'text-[#B7F36B]' : 'text-red-400'}`}>
              You are {weeklyPnlTotal >= 0 ? '+' : '-'}${Math.abs(weeklyPnlTotal).toFixed(2)}
            </span>{' '}
            ({openTrades.length} open · {closedTrades.length} closed)
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-2xl bg-white/5 border border-white/10 px-3.5 py-2">
            <p className="text-white/55">Virtual Equity</p>
            <p className="font-mono-num text-sm font-bold text-[#B7F36B]">${equity.toFixed(2)}</p>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 px-3.5 py-2">
            <p className="text-white/55">Cash Balance</p>
            <p className="font-mono-num text-sm font-bold">${virtualBalance.toFixed(2)}</p>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 px-3.5 py-2">
            <p className="text-white/55">Unrealized P&amp;L</p>
            <p className={`font-mono-num text-sm font-bold ${unrealizedPnl >= 0 ? 'text-[#B7F36B]' : 'text-red-400'}`}>
              {unrealizedPnl >= 0 ? '+' : ''}${unrealizedPnl.toFixed(2)}
            </p>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 px-3.5 py-2">
            <p className="text-white/55">Margin Used</p>
            <p className="font-mono-num text-sm font-bold">${usedMargin.toFixed(2)}</p>
          </div>
        </div>
      </div>

      {/* 30-Lesson Forex School + Daily Trade Challenge Strip */}
      <div className="grid lg:grid-cols-12 gap-3">
        <div className="lg:col-span-7 rounded-2xl bg-[#071F13] border border-[#B7F36B]/30 px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0F5F2F] text-[#B7F36B] flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#B7F36B]">
                Vusani Forex School · {lessonCompletedCount}/30 Lessons Completed ({completionPct}%)
              </p>
              <p className="text-xs text-white/75 truncate">
                Up next: Lesson {nextIncompleteLesson.number} — {nextIncompleteLesson.title} (+${nextIncompleteLesson.virtualBonus} virtual)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden md:block w-24 h-2 rounded-full bg-white/10 overflow-hidden">
              <div style={{ width: `${completionPct}%` }} className="h-full bg-[#B7F36B] transition-all" />
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setLevelFilter(nextIncompleteLesson.level);
                setActiveLessonId(nextIncompleteLesson.id);
                setSubTab('education');
              }}
              className="px-3.5 py-2 rounded-xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold inline-flex items-center gap-1.5"
            >
              <BookOpen className="w-3.5 h-3.5" />
              {subTab === 'education' ? '30 Lessons Open' : 'Open 30 Lessons'}
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-[#071F13] border border-white/15 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Target className="w-5 h-5 text-[#B7F36B] shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-[#B7F36B]">DAILY TRADE CHALLENGE</p>
              <p className="text-xs text-white/85 truncate">
                Trade Gold (XAU/USD) with $1,000 virtual — can you make +5%?
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadDailyChallenge}
            className="px-3 py-2 rounded-xl bg-[#0F5F2F] hover:bg-[#14743B] text-[#B7F36B] text-xs font-bold shrink-0"
          >
            Try Challenge
          </button>
        </div>
      </div>

      {/* Live 6-Market Watchlist */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {safeQuotes.map((q) => {
          const active = symbol === q.symbol;
          const up = q.change24hPct >= 0;
          return (
            <motion.button
              key={q.symbol}
              whileTap={{ scale: 0.97 }}
              onClick={() => {
                triggerHaptic('light');
                setSymbol(q.symbol);
              }}
              className={`p-3 rounded-2xl border text-left transition-colors ${
                active
                  ? 'bg-[#0F5F2F] border-[#B7F36B] text-white'
                  : 'bg-[#071F13] border-white/10 text-white/85 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-white/60">{q.category}</span>
                <span className={`font-mono-num font-semibold ${up ? 'text-[#B7F36B]' : 'text-red-400'}`}>
                  {up ? '+' : ''}
                  {q.change24hPct}%
                </span>
              </div>
              <p className="text-xs font-bold mt-1">{q.label}</p>
              <p className="font-mono-num text-sm font-semibold mt-0.5">{q.price.toFixed(q.decimals)}</p>
            </motion.button>
          );
        })}
      </div>

      {/* Main Chart + Order Book Split */}
      <div ref={chartSectionRef} className="grid lg:grid-cols-12 gap-4 scroll-mt-24">
        <div className="lg:col-span-9 rounded-2xl border border-white/15 bg-[#071F13] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <span className="font-display text-lg font-bold">{activeQuote?.label || symbol}</span>
              <span className="font-mono-num text-xl font-bold text-[#B7F36B]">
                {latestPrice.toFixed(decimals)}
              </span>
              {activeQuote && (
                <span className="text-[11px] text-white/60">
                  24h H: <span className="font-mono-num text-white/85">{activeQuote.high24h}</span> · L:{' '}
                  <span className="font-mono-num text-white/85">{activeQuote.low24h}</span> · {activeQuote.source}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-white/10 p-0.5 text-xs">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf}
                    onClick={() => setTimeframe(tf)}
                    className={`px-2.5 py-1 rounded-lg font-mono-num ${
                      timeframe === tf ? 'bg-[#B7F36B] text-[#092A1A] font-bold' : 'text-white/75'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setChartType(chartType === 'candlestick' ? 'line' : 'candlestick')}
                className="px-3 py-1.5 rounded-xl border border-white/20 text-xs font-medium hover:bg-white/10"
              >
                {chartType === 'candlestick' ? 'Candles' : 'Line'}
              </button>
              <button
                onClick={() => setShowIndicators(!showIndicators)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1 ${
                  showIndicators ? 'border-[#B7F36B] text-[#B7F36B]' : 'border-white/20 text-white/70'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                EMA9/SMA20
              </button>
            </div>
          </div>

          {hudCandle && (
            <div className="flex flex-wrap gap-4 text-[11px] font-mono-num text-white/75">
              <span>O: {hudCandle.open.toFixed(decimals)}</span>
              <span>H: {hudCandle.high.toFixed(decimals)}</span>
              <span>L: {hudCandle.low.toFixed(decimals)}</span>
              <span className={hudCandle.close >= hudCandle.open ? 'text-[#B7F36B]' : 'text-red-400'}>
                C: {hudCandle.close.toFixed(decimals)}
              </span>
              <span>Vol: {hudCandle.volume.toLocaleString()}</span>
            </div>
          )}

          <div ref={chartContainerRef} className="w-full rounded-xl overflow-hidden" />
        </div>

        {/* Live Depth Order Book */}
        <div className="lg:col-span-3 rounded-2xl border border-white/15 bg-[#071F13] p-4 flex flex-col justify-between text-xs">
          <div>
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <span className="font-display font-bold text-sm">Order Book</span>
              <span className="font-mono-num text-[11px] text-white/60">
                Spread {orderBook.spread.toFixed(decimals)}
              </span>
            </div>

            <div className="mt-2 space-y-1">
              <div className="grid grid-cols-3 text-[10px] text-white/45 pb-1">
                <span>Price</span>
                <span className="text-right">Size</span>
                <span className="text-right">Total</span>
              </div>
              {(orderBook?.asks ?? []).slice(-6).map((ask, i) => (
                <div key={`ask-${i}`} className="grid grid-cols-3 font-mono-num text-[11px] text-red-400 py-0.5">
                  <span>{ask.price.toFixed(decimals)}</span>
                  <span className="text-right text-white/80">{ask.size.toFixed(2)}</span>
                  <span className="text-right text-white/50">{ask.total.toFixed(1)}</span>
                </div>
              ))}

              <div className="my-2 py-1.5 border-y border-white/10 flex items-center justify-between font-mono-num">
                <span className="text-sm font-bold text-[#B7F36B]">{latestPrice.toFixed(decimals)}</span>
                <span className="text-[10px] text-white/60">{orderBook?.spreadPct ?? 0}% spread</span>
              </div>

              {(orderBook?.bids ?? []).slice(0, 6).map((bid, i) => (
                <div key={`bid-${i}`} className="grid grid-cols-3 font-mono-num text-[11px] text-[#B7F36B] py-0.5">
                  <span>{bid.price.toFixed(decimals)}</span>
                  <span className="text-right text-white/80">{bid.size.toFixed(2)}</span>
                  <span className="text-right text-white/50">{bid.total.toFixed(1)}</span>
                </div>
              ))}
            </div>
          </div>

          <p className="mt-3 pt-2 border-t border-white/10 text-[10px] text-white/55 flex items-center gap-1">
            <Info className="w-3 h-3 text-[#B7F36B] shrink-0" />
            Educational simulator only — zero real capital at risk.
          </p>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'simulator', label: 'Execution Desk, Journal & Leaderboard' },
          { id: 'education', label: `30-Lesson Forex School (${lessonCompletedCount}/30)` },
          { id: 'educator', label: 'AI Market Educator (Streaming)' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id as any)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
              subTab === t.id ? 'bg-[#B7F36B] text-[#092A1A]' : 'bg-white/10 text-white hover:bg-white/15'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'simulator' && (
        <div className="space-y-5">
          <div className="grid lg:grid-cols-12 gap-5">
            {/* Practice Order Ticket with Trade Journal */}
            <div className="lg:col-span-4 rounded-2xl bg-[#071F13] border border-white/15 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">Practice Order Ticket</h3>
                <div className="inline-flex rounded-lg bg-white/10 p-0.5 text-[11px]">
                  <button
                    onClick={() => setOrderType('market')}
                    className={`px-2.5 py-1 rounded-md ${orderType === 'market' ? 'bg-[#B7F36B] text-[#092A1A] font-bold' : ''}`}
                  >
                    Market
                  </button>
                  <button
                    onClick={() => setOrderType('limit')}
                    className={`px-2.5 py-1 rounded-md ${orderType === 'limit' ? 'bg-[#B7F36B] text-[#092A1A] font-bold' : ''}`}
                  >
                    Limit
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-white/70">
                  <span>Position Size (Units)</span>
                  <span className="font-mono-num">
                    Notional: ${(Number(orderUnits || 0) * latestPrice).toFixed(2)}
                  </span>
                </div>
                <input
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={orderUnits}
                  onChange={(e) => setOrderUnits(e.target.value)}
                  className="mt-1.5 w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-sm font-mono-num text-white"
                />
                <div className="mt-2 grid grid-cols-4 gap-1.5 text-[11px]">
                  {[1, 2, 5, 10].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setRiskSizePct(pct)}
                      className="py-1 rounded-lg bg-white/10 hover:bg-white/20 font-mono-num"
                    >
                      {pct}% Eq
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-white/65">Stop-Loss (Optional)</label>
                  <input
                    type="number"
                    step="any"
                    placeholder="SL price"
                    value={stopLoss}
                    onChange={(e) => setStopLoss(e.target.value)}
                    className="mt-1 w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="text-white/65">Take-Profit (Optional)</label>
                  <input
                    type="number"
                    step="any"
                    placeholder="TP price"
                    value={takeProfit}
                    onChange={(e) => setTakeProfit(e.target.value)}
                    className="mt-1 w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs font-mono-num text-white"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-[#B7F36B] font-semibold flex items-center gap-1.5">
                  <NotebookPen className="w-3.5 h-3.5" />
                  Trade Journal: Why did you buy/sell?
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Support bounce + EMA-9 cross with 2% SL"
                  value={journalReason}
                  onChange={(e) => setJournalReason(e.target.value)}
                  className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={() => placeVirtualTrade('BUY')}
                  className="py-3 rounded-xl bg-[#B7F36B] text-[#092A1A] font-bold text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <TrendingUp className="w-4 h-4" />
                  BUY / LONG
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={() => placeVirtualTrade('SELL')}
                  className="py-3 rounded-xl bg-red-500 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <TrendingDown className="w-4 h-4" />
                  SELL / SHORT
                </motion.button>
              </div>
            </div>

            {/* Open Positions & Trade Journal Log */}
            <div className="lg:col-span-8 rounded-2xl bg-[#071F13] border border-white/15 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">Practice Portfolio &amp; Trade Journal</h3>
                <span className="text-xs text-white/60 flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5 text-[#B7F36B]" />
                  {openTrades.length} Open · {closedTrades.length} Closed
                </span>
              </div>

              {closingTrade && (
                <form
                  onSubmit={confirmCloseVirtualTrade}
                  className="rounded-xl bg-[#092A1A] border border-[#B7F36B]/40 p-4 space-y-2.5 text-xs"
                >
                  <p className="font-bold text-[#B7F36B]">
                    Close {closingTrade.direction} {closingTrade.symbol} — What did you learn from this trade?
                  </p>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Respected my Stop-Loss / Waited for candle close confirmation"
                    value={closeLessonText}
                    onChange={(e) => setCloseLessonText(e.target.value)}
                    className="w-full rounded-xl bg-white/5 border border-white/20 px-3 py-2 text-white"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-lg bg-[#B7F36B] text-[#092A1A] font-bold"
                    >
                      Confirm Close &amp; Save Lesson
                    </button>
                    <button
                      type="button"
                      onClick={() => setClosingTrade(null)}
                      className="px-3 py-1.5 rounded-lg bg-white/10 text-white/80"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {safeTrades.length === 0 ? (
                <p className="mt-4 text-xs text-white/60">
                  No practice positions opened yet. Write your Trade Journal thesis on the left and execute against live market prices.
                </p>
              ) : (
                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 text-white/55">
                      <tr>
                        <th className="py-2 pr-3">Instrument</th>
                        <th className="py-2 pr-3">Side</th>
                        <th className="py-2 pr-3">Entry / Mark</th>
                        <th className="py-2 pr-3">Live P&amp;L</th>
                        <th className="py-2 pr-3">Trade Journal</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {safeTrades.map((tr) => {
                        const mark =
                          tr.status === 'open'
                            ? quotePriceMap.get(tr.symbol) ?? tr.entryPrice
                            : tr.exitPrice ?? tr.entryPrice;
                        const livePnl =
                          tr.status === 'open'
                            ? (tr.direction === 'BUY' ? mark - tr.entryPrice : tr.entryPrice - mark) * tr.units
                            : tr.pnl ?? 0;
                        return (
                          <tr key={tr.id}>
                            <td className="py-2.5 pr-3">
                              <p className="font-semibold">{tr.symbol}</p>
                              <p className="text-[10px] font-mono-num text-white/55">{tr.units} units</p>
                            </td>
                            <td className={`py-2.5 pr-3 font-semibold ${tr.direction === 'BUY' ? 'text-[#B7F36B]' : 'text-red-400'}`}>
                              {tr.direction}
                            </td>
                            <td className="py-2.5 pr-3 font-mono-num text-[11px]">
                              {tr.entryPrice} → {mark}
                            </td>
                            <td className={`py-2.5 pr-3 font-mono-num font-bold ${livePnl >= 0 ? 'text-[#B7F36B]' : 'text-red-400'}`}>
                              {livePnl >= 0 ? '+' : ''}${livePnl.toFixed(2)}
                            </td>
                            <td className="py-2.5 pr-3 max-w-[210px]">
                              <p className="text-[11px] text-white/80 truncate">{tr.journalReason || tr.notes}</p>
                              {tr.journalLesson && (
                                <p className="text-[10px] text-[#B7F36B] truncate">Lesson: {tr.journalLesson}</p>
                              )}
                              {editingJournalId === tr.id && (
                                <div className="mt-1 flex gap-1">
                                  <input
                                    type="text"
                                    value={editingLessonText}
                                    onChange={(e) => setEditingLessonText(e.target.value)}
                                    placeholder="Lesson learned..."
                                    className="w-full rounded bg-white/10 px-2 py-1 text-[11px] text-white"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => saveJournalReflection(tr.id)}
                                    className="px-2 py-1 rounded bg-[#B7F36B] text-[#092A1A] text-[10px] font-bold"
                                  >
                                    Save
                                  </button>
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 text-right whitespace-nowrap">
                              {tr.status === 'open' ? (
                                <button
                                  onClick={() => {
                                    setClosingTrade(tr);
                                    setCloseLessonText('');
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-semibold"
                                >
                                  Close
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingJournalId(tr.id);
                                    setEditingLessonText(tr.journalLesson || '');
                                  }}
                                  className="px-2 py-1 rounded-lg bg-white/10 text-[10px] text-white/75 hover:text-white"
                                >
                                  {tr.journalLesson ? 'Edit Lesson' : 'Add Lesson'}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Top Traders Leaderboard */}
          <div className="rounded-2xl bg-[#071F13] border border-white/15 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="font-display text-base font-bold flex items-center gap-2 text-[#B7F36B]">
                <Trophy className="w-4 h-4" />
                Top Virtual Traders Leaderboard (Harare &amp; Global)
              </h3>
              <span className="text-[11px] text-white/60">Top 10 Leaderboard featured on Vusani Instagram</span>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
              {safeTopTraders.slice(0, 10).map((t, idx) => (
                <div
                  key={t.id}
                  className={`rounded-xl p-3 border ${
                    t.id === profile?.id
                      ? 'bg-[#0F5F2F]/60 border-[#B7F36B]'
                      : 'bg-white/5 border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono-num font-bold text-[#B7F36B]">#{idx + 1}</span>
                    <span className="font-mono-num text-[11px] text-white/65">{t.xp} XP</span>
                  </div>
                  <p className="font-semibold truncate mt-1">{t.displayName || 'Vusani Trader'}</p>
                  <p className="text-[10px] text-white/60 truncate">{t.city || 'Harare'}, {t.country || 'Zimbabwe'}</p>
                  <p className="font-mono-num font-bold text-sm text-[#B7F36B] mt-1">
                    ${Number(t.virtualBalance || 10000).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'education' && (
        <div className="grid lg:grid-cols-12 gap-5">
          {/* 30-Lesson Level Navigation */}
          <div className="lg:col-span-5 rounded-2xl bg-[#071F13] border border-white/15 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-[#B7F36B]">
                Vusani 30-Lesson Forex School
              </h3>
              <span className="text-xs font-mono-num text-white/65">
                {lessonCompletedCount}/30 done
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-[11px]">
              {[
                { id: 'beginner' as LessonLevel, label: 'Lvl 1: Beginner (1–10)' },
                { id: 'intermediate' as LessonLevel, label: 'Lvl 2: Interm. (11–20)' },
                { id: 'advanced' as LessonLevel, label: 'Lvl 3: Pro (21–30)' },
              ].map((lv) => (
                <button
                  key={lv.id}
                  onClick={() => setLevelFilter(lv.id)}
                  className={`px-2 py-2 rounded-lg font-semibold transition-colors ${
                    levelFilter === lv.id
                      ? 'bg-[#B7F36B] text-[#092A1A]'
                      : 'bg-white/5 text-white/75 hover:bg-white/10'
                  }`}
                >
                  {lv.label}
                </button>
              ))}
            </div>

            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {visibleLessons.map((lesson) => {
                const isSelected = activeLesson.id === lesson.id;
                const isDone = completedLessons.includes(lesson.id);
                const unlocked = isLessonUnlocked(lesson);
                return (
                  <button
                    key={lesson.id}
                    onClick={() => {
                      triggerHaptic('light');
                      setActiveLessonId(lesson.id);
                    }}
                    className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                      isSelected
                        ? 'bg-[#0F5F2F] border-[#B7F36B] text-white'
                        : unlocked
                          ? 'bg-white/5 border-white/10 text-white/85 hover:border-white/25'
                          : 'bg-white/[0.02] border-white/5 text-white/45'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono-num text-[#B7F36B]">
                        Lesson {lesson.number} · {lesson.type}
                      </span>
                      <span className="text-white/60 inline-flex items-center gap-1">
                        {isDone ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#B7F36B]" />
                        ) : !unlocked ? (
                          <Lock className="w-3.5 h-3.5 text-amber-300" />
                        ) : null}
                        {lesson.durationMinutes} min · +${lesson.virtualBonus}
                      </span>
                    </div>
                    <p className="font-display text-sm font-bold mt-1">{lesson.title}</p>
                    <p className="text-[11px] text-white/60 mt-1 font-mono-num">
                      {unlocked
                        ? `Chart: ${lesson.chartPreset.symbol} (${lesson.chartPreset.timeframe})`
                        : `Locked — complete Lesson ${lesson.order - 1} first`}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Interactive Lesson Detail & Quiz */}
          <div className="lg:col-span-7 rounded-2xl bg-[#071F13] border border-white/15 p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
              <div>
                <p className="text-xs font-medium text-[#B7F36B]">
                  Lesson {activeLesson.number} · {activeLesson.level.toUpperCase()} · {activeLesson.type} · {activeLesson.durationMinutes} min
                </p>
                <h2 className="font-display text-xl font-bold mt-1">{activeLesson.title}</h2>
              </div>
              {completedLessons.includes(activeLesson.id) ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0F5F2F] text-[#B7F36B] text-xs font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Completed (+${activeLesson.virtualBonus})
                </span>
              ) : !isLessonUnlocked(activeLesson) ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500/20 text-amber-300 text-xs font-bold">
                  <Lock className="w-3.5 h-3.5" />
                  Complete Lesson {activeLesson.order - 1} first
                </span>
              ) : null}
            </div>

            <p className="text-sm text-white/85 leading-relaxed">{activeLesson.summary}</p>

            <div className="rounded-xl bg-white/5 border border-white/10 p-4 space-y-2">
              <p className="text-xs font-bold text-[#B7F36B]">Key Takeaways</p>
              <ul className="space-y-1.5 text-xs text-white/85">
                {activeLesson.takeaways.map((tip) => (
                  <li key={tip} className="flex items-start gap-2">
                    <span className="text-[#B7F36B] font-bold">•</span>
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Interactive Chart & AI Actions */}
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => loadLessonOnChart(activeLesson)}
                className="px-4 py-2.5 rounded-xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                Load {activeLesson.chartPreset.symbol} ({activeLesson.chartPreset.timeframe}) on Live Chart
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubTab('educator');
                  void sendEducatorPrompt(
                    `Explain Lesson ${activeLesson.number} ("${activeLesson.title}") using live ${activeLesson.chartPreset.symbol} conditions right now.`
                  );
                }}
                className="px-4 py-2.5 rounded-xl border border-white/20 text-xs font-semibold hover:bg-white/10 inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#B7F36B]" />
                Ask AI Educator About This
              </button>
            </div>

            {/* Interactive Knowledge Check */}
            <div className="rounded-xl bg-[#092A1A] border border-white/15 p-4 space-y-3">
              <p className="text-xs font-bold text-[#B7F36B]">
                {activeLesson.type === 'Exam'
                  ? 'Final Level 3 Certification Check'
                  : activeLesson.type === 'Quiz'
                    ? 'Graduation Quiz Question'
                    : 'Quick Knowledge Check'}
              </p>
              <p className="text-sm font-semibold">{activeLesson.quiz.question}</p>
              <div className="space-y-2">
                {activeLesson.quiz.options.map((opt, idx) => {
                  const chosen = quizAnswers[activeLesson.id];
                  const isPicked = chosen === idx;
                  const isRight = idx === activeLesson.quiz.correctIndex;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        triggerHaptic(isRight ? 'success' : 'light');
                        setQuizAnswers((prev) => ({ ...prev, [activeLesson.id]: idx }));
                      }}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs transition-colors ${
                        isPicked
                          ? isRight
                            ? 'bg-[#0F5F2F] border-[#B7F36B] text-white font-semibold'
                            : 'bg-red-950/60 border-red-400 text-red-200'
                          : 'bg-white/5 border-white/10 text-white/85 hover:bg-white/10'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>

              {quizAnswers[activeLesson.id] !== undefined && (
                <p
                  className={`text-xs leading-relaxed ${
                    quizAnswers[activeLesson.id] === activeLesson.quiz.correctIndex
                      ? 'text-[#B7F36B]'
                      : 'text-amber-300'
                  }`}
                >
                  {quizAnswers[activeLesson.id] === activeLesson.quiz.correctIndex ? 'Correct: ' : 'Tip: '}
                  {activeLesson.quiz.explanation}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs text-white/65">
                Reward: +{activeLesson.xpReward} XP &amp; +${activeLesson.virtualBonus} Virtual Balance
              </span>
              <div className="flex flex-wrap gap-2">
                {(isLevel3Certified || activeLesson.id === 'lesson-30') && isLevel3Certified && (
                  <button
                    type="button"
                    onClick={() =>
                      exportCertificatePDF({
                        studentName: profile?.displayName || profile?.email || 'Vusani Trader',
                        courseTitle: 'Certified Vusani Trader — Level 3 (30-Lesson Forex School)',
                        certificateCode: `VUS-TRD-${profile?.id || '01'}-L3`,
                        completedDate: new Date().toLocaleDateString(),
                      })
                    }
                    className="px-4 py-2.5 rounded-xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    Download Certified Vusani Trader PDF
                  </button>
                )}

                <button
                  type="button"
                  disabled={
                    completingLesson ||
                    completedLessons.includes(activeLesson.id) ||
                    !isLessonUnlocked(activeLesson)
                  }
                  onClick={() => completeLesson(activeLesson)}
                  className="px-5 py-2.5 rounded-xl bg-[#0F5F2F] hover:bg-[#14743B] border border-[#B7F36B]/50 text-[#B7F36B] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Award className="w-4 h-4" />
                  {completedLessons.includes(activeLesson.id)
                    ? 'Lesson Completed'
                    : completingLesson
                      ? 'Saving Progress...'
                      : `Complete Lesson (+${activeLesson.xpReward} XP · +$${activeLesson.virtualBonus})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'educator' && (
        <div className="rounded-2xl bg-[#071F13] border border-white/15 p-5 space-y-4">
          <p className="text-xs text-white/70">
            Streaming AI Market Educator — ask about order books, candlestick structure, EMA/SMA strategy, or risk sizing on {symbol}.
          </p>
          <div className="ai-chat !text-white space-y-3 max-h-72 overflow-y-auto">
            {eduMessages.map((m, i) => (
              <div
                key={i}
                className={`p-3.5 rounded-xl ${
                  m.role === 'user' ? 'bg-[#0F5F2F] text-white ml-8' : 'bg-white/10 text-white/95 mr-8'
                }`}
              >
                {m.content ? (
                  m.role === 'assistant' ? (
                    <FormattedAiMessage content={m.content} />
                  ) : (
                    <div className="ai-message whitespace-pre-wrap">{m.content}</div>
                  )
                ) : (
                  <span className="ai-message opacity-75">Streaming market breakdown...</span>
                )}
              </div>
            ))}
          </div>
          <form onSubmit={askEducator} className="flex gap-2">
            <input
              type="text"
              value={eduPrompt}
              onChange={(e) => setEduPrompt(e.target.value)}
              placeholder={`Ask about ${symbol} trend, order book liquidity, or risk sizing...`}
              className="flex-1 rounded-xl bg-white/5 border border-white/15 px-4 py-2.5 text-sm text-white"
            />
            <button
              type="submit"
              disabled={eduBusy}
              className="px-4 py-2.5 rounded-xl bg-[#B7F36B] text-[#092A1A] font-bold text-xs inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              {eduBusy ? 'Streaming...' : 'Ask'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
