import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Calculator, Camera, ChevronDown, Download, Image as ImageIcon, LayoutGrid, MessageCircle, Plus, Receipt, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../../lib/api.ts';
import { exportInvoicePDF, exportTextPDF } from '../../lib/export.ts';
import { useOnlineStatus } from '../../hooks/usePWA.tsx';
import {
  awardLocalXp,
  enqueueSync,
  flushSyncQueue,
  getLocalFinanceData,
  getSyncQueue,
  saveLocalFinanceData,
} from '../../lib/offlineStore.ts';
import { pickOrTakePhoto } from '../../lib/settings.ts';
import { touchStreak } from '../../lib/streaks.ts';
import { earnAiCredits } from '../../lib/aiCredits.ts';
import { NumberCountUp, ScrollReveal } from '../MotionPrimitives.tsx';
import { CategorySheet, type CategoryNavItem } from '../CategoryNav.tsx';

interface TxRecord {
  id: number;
  type: 'income' | 'expense' | 'sale';
  category: string;
  amount: number;
  currency: string;
  description: string;
  recordSource: 'actual' | 'ai_estimate';
  txDate: string;
  receiptRef: string;
  offlinePending?: boolean;
}

interface BudgetRecord {
  id: number;
  category: string;
  limitAmount: number;
  period: string;
  currency: string;
}

interface InvoiceRecord {
  id: number;
  invoiceNumber: string;
  clientName: string;
  clientEmail: string;
  items: Array<{ description: string; quantity: number; unitPrice: number }>;
  totalAmount: number;
  currency: string;
  status: string;
  dueDate: string;
}

function parseQuickSalePrompt(input: string): { qty: number; item: string; total: number } {
  const clean = input.trim();
  const amountMatch = clean.match(/\$?\s*(\d+(?:\.\d+)?)\s*$/);
  const total = amountMatch ? Number(amountMatch[1]) : 50;
  const qtyMatch = clean.match(/(?:sold|sell|invoice|receipt)?\s*(\d+)\s+([a-zA-Z0-9\s]+?)(?:\s*[-–@for]+\s*\$?\d+(?:\.\d+)?\s*)?$/i);
  const qty = qtyMatch ? Math.max(1, Number(qtyMatch[1])) : 1;
  const item = qtyMatch ? qtyMatch[2].trim() : clean.replace(/\$?\s*\d+(?:\.\d+)?\s*$/, '').trim() || 'Goods Sold';
  return { qty, item, total };
}

