import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Calculator,
  CheckCircle2,
  Coins,
  Compass,
  LogOut,
  MessageCircle,
  PiggyBank,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Tag,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { getAiCreditsState } from '../lib/aiCredits.ts';
import { apiCall, apiFetch } from '../lib/api.ts';
import { type RoomId, useRoleRooms } from '../lib/rooms.ts';
import { isRemoved } from '../lib/v01-scope.ts';
import { RoomGate } from '../components/RoomGate.tsx';
import { Withdraw } from '../components/Withdraw.tsx';
import { HoldToConfirmButton } from '../components/HoldToConfirmButton.tsx';
import {
  addEmergencyDeposit,
  getEmergencyFund,
  MUKANDO_SAFETY_FEE_RATE,
  ZIM_MENTORS,
  ZIM_PRICE_BENCHMARKS,
} from '../lib/ecosystem.ts';
import { APP_CONFIG } from '../lib/config.ts';
import { openWhatsApp } from '../lib/whatsapp.ts';
import {
  EmptyState,
  GhostButton,
  Input,
  PrimaryButton,
  Select,
  ToolPanel,
} from '../components/DesignSystem.tsx';
import {
  CategoryHeader,
  CategoryList,
  CategorySheet,
  type CategoryNavItem,
} from '../components/CategoryNav.tsx';
import { NumberCountUp, ScrollReveal } from '../components/MotionPrimitives.tsx';

type EcoTab = 'mukando' | 'wallet' | 'credits' | 'emergency' | 'prices' | 'loan' | 'mentors';

const ECO_CHIPS: Array<CategoryNavItem<EcoTab>> = [
  { id: 'mukando', label: 'Mukando Group', subtitle: 'Group savings & payout rounds', icon: Users, primary: true },
  { id: 'wallet', label: 'Wallet', subtitle: 'Balance, withdrawals & ledger', icon: Wallet, primary: true },
  { id: 'credits', label: 'Credits', subtitle: 'Business AI credits', icon: Coins, primary: true },
  { id: 'emergency', label: 'Savings', subtitle: 'Emergency fund tracker', icon: PiggyBank },
  { id: 'prices', label: 'Price Checker', subtitle: 'Local benchmark prices', icon: Tag },
  { id: 'loan', label: 'Loan Helper', subtitle: 'Check repayments & affordability', icon: Calculator },
  { id: 'mentors', label: 'Mentors', subtitle: 'Connect with local guides', icon: Compass },
];

const ECO_TAB_ROOM: Partial<Record<EcoTab, RoomId>> = {
  credits: 'credits',
  emergency: 'emergency_fund',
  prices: 'price_checker',
  loan: 'loan_helper',
  mentors: 'mentors',
};

const ECO_TAB_REMOVED_FLAG: Partial<Record<EcoTab, string>> = {
  credits: 'creditsRoom',
  emergency: 'emergencyFund',
  prices: 'priceChecker',
  loan: 'loanHelper',
  mentors: 'mentors',
};

const isEcoTabEnabled = (tabId: EcoTab): boolean => {
  const flag = ECO_TAB_REMOVED_FLAG[tabId];
  return !flag || !isRemoved(flag);
};

