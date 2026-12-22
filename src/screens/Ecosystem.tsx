import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calculator,
  CheckCircle2,
  Compass,
  MessageCircle,
  PiggyBank,
  ShieldCheck,
  Sparkles,
  Tag,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import {
  addEmergencyDeposit,
  contributeToMukando,
  createMukandoGroup,
  getEmergencyFund,
  getMukandoGroups,
  MUKANDO_SAFETY_FEE_RATE,
  ZIM_MENTORS,
  ZIM_PRICE_BENCHMARKS,
} from '../lib/ecosystem.ts';
import { APP_CONFIG } from '../lib/config.ts';
import { openWhatsApp } from '../lib/whatsapp.ts';
import {
  Card,
  EmptyState,
  GhostButton,
  Input,
  PrimaryButton,
  ScreenHeader,
  Select,
  ToolChipItem,
  ToolChips,
  ToolPanel,
} from '../components/DesignSystem.tsx';

type EcoTab = 'mukando' | 'emergency' | 'prices' | 'loan' | 'mentors';

const ECO_CHIPS: Array<ToolChipItem<EcoTab>> = [
  { id: 'mukando', label: 'Mukando', icon: Users },
  { id: 'emergency', label: 'Emergency Fund', icon: PiggyBank },
  { id: 'prices', label: 'Price Checker', icon: Tag },
  { id: 'loan', label: 'Loan Helper', icon: Calculator },
  { id: 'mentors', label: 'Mentor Match', icon: Compass },
];