export const FinanceTool: React.FC<{ calculatorOnly?: boolean }> = ({ calculatorOnly = false }) => {
  const { activeBusiness, notify, refreshWorkspace } = useAuth();
  const isOnline = useOnlineStatus();

  const initialFin = getLocalFinanceData();
  const { theme: c, isDark } = useTheme();
  const subtleBorder = 'var(--border)';
  const [transactions, setTransactions] = useState<TxRecord[]>(initialFin.transactions);
  const [budgets, setBudgets] = useState<BudgetRecord[]>(initialFin.budgets);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>(initialFin.invoices);
  const [offlineQueueCount, setOfflineQueueCount] = useState(() => getSyncQueue().length);
  const location = useLocation();
  const [subTabSheetOpen, setSubTabSheetOpen] = useState(false);
  const [subTab, setSubTab] = useState<'ledger' | 'budgets' | 'invoices' | 'calculator'>(() => {
    if (calculatorOnly) return 'calculator';
    const search = location.search || (typeof window !== 'undefined' ? window.location.search : '');
    const sub = new URLSearchParams(search).get('sub');
    if (sub === 'invoices' || sub === 'calculator' || sub === 'budgets' || sub === 'ledger') {
      return sub;
    }
    return 'ledger';
  });

  useEffect(() => {
    if (calculatorOnly) {
      setSubTab('calculator');
      return;
    }
    const sub = new URLSearchParams(location.search).get('sub');
    if (sub === 'invoices' || sub === 'calculator' || sub === 'budgets' || sub === 'ledger') {
      setSubTab(sub);
    }
  }, [location.search, calculatorOnly]);

  const [txForm, setTxForm] = useState({
    type: 'sale' as 'income' | 'expense' | 'sale',
    category: 'Sales',
    amount: '',
    currency: activeBusiness?.currency || 'USD',
    description: '',
    recordSource: 'actual' as 'actual' | 'ai_estimate',
    txDate: new Date().toISOString().slice(0, 10),
    receiptRef: '',
  });
  const [receiptPhoto, setReceiptPhoto] = useState<string | null>(null);
  const receiptFileInputRef = React.useRef<HTMLInputElement | null>(null);

  const handleAttachReceipt = async (source: 'camera' | 'gallery') => {
    const res = await pickOrTakePhoto(source);
    if (res.dataUrl) {
      setReceiptPhoto(res.dataUrl);
      if (!txForm.receiptRef) {
        setTxForm((p) => ({ ...p, receiptRef: `PHOTO-${Date.now().toString().slice(-5)}` }));
      }
      notify('Receipt photo attached.', 'success');
    } else if (res.error === 'use_file_input') {
      receiptFileInputRef.current?.click();
    } else if (res.error) {
      notify(res.error, 'info');
    }
  };

  const [budgetForm, setBudgetForm] = useState({
    category: 'Inventory',
    limitAmount: '',
    period: 'Monthly',
    currency: activeBusiness?.currency || 'USD',
  });

  const [invForm, setInvForm] = useState({
    clientName: '',
    clientEmail: '',
    dueDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    currency: activeBusiness?.currency || 'USD',
    itemDesc: 'Consulting & Supply Package',
    quantity: 1,
    unitPrice: 120,
  });

  // Quick Sale -> ZIMRA Invoice Maker state
  const [quickSaleText, setQuickSaleText] = useState('Sold 5 Baobab - $50');
  const [quickClient, setQuickClient] = useState('Walk-in Cash Customer');
  const [quickBusy, setQuickBusy] = useState(false);

  // Smart Price Calculator state
  const [calcForm, setCalcForm] = useState({
    itemCost: '10',
    transportCost: '2',
    ecoCashFeePct: '2',
    desiredProfit: '6',
    zigRate: '27',
  });

  const loadFinance = useCallback(async () => {
    setOfflineQueueCount(getSyncQueue().length);
    const local = getLocalFinanceData();
    try {
      const data = await apiFetch<{
        transactions: TxRecord[];
        budgets: BudgetRecord[];
        invoices: InvoiceRecord[];
      }>('/api/finance');
      const apiTx = Array.isArray(data?.transactions) ? data.transactions : [];
      const apiBudgets = Array.isArray(data?.budgets) ? data.budgets : [];
      const apiInvoices = Array.isArray(data?.invoices) ? data.invoices : [];
      const pendingTxs = (local.transactions || []).filter((t: TxRecord) => t.id < 0 || t.offlinePending);
      const pendingBudgets = (local.budgets || []).filter((b: BudgetRecord) => b.id < 0);
      const pendingInvoices = (local.invoices || []).filter((inv: InvoiceRecord) => inv.id < 0);
      const mergedTx = [...pendingTxs, ...apiTx];
      const mergedBudgets = [...pendingBudgets, ...apiBudgets];
      const mergedInvoices = [...pendingInvoices, ...apiInvoices];
      setTransactions(mergedTx);
      setBudgets(mergedBudgets);
      setInvoices(mergedInvoices);
      saveLocalFinanceData({
        transactions: mergedTx,
        budgets: mergedBudgets,
        invoices: mergedInvoices,
      });
    } catch (err: any) {
      setTransactions(local.transactions);
      setBudgets(local.budgets);
      setInvoices(local.invoices);
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load financial records.', 'error');
      }
    }
  }, [notify]);

  const syncOfflineQueue = useCallback(async () => {
    if (!navigator.onLine) return;
    const synced = await flushSyncQueue();
    setOfflineQueueCount(getSyncQueue().length);
    if (synced > 0) {
      await Promise.all([loadFinance(), refreshWorkspace()]);
      notify(`Synced ${synced} offline record(s) to cloud.`, 'success');
    }
  }, [loadFinance, notify, refreshWorkspace]);

  useEffect(() => {
    loadFinance();
  }, [loadFinance]);

  useEffect(() => {
    if (isOnline && offlineQueueCount > 0) {
      syncOfflineQueue();
    }
  }, [isOnline, offlineQueueCount, syncOfflineQueue]);

  const safeTransactions = Array.isArray(transactions) ? transactions : [];
  const actuals = safeTransactions.filter((t) => t?.recordSource === 'actual');
  const estimates = safeTransactions.filter((t) => t?.recordSource === 'ai_estimate');

  const actualRevenue = actuals
    .filter((t) => t?.type === 'income' || t?.type === 'sale')
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const actualExpenses = actuals
    .filter((t) => t?.type === 'expense')
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const netProfit = actualRevenue - actualExpenses;

  const estimatedRevenue = estimates
    .filter((t) => t?.type === 'income' || t?.type === 'sale')
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const estimatedExpenses = estimates
    .filter((t) => t?.type === 'expense')
    .reduce((s, t) => s + Number(t.amount || 0), 0);

  const saveTxLocally = (payload: any) => {
    const localRecord: TxRecord = {
      ...payload,
      id: -Date.now(),
      offlinePending: true,
    };
    const next = [localRecord, ...safeTransactions];
    setTransactions(next);
    saveLocalFinanceData({ transactions: next });
    const q = enqueueSync('POST', '/api/finance/transactions', payload);
    setOfflineQueueCount(q.length);
    awardLocalXp(40);
    touchStreak(true);
    earnAiCredits(5, 'Saved ledger transaction');
    setTxForm({ ...txForm, amount: '', description: '', receiptRef: '' });
    setReceiptPhoto(null);
    refreshWorkspace();
    notify('Saved locally (+40 XP, +5 AI Credits) — will sync when online.', 'info');
  };

  const handleAddTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      ...txForm,
      amount: Number(txForm.amount),
      businessId: activeBusiness?.id,
    };

    if (!navigator.onLine) {
      saveTxLocally(payload);
      return;
    }

    try {
      await apiFetch('/api/finance/transactions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      touchStreak(true);
      earnAiCredits(5, 'Saved ledger transaction');
      setTxForm({ ...txForm, amount: '', description: '', receiptRef: '' });
      setReceiptPhoto(null);
      await Promise.all([loadFinance(), refreshWorkspace()]);
      notify('Financial record saved (+40 XP, +5 AI Credits).', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        saveTxLocally(payload);
      } else {
        notify(err.message || 'Could not save transaction.', 'error');
      }
    }
  };

  const handleDeleteTx = async (id: number) => {
    const next = safeTransactions.filter((t) => t.id !== id);
    setTransactions(next);
    saveLocalFinanceData({ transactions: next });
    if (id < 0) return;
    try {
      await apiFetch(`/api/finance/transactions/${id}`, { method: 'DELETE' });
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const q = enqueueSync('DELETE', `/api/finance/transactions/${id}`);
        setOfflineQueueCount(q.length);
      }
    }
  };

  const handleAddBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      ...budgetForm,
      limitAmount: Number(budgetForm.limitAmount),
      businessId: activeBusiness?.id,
    };
    try {
      await apiFetch('/api/finance/budgets', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setBudgetForm({ ...budgetForm, limitAmount: '' });
      await loadFinance();
      notify('Budget target saved.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const localBudget: BudgetRecord = {
          id: -Date.now(),
          category: payload.category,
          limitAmount: Number(payload.limitAmount || 0),
          period: payload.period,
          currency: payload.currency,
        };
        const next = [localBudget, ...(budgets ?? [])];
        setBudgets(next);
        saveLocalFinanceData({ budgets: next });
        const q = enqueueSync('POST', '/api/finance/budgets', payload);
        setOfflineQueueCount(q.length);
        setBudgetForm({ ...budgetForm, limitAmount: '' });
        notify('Saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Failed to save budget.', 'error');
      }
    }
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const items = [
      {
        description: invForm.itemDesc,
        quantity: Number(invForm.quantity),
        unitPrice: Number(invForm.unitPrice),
      },
    ];
    const payload = {
      clientName: invForm.clientName,
      clientEmail: invForm.clientEmail,
      dueDate: invForm.dueDate,
      currency: invForm.currency,
      businessId: activeBusiness?.id,
      items,
    };
    try {
      await apiFetch('/api/finance/invoices', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setInvForm({ ...invForm, clientName: '', clientEmail: '' });
      await loadFinance();
      notify('ZIMRA-ready invoice created.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const totalAmount = items.reduce((s, it) => s + it.quantity * it.unitPrice, 0);
        const localInv: InvoiceRecord = {
          id: -Date.now(),
          invoiceNumber: `INV-${Date.now().toString().slice(-6)}`,
          clientName: invForm.clientName,
          clientEmail: invForm.clientEmail,
          items,
          totalAmount,
          currency: invForm.currency,
          status: 'unpaid',
          dueDate: invForm.dueDate,
        };
        const next = [localInv, ...(invoices ?? [])];
        setInvoices(next);
        saveLocalFinanceData({ invoices: next });
        const q = enqueueSync('POST', '/api/finance/invoices', payload);
        setOfflineQueueCount(q.length);
        setInvForm({ ...invForm, clientName: '', clientEmail: '' });
        notify('Saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Failed to create invoice.', 'error');
      }
    }
  };

  const handleQuickInvoicePDF = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseQuickSalePrompt(quickSaleText);
    const unitPrice = Number((parsed.total / parsed.qty).toFixed(2));
    const payload = {
      clientName: quickClient || 'Walk-in Cash Customer',
      clientEmail: '',
      dueDate: new Date().toISOString().slice(0, 10),
      currency: 'USD',
      businessId: activeBusiness?.id,
      items: [{ description: `${parsed.item} (ZIMRA Receipt)`, quantity: parsed.qty, unitPrice }],
    };
    setQuickBusy(true);
    try {
      const res = await apiFetch<{ invoice: InvoiceRecord }>('/api/finance/invoices', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await loadFinance();
      exportInvoicePDF({
        ...res.invoice,
        businessName: `${activeBusiness?.name || 'Vusani SME'} · ZIMRA Ready`,
      });
      notify(`Invoice ${res.invoice.invoiceNumber} created and downloaded.`, 'success');
    } catch {
      const localInv: InvoiceRecord = {
        id: -Date.now(),
        invoiceNumber: `INV-${Date.now().toString().slice(-6)}`,
        clientName: payload.clientName,
        clientEmail: '',
        currency: 'USD',
        dueDate: payload.dueDate,
        status: 'paid',
        items: payload.items,
        totalAmount: parsed.total,
      };
      const next = [localInv, ...(invoices ?? [])];
      setInvoices(next);
      saveLocalFinanceData({ invoices: next });
      const q = enqueueSync('POST', '/api/finance/invoices', payload);
      setOfflineQueueCount(q.length);
      exportInvoicePDF({
        ...localInv,
        businessName: `${activeBusiness?.name || 'Vusani SME'} · ZIMRA Ready`,
      });
      notify('Instant offline PDF invoice downloaded & saved locally.', 'info');
    } finally {
      setQuickBusy(false);
    }
  };

  const handleExportReport = () => {
    exportTextPDF(
      `${activeBusiness?.name || 'Vusani'} — Financial Performance Report`,
      `Generated ${new Date().toLocaleDateString()} · Actuals & Forecasts Separated`,
      [
        {
          heading: 'Verified Actuals Summary',
          body: `Actual Revenue & Sales: $${actualRevenue.toFixed(2)}\nActual Operating Expenses: $${actualExpenses.toFixed(2)}\nActual Net Profit / Loss: $${netProfit.toFixed(2)}\nTotal Actual Transactions: ${actuals.length}`,
        },
        {
          heading: 'Forecast / AI Estimate Summary',
          body: `Projected Revenue: $${estimatedRevenue.toFixed(2)}\nProjected Expenses: $${estimatedExpenses.toFixed(2)}\nForecasted Net Margin: $${(estimatedRevenue - estimatedExpenses).toFixed(2)}`,
        },
        {
          heading: 'Detailed Ledger Entries',
          body:
            transactions
              .map(
                (t) =>
                  `${t.txDate} | ${t.recordSource.toUpperCase()} | ${t.type.toUpperCase()} | ${t.category} | ${t.currency} ${Number(t.amount).toFixed(2)} | ${t.description}`
              )
              .join('\n') || 'No entries recorded.',
        },
      ],
      `Vusani_Financial_Report_${Date.now()}.pdf`
    );
  };

  // Smart Price Calculator math
  const costVal = Math.max(0, Number(calcForm.itemCost || 0));
  const transportVal = Math.max(0, Number(calcForm.transportCost || 0));
  const profitVal = Math.max(0, Number(calcForm.desiredProfit || 0));
  const feePct = Math.min(25, Math.max(0, Number(calcForm.ecoCashFeePct || 0))) / 100;
  const zigRate = Math.max(1, Number(calcForm.zigRate || 27));
  const baseSubtotal = costVal + transportVal + profitVal;
  const recommendedUsd = feePct < 1 ? baseSubtotal / (1 - feePct) : baseSubtotal;
  const ecoCashFeeUsd = recommendedUsd - baseSubtotal;
  const recommendedZig = recommendedUsd * zigRate;

  return (
    <div className="space-y-6">
      {/* Offline Mode Status */}
      {(!isOnline || offlineQueueCount > 0) && (
        <div className="px-1 flex flex-wrap items-center justify-between gap-3 text-[15px]" style={{ color: c.grey }}>
          <span className="inline-flex items-center gap-2">
            <WifiOff className="w-4 h-4" style={{ color: c.primary }} />
            {offlineQueueCount} entry(s) cached locally {isOnline ? '· ready to sync' : '· offline'}
          </span>
          {isOnline && offlineQueueCount > 0 && (
            <button
              type="button"
              onClick={syncOfflineQueue}
              className="text-[15px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              style={{ color: c.primary }}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync now
            </button>
          )}
        </div>
      )}

      {/* Plain Typographic KPIs (no card/borders) */}
      {!calculatorOnly && (
        <ScrollReveal>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4 px-1">
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>Actual Revenue</p>
              <p className="text-[28px] leading-[34px] font-bold tracking-[-0.03em] font-mono-num mt-0.5" style={{ color: c.text }}>
                <NumberCountUp value={actualRevenue} prefix="$" decimals={2} />
              </p>
            </div>
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>Expenses</p>
              <p className="text-[28px] leading-[34px] font-bold tracking-[-0.03em] font-mono-num mt-0.5" style={{ color: c.text }}>
                <NumberCountUp value={actualExpenses} prefix="$" decimals={2} />
              </p>
            </div>
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>Net Profit</p>
              <p className={`text-[28px] leading-[34px] font-bold tracking-[-0.03em] font-mono-num mt-0.5 ${netProfit < 0 ? 'text-red-600' : ''}`} style={netProfit >= 0 ? { color: c.primary } : undefined}>
                <NumberCountUp value={netProfit} prefix="$" decimals={2} />
              </p>
            </div>
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>Forecast</p>
              <p className="text-[28px] leading-[34px] font-bold tracking-[-0.03em] font-mono-num mt-0.5" style={{ color: c.text }}>
                <NumberCountUp value={estimatedRevenue} prefix="$" decimals={2} />
              </p>
            </div>
          </div>
        </ScrollReveal>
      )}

      {/* Sub-navigation moved behind compact switcher button + bottom sheet */}
      {!calculatorOnly && (
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSubTabSheetOpen(true)}
            aria-label="Switch finance view"
            className="inline-flex items-center gap-2 py-1 text-[16px] font-semibold cursor-pointer hover:opacity-80"
            style={{ color: c.text }}
          >
            <span
              className="h-8 px-2 rounded-[9px] inline-flex items-center gap-1"
              style={{ backgroundColor: 'var(--vusani-stone)' }}
            >
              <LayoutGrid className="w-3.5 h-3.5" strokeWidth={1.9} />
              <ChevronDown className="w-3 h-3 opacity-70" strokeWidth={2} />
            </span>
            <span>
              {subTab === 'ledger'
                ? 'Income, Sales & Expenses'
                : subTab === 'budgets'
                  ? 'Budgets'
                  : subTab === 'invoices'
                    ? 'Invoices & Receipts'
                    : 'Price Calculator'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleExportReport}
            className="inline-flex items-center gap-1.5 text-[14px] font-semibold cursor-pointer shrink-0"
            style={{ color: c.primary }}
          >
            <Download className="w-4 h-4" />
            PDF
          </button>
          <CategorySheet
            open={subTabSheetOpen}
            onClose={() => setSubTabSheetOpen(false)}
            title="Finance"
            activeId={subTab}
            onSelect={(id) => setSubTab(id)}
            items={[
              { id: 'ledger', label: 'Income, Sales & Expenses', icon: Receipt },
              { id: 'budgets', label: 'Budgets', icon: Plus },
              { id: 'invoices', label: 'Invoices & Receipts', icon: Download },
              { id: 'calculator', label: 'Price Calculator', icon: Calculator },
            ] as Array<CategoryNavItem<'ledger' | 'budgets' | 'invoices' | 'calculator'>>}
          />
        </div>
      )}

      {subTab === 'ledger' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleAddTx} className="lg:col-span-4 space-y-3">
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Record Entry
            </p>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={txForm.type}
                  onChange={(e) => setTxForm({ ...txForm, type: e.target.value as any })}
                  className="h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
                >
                  <option value="sale">Sale</option>
                  <option value="income">Income</option>
                  <option value="expense">Expense</option>
                </select>
                <select
                  value={txForm.recordSource}
                  onChange={(e) => setTxForm({ ...txForm, recordSource: e.target.value as any })}
                  className="h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
                >
                  <option value="actual">Actual</option>
                  <option value="ai_estimate">Estimate</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="Amount"
                  value={txForm.amount}
                  onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })}
                  className="h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
                />
                <select
                  value={txForm.currency}
                  onChange={(e) => setTxForm({ ...txForm, currency: e.target.value })}
                  className="h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
                >
                  <option value="USD">USD</option>
                  <option value="ZiG">ZiG</option>
                  <option value="ZAR">ZAR</option>
                </select>
              </div>
              <input
                type="text"
                required
                placeholder="Category (e.g. Inventory, Rent)"
                value={txForm.category}
                onChange={(e) => setTxForm({ ...txForm, category: e.target.value })}
                className="w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
              />
              <input
                type="text"
                required
                placeholder="Description"
                value={txForm.description}
                onChange={(e) => setTxForm({ ...txForm, description: e.target.value })}
                className="w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  required
                  value={txForm.txDate}
                  onChange={(e) => setTxForm({ ...txForm, txDate: e.target.value })}
                  className="h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[15px] outline-none border-0"
                />
                <input
                  type="text"
                  placeholder="Receipt ref"
                  value={txForm.receiptRef}
                  onChange={(e) => setTxForm({ ...txForm, receiptRef: e.target.value })}
                  className="h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
                />
              </div>
              <input
                ref={receiptFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    setReceiptPhoto(String(reader.result || ''));
                    if (!txForm.receiptRef) {
                      setTxForm((p) => ({ ...p, receiptRef: `PHOTO-${Date.now().toString().slice(-5)}` }));
                    }
                    notify('Receipt photo attached.', 'success');
                  };
                  reader.readAsDataURL(file);
                }}
              />
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => handleAttachReceipt('camera')}
                  className="text-[15px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  style={{ color: c.primary }}
                >
                  <Camera className="w-4 h-4" />
                  Take Photo
                </button>
                <button
                  type="button"
                  onClick={() => handleAttachReceipt('gallery')}
                  className="text-[15px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  style={{ color: c.primary }}
                >
                  <ImageIcon className="w-4 h-4" />
                  Gallery
                </button>
              </div>
              {receiptPhoto && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <img src={receiptPhoto} alt="Receipt preview" className="w-10 h-10 rounded-[8px] object-cover" />
                  <span className="text-[14px] flex-1" style={{ color: c.grey }}>Receipt attached</span>
                  <button
                    type="button"
                    onClick={() => setReceiptPhoto(null)}
                    className="text-[14px] text-red-600 font-semibold cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              )}
              <button
                type="submit"
                className="w-full h-[48px] rounded-[12px] text-[16px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                style={{ backgroundColor: c.primary, color: c.onPrimary }}
              >
                <Plus className="w-4 h-4" />
                Save Transaction
              </button>
            </div>
          </form>

          <div className="lg:col-span-8 space-y-3">
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Ledger &amp; Receipts
            </p>
            {safeTransactions.length === 0 ? (
              <p className="text-[15px]" style={{ color: c.grey }}>No financial records yet.</p>
            ) : (
              <div className="space-y-4">
                {safeTransactions.map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[17px] leading-[22px] truncate" style={{ color: c.text }}>
                        {t.description}
                      </p>
                      <p className="text-[14px] truncate" style={{ color: c.grey }}>
                        {t.txDate} · {t.category}
                        {t.receiptRef ? ` · ${t.receiptRef}` : ''}
                        {t.offlinePending ? ' · Pending sync' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className="font-mono-num text-[16px] font-semibold"
                        style={{ color: t.type === 'expense' ? '#B45309' : c.primary }}
                      >
                        {t.type === 'expense' ? '-' : '+'}{t.currency} {Number(t.amount).toFixed(2)}
                      </span>
                      {!t.offlinePending && (
                        <button
                          type="button"
                          onClick={() => handleDeleteTx(t.id)}
                          aria-label="Delete record"
                          className="cursor-pointer opacity-60 hover:opacity-100 hover:text-red-600"
                          style={{ color: c.grey }}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'budgets' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleAddBudget} className="lg:col-span-4 space-y-3">
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Create Budget
            </p>
            <div className="space-y-3">
              <input
                type="text"
                required
                placeholder="Category (e.g. Marketing, Rent)"
                value={budgetForm.category}
                onChange={(e) => setBudgetForm({ ...budgetForm, category: e.target.value })}
                className="w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
              />
              <input
                type="number"
                required
                placeholder="Limit amount"
                value={budgetForm.limitAmount}
                onChange={(e) => setBudgetForm({ ...budgetForm, limitAmount: e.target.value })}
                className="w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
              />
              <button
                type="submit"
                className="w-full h-[48px] rounded-[12px] text-[16px] font-semibold cursor-pointer"
                style={{ backgroundColor: c.primary, color: c.onPrimary }}
              >
                Add Budget Target
              </button>
            </div>
          </form>

          <div className="lg:col-span-8 space-y-3">
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Active Budgets
            </p>
            {(budgets ?? []).length === 0 ? (
              <p className="text-[15px]" style={{ color: c.grey }}>No budgets set yet.</p>
            ) : (
              <div className="space-y-4">
                {(budgets ?? []).map((b) => {
                  const spent = actuals
                    .filter((t) => t?.type === 'expense' && (t?.category || '').toLowerCase() === (b?.category || '').toLowerCase())
                    .reduce((s, t) => s + Number(t.amount), 0);
                  const pct = Math.min(100, Math.round((spent / Math.max(1, b.limitAmount)) * 100));
                  return (
                    <div key={b.id} className="space-y-2">
                      <div className="flex justify-between text-[15px]">
                        <span style={{ color: c.text }}>{b.category} ({b.period})</span>
                        <span className="font-mono-num" style={{ color: c.grey }}>
                          {b.currency} {spent.toFixed(2)} / {b.limitAmount.toFixed(2)} ({pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border)' }}>
                        <div
                          style={{ width: `${pct}%`, backgroundColor: pct > 90 ? '#DC2626' : c.primary }}
                          className="h-full rounded-full"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'invoices' && (
        <div className="space-y-6">
          <form onSubmit={handleQuickInvoicePDF} className="space-y-3">
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Quick Invoice & Receipt
            </p>
            <div className="flex flex-col lg:flex-row lg:items-end gap-3">
              <input
                type="text"
                required
                placeholder='Type e.g. "Sold 5 Baobab - $50"'
                value={quickSaleText}
                onChange={(e) => setQuickSaleText(e.target.value)}
                className="flex-1 h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3.5 text-[16px] outline-none border-0"
              />
              <input
                type="text"
                value={quickClient}
                onChange={(e) => setQuickClient(e.target.value)}
                placeholder="Customer name"
                className="sm:w-56 h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3.5 text-[16px] outline-none border-0"
              />
              <button
                type="submit"
                disabled={quickBusy}
                className="px-5 h-[46px] rounded-[12px] text-[16px] font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: c.primary, color: c.onPrimary }}
              >
                {quickBusy ? 'Creating...' : 'Make PDF Invoice'}
              </button>
            </div>
          </form>

          <div className="grid lg:grid-cols-12 gap-6">
            <form onSubmit={handleCreateInvoice} className="lg:col-span-4 space-y-3">
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                Client Invoice
              </p>
              <div className="space-y-3">
                <input
                  type="text"
                  required
                  placeholder="Client name"
                  value={invForm.clientName}
                  onChange={(e) => setInvForm({ ...invForm, clientName: e.target.value })}
                  className="w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
                />
                <input
                  type="email"
                  placeholder="Client email"
                  value={invForm.clientEmail}
                  onChange={(e) => setInvForm({ ...invForm, clientEmail: e.target.value })}
                  className="w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
                />
                <input
                  type="text"
                  required
                  placeholder="Item description"
                  value={invForm.itemDesc}
                  onChange={(e) => setInvForm({ ...invForm, itemDesc: e.target.value })}
                  className="w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min="1"
                    required
                    value={invForm.quantity}
                    onChange={(e) => setInvForm({ ...invForm, quantity: Number(e.target.value) })}
                    className="h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={invForm.unitPrice}
                    onChange={(e) => setInvForm({ ...invForm, unitPrice: Number(e.target.value) })}
                    className="h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[16px] outline-none border-0"
                  />
                </div>
                <input
                  type="date"
                  required
                  value={invForm.dueDate}
                  onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })}
                  className="w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3 text-[15px] outline-none border-0"
                />
                <button
                  type="submit"
                  className="w-full h-[48px] rounded-[12px] text-[16px] font-semibold cursor-pointer"
                  style={{ backgroundColor: c.primary, color: c.onPrimary }}
                >
                  Create Invoice
                </button>
              </div>
            </form>

            <div className="lg:col-span-8 space-y-3">
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                Invoices &amp; Receipts ({(invoices ?? []).length})
              </p>
              {(invoices ?? []).length === 0 ? (
                <p className="text-[15px]" style={{ color: c.grey }}>No invoices generated yet.</p>
              ) : (
                <div className="space-y-4">
                  {(invoices ?? []).map((inv) => {
                    const waShareMsg = encodeURIComponent(
                      `Invoice ${inv.invoiceNumber} from ${activeBusiness?.name || 'Vusani Business'}\nBilled To: ${inv.clientName}\nTotal Due: ${inv.currency} ${inv.totalAmount.toFixed(2)}\nDue Date: ${inv.dueDate}\nStatus: ${inv.status.toUpperCase()}`
                    );
                    return (
                      <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-[17px] leading-[22px]" style={{ color: c.text }}>
                            {inv.invoiceNumber} · {inv.clientName}
                          </p>
                          <p className="text-[14px]" style={{ color: c.grey }}>
                            Due {inv.dueDate} · {inv.status.toUpperCase()}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="font-mono-num font-semibold text-[16px]" style={{ color: c.text }}>
                            {inv.currency} {inv.totalAmount.toFixed(2)}
                          </span>
                          <a
                            href={`https://wa.me/?text=${waShareMsg}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[15px] font-semibold"
                            style={{ color: c.primary }}
                          >
                            <MessageCircle className="w-4 h-4" />
                            WhatsApp
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              exportInvoicePDF({
                                ...inv,
                                businessName: `${activeBusiness?.name || 'Vusani Business'} · ZIMRA Ready`,
                              })
                            }
                            className="inline-flex items-center gap-1 text-[15px] font-semibold cursor-pointer"
                            style={{ color: c.primary }}
                          >
                            <Download className="w-4 h-4" />
                            PDF
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'calculator' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-3">
            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Price Calculator (USD &amp; ZiG)
            </p>
            <div className="space-y-3">
              {[
                { label: 'Stock cost ($)', key: 'itemCost', step: '0.01' },
                { label: 'Transport ($)', key: 'transportCost', step: '0.01' },
                { label: 'Payment fee (%)', key: 'ecoCashFeePct', step: '0.1' },
                { label: 'Target profit ($)', key: 'desiredProfit', step: '0.01' },
                { label: 'ZiG per $1 rate', key: 'zigRate', step: '0.1' },
              ].map((field) => (
                <div key={field.key} className="space-y-1">
                  <label className="block text-[12px] font-medium" style={{ color: c.grey }}>{field.label}</label>
                  <input
                    type="number"
                    step={field.step}
                    value={(calcForm as any)[field.key]}
                    onChange={(e) => setCalcForm({ ...calcForm, [field.key]: e.target.value })}
                    className="w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3.5 text-[16px] font-mono-num outline-none border-0"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 flex flex-col justify-between gap-6 px-1">
            <div className="space-y-4">
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                  Recommended Price
                </p>
                <p className="text-[34px] leading-[40px] font-bold tracking-[-0.03em] font-mono-num mt-0.5" style={{ color: c.text }}>
                  ${recommendedUsd.toFixed(2)} USD
                </p>
                <p className="font-mono-num text-[17px]" style={{ color: c.grey }}>
                  ZiG {recommendedZig.toFixed(2)}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-3">
                <div>
                  <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>Cost + Transport</p>
                  <p className="font-mono-num text-[20px] font-semibold" style={{ color: c.text }}>${(costVal + transportVal).toFixed(2)}</p>
                </div>
                <div>
                  <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>Fee Buffer</p>
                  <p className="font-mono-num text-[20px] font-semibold" style={{ color: c.text }}>${ecoCashFeeUsd.toFixed(2)}</p>
                </div>
                <div>
                  <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>Net Profit</p>
                  <p className="font-mono-num text-[20px] font-semibold" style={{ color: c.primary }}>+${profitVal.toFixed(2)}</p>
                </div>
                <div>
                  <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>Markup</p>
                  <p className="font-mono-num text-[20px] font-semibold" style={{ color: c.text }}>
                    {costVal + transportVal > 0 ? Math.round((profitVal / (costVal + transportVal)) * 100) : 0}%
                  </p>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setTxForm((prev) => ({
                  ...prev,
                  type: 'sale',
                  amount: recommendedUsd.toFixed(2),
                  currency: 'USD',
                  description: `Unit sale (${recommendedZig.toFixed(0)} ZiG equiv)`,
                }));
                setSubTab('ledger');
                notify('Selling price added to the sale form.', 'info');
              }}
              className="w-full h-[48px] rounded-[12px] text-[16px] font-semibold cursor-pointer"
              style={{ backgroundColor: c.primary, color: c.onPrimary }}
            >
              Use Price in Sale Form
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