export const EcosystemScreen: React.FC = () => {
  const { profile, notify } = useAuth();
  const { theme: c, isDark } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const { isActive: isRoomActive } = useRoleRooms();
  const resolveEcoTabFromUrl = (): EcoTab | null => {
    const search = location.search || (typeof window !== 'undefined' ? window.location.search : '');
    const t = new URLSearchParams(search).get('tab');
    const valid: EcoTab[] = ['mukando', 'wallet', 'credits', 'emergency', 'prices', 'loan', 'mentors'];
    if (!t) return null;
    if (valid.includes(t as EcoTab) && isEcoTabEnabled(t as EcoTab)) return t as EcoTab;
    return null;
  };
  const [tab, setTab] = useState<EcoTab | null>(() => resolveEcoTabFromUrl());
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    setTab(resolveEcoTabFromUrl());
  }, [location.search]);

  const visibleChips = ECO_CHIPS.filter((chip) => {
    if (!isEcoTabEnabled(chip.id)) return false;
    const room = ECO_TAB_ROOM[chip.id];
    return !room || isRoomActive(room);
  });
  const landingChips = visibleChips.filter((chip) => chip.primary).slice(0, 3);
  const fallbackLandingChips = landingChips.length > 0 ? landingChips : visibleChips.slice(0, 3);
  const activeTabRoom = tab ? ECO_TAB_ROOM[tab] : undefined;
  const activeEcoItem = tab ? visibleChips.find((chip) => chip.id === tab) : undefined;
  const handleSelectEcoTab = (id: EcoTab) => {
    setTab(id);
    navigate(`/mukando?tab=${id}`, { replace: true });
  };
  const creditsState = getAiCreditsState();

  interface ApiMukandoGroup {
    id: number;
    name: string;
    contribution: number;
    cycle: 'weekly' | 'monthly';
    status: string;
    isOwner: boolean;
    currentRound: number;
    poolHeldUsd: number;
    paidCount: number;
    expectedMembers: number;
    myStatus: 'NONE' | 'PENDING' | 'PAID' | 'FAILED';
    myReference: string | null;
    nextRecipient: string;
    members: Array<{ ref: string; role: string; isCurrentUser: boolean }>;
    payouts: Array<{
      id: number;
      cycleNumber: number;
      grossAmountUsd: number;
      feeUsd: number;
      amountUsd: number;
      status: string;
      providerReference: string;
    }>;
  }

  // Real backend-synced Mukando state
  const [groups, setGroups] = useState<ApiMukandoGroup[]>([]);
  const [mukLoading, setMukLoading] = useState(true);
  const [mukError, setMukError] = useState<string | null>(null);
  const [mukAuthBlocked, setMukAuthBlocked] = useState<'signin' | 'verify' | null>(null);
  const [mukName, setMukName] = useState('');
  const [mukMembers, setMukMembers] = useState('Rudo, Tariro, Chipo, Tapiwa');
  const [mukAmt, setMukAmt] = useState('20');
  const [mukCycle, setMukCycle] = useState<'weekly' | 'monthly'>('weekly');
  const [creating, setCreating] = useState(false);

  // Payment prompt state (strictly PENDING until Paynow webhook/poll confirms)
  const [payGroupId, setPayGroupId] = useState<number | null>(null);
  const [payPhone, setPayPhone] = useState('');
  const [payMethod, setPayMethod] = useState<'ecocash' | 'onemoney' | 'innbucks' | 'paynow'>('ecocash');
  const [paying, setPaying] = useState(false);
  const [pollingRef, setPollingRef] = useState<string | null>(null);
  const [lastPayNote, setLastPayNote] = useState<Record<number, string>>({});

  const loadMukandoGroups = useCallback(async () => {
    setMukLoading(true);
    setMukError(null);
    setMukAuthBlocked(null);
    try {
      const res = await apiFetch<{ success: boolean; groups: ApiMukandoGroup[] }>('/api/mukando/groups');
      setGroups(Array.isArray(res?.groups) ? res.groups : []);
    } catch (err: any) {
      const status = err?.status || err?.statusCode;
      const code = String(err?.code || '');
      const msg = String(err?.message || '');
      if (status === 401 || code === 'MISSING_TOKEN' || code === 'INVALID_SESSION') {
        setMukAuthBlocked('signin');
      } else if (status === 403 && (code === 'ACCOUNT_NOT_VERIFIED' || /verify/i.test(msg))) {
        setMukAuthBlocked('verify');
      } else {
        setMukError(msg || 'Could not load Mukando groups right now.');
      }
      setGroups([]);
    } finally {
      setMukLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'mukando') {
      void loadMukandoGroups();
    }
  }, [tab, loadMukandoGroups]);

  // Emergency fund state (local planner only)
  const [fund, setFund] = useState(() => getEmergencyFund());
  const [depAmt, setDepAmt] = useState('10');
  const [depNote, setDepNote] = useState('Weekly profit shield');

  // Price checker search
  const [priceQuery, setPriceQuery] = useState('');

  // Loan helper state
  const [loanPrincipal, setLoanPrincipal] = useState('100');
  const [loanRatePct, setLoanRatePct] = useState('15');
  const [loanMonths, setLoanMonths] = useState('3');
  const [monthlyProfitEst, setMonthlyProfitEst] = useState('60');

  const handleCreateMukando = async (e: React.FormEvent) => {
    e.preventDefault();
    const membersList = mukMembers
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    const contribution = Number(mukAmt);

    if (!mukName.trim()) {
      notify('Please enter a group name.', 'error');
      return;
    }
    if (membersList.length < 2) {
      notify('Please add at least 2 members separated by commas.', 'error');
      return;
    }
    if (!Number.isFinite(contribution) || contribution <= 0) {
      notify('Contribution must be greater than $0.', 'error');
      return;
    }

    setCreating(true);
    try {
      await apiCall('/api/mukando/groups', {
        name: mukName.trim(),
        contribution,
        cycle: mukCycle,
        members: membersList,
      });
      setMukName('');
      notify('Mukando group created and saved to your account.', 'success');
      await loadMukandoGroups();
    } catch (err: any) {
      notify(err?.message || 'Could not create Mukando group.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handlePayContribution = async (g: ApiMukandoGroup) => {
    if (payMethod !== 'paynow' && payPhone.replace(/[^\d+]/g, '').length < 9) {
      notify('Enter a valid Zimbabwe mobile number (e.g. 0771234567).', 'error');
      return;
    }
    setPaying(true);
    try {
      const res = await apiCall<{
        reference: string;
        status: 'PENDING';
        amount: number;
        gatewayConfigured: boolean;
        browserUrl: string | null;
        instructions: string;
      }>('/api/contributions/pay', {
        groupId: g.id,
        cycleNumber: g.currentRound,
        method: payMethod,
        phone: payPhone.trim(),
      });
      setLastPayNote((prev) => ({
        ...prev,
        [g.id]: `${res.reference} · PENDING — ${res.instructions}`,
      }));
      setPayGroupId(null);
      notify(
        res.gatewayConfigured
          ? `EcoCash prompt sent (${res.reference}). Status stays PENDING until Paynow confirms.`
          : `Saved as PENDING (${res.reference}). No money moved until Paynow keys are set on the server.`,
        'info'
      );
      await loadMukandoGroups();
    } catch (err: any) {
      notify(err?.message || 'Could not start contribution payment.', 'error');
    } finally {
      setPaying(false);
    }
  };

  const handleCheckPayment = async (g: ApiMukandoGroup) => {
    if (!g.myReference) return;
    setPollingRef(g.myReference);
    try {
      const res = await apiCall<{
        paid: boolean;
        status: string;
        message?: string;
        error?: string;
        payoutQueued?: boolean;
      }>('/api/contributions/poll', { reference: g.myReference });
      if (res.paid) {
        notify(
          res.payoutQueued
            ? 'Payment verified! All members paid — round payout is now queued.'
            : 'Payment verified and recorded in your immutable ledger.',
          'success'
        );
      } else {
        notify(res.error || res.message || `Status is still ${res.status}.`, 'info');
      }
      await loadMukandoGroups();
    } catch (err: any) {
      notify(err?.message || 'Could not check payment status.', 'error');
    } finally {
      setPollingRef(null);
    }
  };

  const [leavingGroupId, setLeavingGroupId] = useState<number | null>(null);
  const handleLeaveGroup = async (g: ApiMukandoGroup) => {
    setLeavingGroupId(g.id);
    try {
      await apiFetch(`/api/mukando/groups/${g.id}/leave`, { method: 'POST' });
      notify(`Left ${g.name}.`, 'info');
      await loadMukandoGroups();
    } catch (err: any) {
      notify(err?.message || 'Could not leave this group right now.', 'error');
    } finally {
      setLeavingGroupId(null);
    }
  };

  const handleDepositEmergency = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(depAmt);
    if (amt <= 0) return;
    setFund(addEmergencyDeposit(amt, depNote));
    notify(`Saved $${amt.toFixed(2)} into your Emergency Fund.`, 'success');
  };

  // Loan calculations
  const p = Math.max(1, Number(loanPrincipal || 0));
  const r = Math.max(0, Number(loanRatePct || 0)) / 100;
  const months = Math.max(1, Number(loanMonths || 1));
  const totalRepay = p + p * r * months;
  const monthlyPayment = totalRepay / months;
  const expectedProfit = Math.max(1, Number(monthlyProfitEst || 1));
  const loanHealthy = monthlyPayment <= expectedProfit * 0.5;
  const loanBorderline = !loanHealthy && monthlyPayment <= expectedProfit * 0.85;

  const filteredPrices = ZIM_PRICE_BENCHMARKS.filter(
    (b) => !priceQuery.trim() || b.item.toLowerCase().includes(priceQuery.toLowerCase())
  );

  const subtleBorder = 'var(--border)';
  const emergencyPct = Math.min(100, (fund.savedUsd / Math.max(1, fund.goalUsd)) * 100);

  return (
    <div className="space-y-4">
      <CategoryHeader
        subdivision="pay"
        title={activeEcoItem ? activeEcoItem.label : 'Mukando & Money'}
        onOpenSwitcher={() => setSheetOpen(true)}
        switcherAriaLabel="Switch money feature"
        action={
          isRoomActive('business_studios') ? (
            <GhostButton compact onClick={() => navigate('/studios')}>
              <Sparkles className="w-4 h-4" />
              <span className="hidden sm:inline">Studios</span>
            </GhostButton>
          ) : undefined
        }
      />

      {!tab && <CategoryList items={fallbackLandingChips} onSelect={handleSelectEcoTab} />}

      {activeTabRoom && !isRoomActive(activeTabRoom) && (
        <RoomGate room={activeTabRoom}>
          <div />
        </RoomGate>
      )}

      <CategorySheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Mukando & Money"
        items={visibleChips}
        activeId={tab}
        onSelect={handleSelectEcoTab}
      />

      {/* 1. MUKANDO */}
      {tab === 'mukando' && (
        <ToolPanel panelKey="mukando" className="space-y-8">
          {mukAuthBlocked === 'signin' ? (
            <div className="space-y-3 py-2 max-w-md">
              <p className="text-[15px]" style={{ color: c.grey }}>
                Sign in to view your Mukando groups and verified contributions.
              </p>
              <PrimaryButton onClick={() => navigate('/me')}>Sign in</PrimaryButton>
            </div>
          ) : (
            <div className="grid lg:grid-cols-12 gap-8">
              <div className="lg:col-span-5 h-fit">
                <form onSubmit={handleCreateMukando} className="space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em] flex items-center gap-2" style={{ color: c.grey }}>
                      <Users className="w-4 h-4 shrink-0" style={{ color: c.primary }} />
                      Start a Mukando Group
                    </h2>
                    <p className="text-[13px] leading-relaxed" style={{ color: c.grey }}>
                      Track rounds and payout order clearly. 0.02% Vusani fee ($100 pool = $0.02 fee, $99.98 net payout).
                    </p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[12px] font-medium block" style={{ color: c.grey }}>
                      Group name
                    </label>
                    <Input
                      required
                      value={mukName}
                      onChange={(e) => setMukName(e.target.value)}
                      placeholder="e.g. Warren Park Poultry Mukando"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[12px] font-medium block" style={{ color: c.grey }}>
                      Members in payout order (comma separated)
                    </label>
                    <Input value={mukMembers} onChange={(e) => setMukMembers(e.target.value)} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[12px] font-medium block" style={{ color: c.grey }}>
                        Contribution ($)
                      </label>
                      <Input
                        type="number"
                        min={5}
                        value={mukAmt}
                        onChange={(e) => setMukAmt(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[12px] font-medium block" style={{ color: c.grey }}>
                        Cycle
                      </label>
                      <Select
                        value={mukCycle}
                        onChange={(e) => setMukCycle(e.target.value as 'weekly' | 'monthly')}
                      >
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                      </Select>
                    </div>
                  </div>
                  <PrimaryButton type="submit" fullWidth disabled={creating || Boolean(mukAuthBlocked)}>
                    {creating ? 'Creating...' : 'Create Mukando Group'}
                  </PrimaryButton>
                </form>
              </div>

              <div className="lg:col-span-7 space-y-8">
                {mukLoading ? (
                  <div className="space-y-3 py-2">
                    <div className="h-5 w-40 rounded animate-pulse" style={{ backgroundColor: subtleBorder }} />
                    <div className="h-14 rounded-xl animate-pulse" style={{ backgroundColor: subtleBorder }} />
                  </div>
                ) : mukAuthBlocked === 'verify' ? (
                  <div className="space-y-3 py-2">
                    <p className="text-[15px]" style={{ color: c.grey }}>
                      Verify your email or phone account before creating groups or paying contributions.
                    </p>
                    <GhostButton onClick={() => void loadMukandoGroups()}>Check again</GhostButton>
                  </div>
                ) : mukError ? (
                  <div className="space-y-3 py-2">
                    <p className="text-[15px]" style={{ color: c.grey }}>
                      {mukError}
                    </p>
                    <PrimaryButton onClick={() => void loadMukandoGroups()}>
                      <RefreshCw className="w-4 h-4" /> Retry
                    </PrimaryButton>
                  </div>
                ) : groups.length === 0 ? (
                  <p className="text-[15px] py-2" style={{ color: c.grey }}>
                    No Mukando groups yet. Create one to start tracking rounds.
                  </p>
                ) : (
                  groups.map((g) => {
                    const fullPool = g.contribution * Math.max(1, g.expectedMembers);
                    const feePreview = fullPool > 0.02 ? 0.02 : Number(Math.max(0.01, fullPool * MUKANDO_SAFETY_FEE_RATE).toFixed(2));
                    const netPayout = Math.max(0, fullPool - feePreview);
                    const paidYou = g.myStatus === 'PAID';
                    const pendingYou = g.myStatus === 'PENDING';
                    const showPayForm = payGroupId === g.id;

                    return (
                      <section key={g.id} className="space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                              Round {g.currentRound} · {g.cycle === 'weekly' ? 'Weekly' : 'Monthly'}
                            </p>
                            <h3 className="text-[17px] leading-[22px] font-semibold mt-0.5" style={{ color: c.text }}>
                              {g.name}
                            </h3>
                          </div>
                          <div className="text-left">
                            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                              Pool Ledger
                            </p>
                            <p className="font-mono-num text-[22px] font-bold tracking-[-0.02em]" style={{ color: c.text }}>
                              $<NumberCountUp value={g.poolHeldUsd} decimals={2} />
                              <span className="text-[15px] font-normal" style={{ color: c.grey }}> / ${fullPool.toFixed(2)}</span>
                            </p>
                          </div>
                        </div>

                        <div className="text-[15px] space-y-1">
                          <p style={{ color: c.text }}>
                            Next payout: <strong>{g.nextRecipient}</strong> gets{' '}
                            <strong>${netPayout.toFixed(2)}</strong> (fee ${feePreview.toFixed(2)})
                          </p>
                          <p className="text-[13px]" style={{ color: c.grey }}>
                            Paid this round: {g.paidCount}/{g.expectedMembers} members · Status: {g.myStatus}
                          </p>
                          {lastPayNote[g.id] && (
                            <p className="text-[13px] pt-0.5" style={{ color: c.primary }}>
                              {lastPayNote[g.id]}
                            </p>
                          )}
                        </div>

                        {paidYou ? (
                          <PrimaryButton fullWidth disabled>
                            Paid & Verified (Round {g.currentRound})
                          </PrimaryButton>
                        ) : pendingYou && g.myReference ? (
                          <div className="flex flex-wrap gap-2">
                            <PrimaryButton
                              fullWidth
                              disabled={pollingRef === g.myReference}
                              onClick={() => void handleCheckPayment(g)}
                            >
                              <RefreshCw className="w-4 h-4" />
                              {pollingRef === g.myReference
                                ? 'Checking Paynow...'
                                : `Check Payment Status (${g.myReference})`}
                            </PrimaryButton>
                            <GhostButton
                              compact
                              onClick={() => setPayGroupId(showPayForm ? null : g.id)}
                            >
                              Send new EcoCash prompt
                            </GhostButton>
                          </div>
                        ) : !showPayForm ? (
                          <PrimaryButton fullWidth onClick={() => setPayGroupId(g.id)}>
                            Pay ${g.contribution.toFixed(2)} via EcoCash / Paynow
                          </PrimaryButton>
                        ) : null}

                        {showPayForm && !paidYou && (
                          <div className="pt-2 space-y-3">
                            <div className="grid sm:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label className="text-[12px] font-medium block" style={{ color: c.grey }}>
                                  Payment method
                                </label>
                                <Select
                                  value={payMethod}
                                  onChange={(e) =>
                                    setPayMethod(
                                      e.target.value as 'ecocash' | 'onemoney' | 'innbucks' | 'paynow'
                                    )
                                  }
                                >
                                  <option value="ecocash">EcoCash prompt</option>
                                  <option value="onemoney">OneMoney prompt</option>
                                  <option value="innbucks">InnBucks prompt</option>
                                  <option value="paynow">Card / Paynow Web</option>
                                </Select>
                              </div>
                              {payMethod !== 'paynow' && (
                                <div className="space-y-1">
                                  <label className="text-[12px] font-medium block" style={{ color: c.grey }}>
                                    Phone number
                                  </label>
                                  <Input
                                    type="tel"
                                    value={payPhone}
                                    onChange={(e) => setPayPhone(e.target.value)}
                                    placeholder="0771234567"
                                  />
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-3">
                              <PrimaryButton
                                disabled={paying}
                                onClick={() => void handlePayContribution(g)}
                              >
                                {paying ? 'Sending prompt...' : `Confirm Pay $${g.contribution.toFixed(2)}`}
                              </PrimaryButton>
                              <GhostButton onClick={() => setPayGroupId(null)}>Cancel</GhostButton>
                            </div>
                          </div>
                        )}

                        {g.payouts.length > 0 && (
                          <div className="space-y-2 pt-2">
                            <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                              Payout receipts
                            </p>
                            <div className="space-y-3">
                              {g.payouts.slice(0, 3).map((ph) => (
                                <div key={ph.id} className="space-y-1 text-[15px]">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium" style={{ color: c.text }}>
                                      Round {ph.cycleNumber} Payout
                                    </span>
                                    <span className="font-mono-num font-semibold" style={{ color: c.primary }}>
                                      ${Number(ph.amountUsd).toFixed(2)}
                                    </span>
                                  </div>
                                  <p className="text-[13px] font-mono-num" style={{ color: c.grey }}>
                                    Gross ${Number(ph.grossAmountUsd).toFixed(2)} · Fee ${Number(ph.feeUsd).toFixed(2)} · {ph.status}
                                    {ph.providerReference ? ` · ${ph.providerReference}` : ''}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Hold-to-confirm leave group */}
                        <div className="pt-2">
                          <HoldToConfirmButton
                            fullWidth
                            disabled={leavingGroupId === g.id}
                            label={leavingGroupId === g.id ? 'Leaving...' : 'Hold to Leave Group'}
                            holdingLabel="Keep holding to leave..."
                            hintLabel="Hold down to leave group"
                            icon={<LogOut className="w-4 h-4" />}
                            onConfirm={() => handleLeaveGroup(g)}
                          />
                        </div>
                      </section>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </ToolPanel>
      )}

      {/* 1B. WALLET (Sales money, Withdraw EcoCash) */}
      {tab === 'wallet' && (
        <ToolPanel panelKey="wallet">
          <Withdraw />
        </ToolPanel>
      )}

      {/* 1C. CREDITS */}
      {tab === 'credits' && isRoomActive('credits') && (
        <ToolPanel panelKey="credits">
          <div className="max-w-2xl space-y-4">
            <div className="space-y-1">
              <p className="text-[12px] font-medium" style={{ color: c.primary }}>
                Vusani Credits
              </p>
              <p className="text-[34px] font-semibold font-mono-num tracking-[-0.03em] leading-none" style={{ color: c.text }}>
                <NumberCountUp value={creditsState.balance} />{' '}
                <span className="text-[15px] font-normal" style={{ color: c.grey }}>
                  credits
                </span>
              </p>
              <p className="text-[13px]" style={{ color: c.grey }}>
                Earn daily credits by checking in, completing tutorials, or posting helpful reels.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <PrimaryButton onClick={() => navigate('/studios?tool=academy')}>
                Open Academy
              </PrimaryButton>
              <GhostButton onClick={() => navigate('/ai')}>
                Use in AI Partner
              </GhostButton>
            </div>
          </div>
        </ToolPanel>
      )}

      {/* 2. EMERGENCY FUND */}
      {tab === 'emergency' && isRoomActive('emergency_fund') && (
        <ToolPanel panelKey="emergency">
          <ScrollReveal>
          <div className="max-w-2xl space-y-5">
            <div className="space-y-1">
              <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em] flex items-center gap-2" style={{ color: c.grey }}>
                <PiggyBank className="w-4 h-4" style={{ color: c.primary }} />
                Business Emergency Fund
              </h2>
              <p className="text-[14px]" style={{ color: c.grey }}>
                Set aside small weekly deposits for power outages, repairs, or urgent restocking.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-[12px] font-medium" style={{ color: c.grey }}>
                Saved balance
              </p>
              <p className="font-mono-num text-[28px] font-semibold tracking-[-0.02em]" style={{ color: c.text }}>
                $<NumberCountUp value={fund.savedUsd} decimals={2} />{' '}
                <span className="text-[14px] font-normal" style={{ color: c.grey }}>
                  / ${fund.goalUsd} goal
                </span>
              </p>
              <div
                className="h-2.5 rounded-full overflow-hidden"
                style={{ backgroundColor: 'var(--border)' }}
              >
                <div
                  style={{ width: `${emergencyPct}%`, backgroundColor: c.primary }}
                  className="h-full rounded-full transition-all duration-200 ease-out"
                />
              </div>
            </div>

            <form onSubmit={handleDepositEmergency} className="grid sm:grid-cols-3 gap-3 items-end">
              <div className="space-y-1">
                <label className="text-[12px] font-medium block" style={{ color: c.grey }}>
                  Amount ($)
                </label>
                <Input
                  type="number"
                  min={1}
                  value={depAmt}
                  onChange={(e) => setDepAmt(e.target.value)}
                  placeholder="Amount ($)"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-medium block" style={{ color: c.grey }}>
                  Note
                </label>
                <Input
                  value={depNote}
                  onChange={(e) => setDepNote(e.target.value)}
                  placeholder="Note"
                />
              </div>
              <PrimaryButton type="submit" fullWidth>
                Save Deposit
              </PrimaryButton>
            </form>
          </div>
          </ScrollReveal>
        </ToolPanel>
      )}

      {/* 3. ZIM PRICE CHECKER */}
      {tab === 'prices' && isRoomActive('price_checker') && (
        <ToolPanel panelKey="prices">
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em] flex items-center gap-2" style={{ color: c.grey }}>
                  <Tag className="w-4 h-4" style={{ color: c.primary }} />
                  Zimbabwe Price Checker
                </h2>
                <p className="text-[12px] mt-0.5" style={{ color: c.grey }}>
                  Reference rate: 1 USD ≈ {APP_CONFIG.defaultZigRate} ZiG
                </p>
              </div>
              <div className="sm:w-64">
                <Input
                  value={priceQuery}
                  onChange={(e) => setPriceQuery(e.target.value)}
                  placeholder="Filter tomato, chicken, eggs..."
                />
              </div>
            </div>

            {filteredPrices.length === 0 ? (
              <EmptyState
                icon={Tag}
                title="No matching items"
                description="Try searching for another product name."
                action={<GhostButton compact onClick={() => setPriceQuery('')}>Clear filter</GhostButton>}
              />
            ) : (
              <div className="grid md:grid-cols-2 gap-6">
                {filteredPrices.map((row) => (
                  <div key={row.item} className="space-y-1">
                    <p className="text-[15px] font-semibold" style={{ color: c.text }}>
                      {row.item}
                    </p>
                    <p className="text-[13px] font-mono-num" style={{ color: c.text }}>
                      Wholesale: <strong>${row.harareMbareUsd}</strong> ({row.harareZig} ZiG) · Retail:{' '}
                      <strong style={{ color: c.primary }}>${row.retailUsd}</strong> ({row.retailZig} ZiG)
                    </p>
                    <p className="text-[12px]" style={{ color: c.grey }}>
                      {row.unitTip}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </ToolPanel>
      )}

      {/* 4. LOAN HELPER */}
      {tab === 'loan' && isRoomActive('loan_helper') && (
        <ToolPanel panelKey="loan">
          <div className="max-w-2xl space-y-5">
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em] flex items-center gap-2" style={{ color: c.grey }}>
              <Calculator className="w-4 h-4" style={{ color: c.primary }} />
              Loan Affordability Checker
            </h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[12px] font-medium block" style={{ color: c.grey }}>
                  Loan amount ($ USD)
                </label>
                <Input
                  type="number"
                  value={loanPrincipal}
                  onChange={(e) => setLoanPrincipal(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-medium block" style={{ color: c.grey }}>
                  Interest % per month
                </label>
                <Input
                  type="number"
                  value={loanRatePct}
                  onChange={(e) => setLoanRatePct(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-medium block" style={{ color: c.grey }}>
                  Months to repay
                </label>
                <Input
                  type="number"
                  value={loanMonths}
                  onChange={(e) => setLoanMonths(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-medium block" style={{ color: c.grey }}>
                  Monthly business profit ($)
                </label>
                <Input
                  type="number"
                  value={monthlyProfitEst}
                  onChange={(e) => setMonthlyProfitEst(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1 pt-1">
              <p
                className="text-[14px] font-semibold"
                style={{
                  color: loanHealthy ? c.primary : loanBorderline ? '#B45309' : '#B91C1C',
                }}
              >
                {loanHealthy
                  ? 'Manageable loan size — repayment stays under half your monthly profit.'
                  : loanBorderline
                    ? 'Tight repayment — leaves limited cash for supplies or emergencies.'
                    : 'High risk loan — monthly repayment exceeds 85% of your profit. Consider Mukando instead.'}
              </p>
              <p className="text-[13px] font-mono-num" style={{ color: c.text }}>
                Total to repay: <strong>${totalRepay.toFixed(2)}</strong> · Monthly payment:{' '}
                <strong>${monthlyPayment.toFixed(2)}/mo</strong>
              </p>
            </div>
          </div>
        </ToolPanel>
      )}

      {/* 5. MENTOR MATCH */}
      {tab === 'mentors' && isRoomActive('mentors') && (
        <ToolPanel panelKey="mentors" className="grid md:grid-cols-3 gap-6">
          {ZIM_MENTORS.map((m) => (
            <div key={m.name} className="flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <span
                  className="inline-flex items-center gap-1 text-[12px] font-medium"
                  style={{ color: c.primary }}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> {m.city}
                </span>
                <h3 className="text-[16px] font-semibold" style={{ color: c.text }}>
                  {m.name}
                </h3>
                <p className="text-[12px] font-medium" style={{ color: c.grey }}>
                  {m.specialty}
                </p>
                <p className="text-[14px] leading-relaxed" style={{ color: c.grey }}>
                  {m.tip}
                </p>
              </div>
              <PrimaryButton
                fullWidth
                onClick={() =>
                  openWhatsApp(
                    m.phone,
                    `Hello ${m.name}! My name is ${profile?.displayName || 'a founder'} from Vusani. I'd love 1 quick tip about ${m.specialty}.`
                  )
                }
              >
                <MessageCircle className="w-4 h-4" /> Chat on WhatsApp
              </PrimaryButton>
            </div>
          ))}
        </ToolPanel>
      )}
    </div>
  );
};