export const EcosystemScreen: React.FC = () => {
  const { profile, notify } = useAuth();
  const { theme: c, isDark } = useTheme();
  const navigate = useNavigate();
  const [tab, setTab] = useState<EcoTab>('mukando');

  // Mukando state
  const [groups, setGroups] = useState(() => getMukandoGroups());
  const [mukName, setMukName] = useState('');
  const [mukMembers, setMukMembers] = useState('You, Rudo, Tariro, Chipo, Tapiwa');
  const [mukAmt, setMukAmt] = useState('20');
  const [mukCycle, setMukCycle] = useState<'weekly' | 'monthly'>('weekly');

  // Emergency fund state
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

  const handleCreateMukando = (e: React.FormEvent) => {
    e.preventDefault();
    const next = createMukandoGroup({
      name: mukName || 'Hustlers Mukando',
      membersCsv: mukMembers,
      contributionUsd: Number(mukAmt),
      cycle: mukCycle,
    });
    setGroups(next);
    setMukName('');
    notify('Mukando created. Pool funds are tracked inside your ledger until payout day.', 'success');
  };

  const handleContribute = (groupId: string) => {
    const res = contributeToMukando(groupId, 'You', 'ecocash');
    setGroups(res.groups);
    if (res.autoPaidOut) {
      notify(
        `Pool full. Payout of $${res.autoPaidOut.netUsd.toFixed(2)} queued for ${res.autoPaidOut.recipient} (0.02% fee: $${res.autoPaidOut.feeUsd.toFixed(2)}).`,
        'success'
      );
    } else {
      notify('Your contribution has been recorded for this round.', 'success');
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

  const subtleBorder = isDark ? c.line : '#E8EDE9';
  const emergencyPct = Math.min(100, (fund.savedUsd / Math.max(1, fund.goalUsd)) * 100);

  return (
    <div className="space-y-4">
      <ScreenHeader
        title="Mukando & Money"
        subtitle="Group savings, safety vault, prices, loan checks, and mentors"
        subdivision="pay"
        action={
          <GhostButton compact onClick={() => navigate('/studios')}>
            <Sparkles className="w-4 h-4" />
            <span className="hidden sm:inline">Studios</span>
          </GhostButton>
        }
      />

      <ToolChips items={ECO_CHIPS} value={tab} onChange={setTab} ariaLabel="Mukando and money tools" />

      {/* 1. MUKANDO */}
      {tab === 'mukando' && (
        <ToolPanel panelKey="mukando" className="grid lg:grid-cols-12 gap-3">
          <Card className="lg:col-span-5 h-fit">
            <form onSubmit={handleCreateMukando} className="space-y-3">
              <h2 className="text-[16px] font-semibold flex items-center gap-2" style={{ color: c.text }}>
                <Users className="w-4 h-4 shrink-0" style={{ color: c.primary }} />
                Start a Mukando Group
              </h2>
              <p className="text-[12px] leading-relaxed" style={{ color: c.grey }}>
                Track rounds and payout order clearly. 0.02% Vusani fee ($100 pool = $0.02 fee, $99.98 net payout).
              </p>
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Group name
                </label>
                <Input
                  required
                  value={mukName}
                  onChange={(e) => setMukName(e.target.value)}
                  placeholder="e.g. Warren Park Poultry Mukando"
                />
              </div>
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Members in payout order (comma separated)
                </label>
                <Input value={mukMembers} onChange={(e) => setMukMembers(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                    Contribution ($)
                  </label>
                  <Input
                    type="number"
                    min={5}
                    value={mukAmt}
                    onChange={(e) => setMukAmt(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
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
              <PrimaryButton type="submit" fullWidth>
                Create Mukando Group
              </PrimaryButton>
            </form>
          </Card>

          <div className="lg:col-span-7 space-y-3">
            {groups.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No Mukando groups yet"
                description="Create your first group on the left to start tracking rounds and payout order."
              />
            ) : (
              groups.map((g) => {
                const nextRecipient = g.members[g.payoutIndex % g.members.length];
                const fullPool = g.contributionUsd * g.members.length;
                const feePreview = Math.max(0.01, fullPool * MUKANDO_SAFETY_FEE_RATE);
                const netPayout = fullPool - feePreview;
                const paidYou = g.paidThisRound.includes('You');

                return (
                  <Card key={g.id} className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <span
                          className="inline-flex items-center gap-1 text-[12px] font-medium"
                          style={{ color: c.primary }}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Round {g.currentRound} · {g.cycle === 'weekly' ? 'Weekly' : 'Monthly'}
                        </span>
                        <h3 className="text-[16px] font-semibold mt-0.5" style={{ color: c.text }}>
                          {g.name}
                        </h3>
                      </div>
                      <div className="text-right">
                        <p className="text-[12px]" style={{ color: c.grey }}>
                          Pool balance
                        </p>
                        <p className="font-mono-num text-[20px] font-bold" style={{ color: c.primary }}>
                          ${g.poolHeldUsd.toFixed(2)} / ${fullPool.toFixed(2)}
                        </p>
                      </div>
                    </div>

                    <div
                      className="p-3 rounded-[14px] text-[13px] space-y-1 border"
                      style={{ borderColor: subtleBorder }}
                    >
                      <p style={{ color: c.text }}>
                        Next payout: <strong>{nextRecipient}</strong> gets{' '}
                        <strong>${netPayout.toFixed(2)}</strong> (0.02% fee: ${feePreview.toFixed(2)})
                      </p>
                      <p className="text-[12px]" style={{ color: c.grey }}>
                        Paid this {g.cycle === 'weekly' ? 'week' : 'month'}: {g.paidThisRound.length}/{g.members.length} (
                        {g.paidThisRound.join(', ') || 'None yet'})
                      </p>
                    </div>

                    <PrimaryButton
                      fullWidth
                      disabled={paidYou}
                      onClick={() => handleContribute(g.id)}
                    >
                      {paidYou ? 'Paid this round' : `Record $${g.contributionUsd} Contribution`}
                    </PrimaryButton>

                    {g.payoutHistory.length > 0 && (
                      <div
                        className="pt-3 border-t text-[12px] space-y-1"
                        style={{ borderColor: subtleBorder, color: c.grey }}
                      >
                        <p className="font-semibold" style={{ color: c.text }}>
                          Completed payouts
                        </p>
                        {g.payoutHistory.slice(0, 3).map((ph, idx) => (
                          <p key={idx}>
                            Round {ph.round}: ${ph.netUsd.toFixed(2)} to {ph.recipient} (Fee ${ph.feeUsd.toFixed(2)})
                          </p>
                        ))}
                      </div>
                    )}
                  </Card>
                );
              })
            )}
          </div>
        </ToolPanel>
      )}

      {/* 2. EMERGENCY FUND */}
      {tab === 'emergency' && (
        <ToolPanel panelKey="emergency">
          <Card className="max-w-2xl space-y-4">
            <div className="space-y-1">
              <h2 className="text-[16px] font-semibold flex items-center gap-2" style={{ color: c.text }}>
                <PiggyBank className="w-4 h-4" style={{ color: c.primary }} />
                Business Emergency Fund
              </h2>
              <p className="text-[14px]" style={{ color: c.grey }}>
                Set aside small weekly deposits for power outages, repairs, or urgent restocking.
              </p>
            </div>

            <div
              className="p-4 rounded-[16px] border space-y-2.5"
              style={{ borderColor: subtleBorder, backgroundColor: `${c.primary}0D` }}
            >
              <p className="text-[12px] font-medium" style={{ color: c.primary }}>
                Saved balance
              </p>
              <p className="font-mono-num text-[24px] font-bold" style={{ color: c.text }}>
                ${fund.savedUsd.toFixed(2)}{' '}
                <span className="text-[14px] font-normal" style={{ color: c.grey }}>
                  / ${fund.goalUsd} goal
                </span>
              </p>
              <div
                className="h-2.5 rounded-full overflow-hidden"
                style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : '#E8EDE9' }}
              >
                <div
                  style={{ width: `${emergencyPct}%`, backgroundColor: c.primary }}
                  className="h-full rounded-full transition-all duration-200 ease-out"
                />
              </div>
            </div>

            <form onSubmit={handleDepositEmergency} className="grid sm:grid-cols-3 gap-3">
              <Input
                type="number"
                min={1}
                value={depAmt}
                onChange={(e) => setDepAmt(e.target.value)}
                placeholder="Amount ($)"
              />
              <Input
                value={depNote}
                onChange={(e) => setDepNote(e.target.value)}
                placeholder="Note"
              />
              <PrimaryButton type="submit" fullWidth>
                Save Deposit
              </PrimaryButton>
            </form>
          </Card>
        </ToolPanel>
      )}

      {/* 3. ZIM PRICE CHECKER */}
      {tab === 'prices' && (
        <ToolPanel panelKey="prices">
          <Card className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-semibold flex items-center gap-2" style={{ color: c.text }}>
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
              <div className="grid md:grid-cols-2 gap-3">
                {filteredPrices.map((row) => (
                  <div
                    key={row.item}
                    className="p-4 rounded-[16px] border space-y-1"
                    style={{ borderColor: subtleBorder }}
                  >
                    <p className="text-[14px] font-semibold" style={{ color: c.text }}>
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
          </Card>
        </ToolPanel>
      )}

      {/* 4. LOAN HELPER */}
      {tab === 'loan' && (
        <ToolPanel panelKey="loan">
          <Card className="max-w-2xl space-y-4">
            <h2 className="text-[16px] font-semibold flex items-center gap-2" style={{ color: c.text }}>
              <Calculator className="w-4 h-4" style={{ color: c.primary }} />
              Loan Affordability Checker
            </h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Loan amount ($ USD)
                </label>
                <Input
                  type="number"
                  value={loanPrincipal}
                  onChange={(e) => setLoanPrincipal(e.target.value)}
                />
              </div>
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Interest % per month
                </label>
                <Input
                  type="number"
                  value={loanRatePct}
                  onChange={(e) => setLoanRatePct(e.target.value)}
                />
              </div>
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Months to repay
                </label>
                <Input
                  type="number"
                  value={loanMonths}
                  onChange={(e) => setLoanMonths(e.target.value)}
                />
              </div>
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Monthly business profit ($)
                </label>
                <Input
                  type="number"
                  value={monthlyProfitEst}
                  onChange={(e) => setMonthlyProfitEst(e.target.value)}
                />
              </div>
            </div>

            <div
              className="p-4 rounded-[16px] border space-y-1"
              style={{
                borderColor: loanHealthy ? `${c.primary}55` : loanBorderline ? '#D9770655' : '#DC262655',
                backgroundColor: loanHealthy
                  ? `${c.primary}12`
                  : loanBorderline
                    ? 'rgba(217,119,6,0.08)'
                    : 'rgba(220,38,38,0.08)',
              }}
            >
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
          </Card>
        </ToolPanel>
      )}

      {/* 5. MENTOR MATCH */}
      {tab === 'mentors' && (
        <ToolPanel panelKey="mentors" className="grid md:grid-cols-3 gap-3">
          {ZIM_MENTORS.map((m) => (
            <Card key={m.name} className="flex flex-col justify-between gap-4">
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
            </Card>
          ))}
        </ToolPanel>
      )}
    </div>
  );
};
