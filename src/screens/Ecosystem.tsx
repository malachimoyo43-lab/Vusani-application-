import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calculator,
  CheckCircle2,
  MessageCircle,
  PiggyBank,
  ShieldCheck,
  Sparkles,
  Tag,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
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

export const EcosystemScreen: React.FC = () => {
  const { profile, notify } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'mukando' | 'emergency' | 'prices' | 'loan' | 'mentors'>('mukando');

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
    notify('🤝 Mukando created! Vusani holds all pool funds safely until payout day.', 'success');
  };

  const handleContribute = (groupId: string) => {
    const res = contributeToMukando(groupId, 'You', 'ecocash');
    setGroups(res.groups);
    if (res.autoPaidOut) {
      notify(
        `🎉 Pool Full! Vusani automatically paid $${res.autoPaidOut.netUsd.toFixed(2)} to ${res.autoPaidOut.recipient} (0.02% safety fee: $${res.autoPaidOut.feeUsd.toFixed(2)}).`,
        'success'
      );
    } else {
      notify(`✅ Your contribution is safely locked in Vusani Mukando!`, 'success');
    }
  };

  const handleDepositEmergency = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(depAmt);
    if (amt <= 0) return;
    setFund(addEmergencyDeposit(amt, depNote));
    notify(`Saved $${amt.toFixed(2)} into your Emergency Shield!`, 'success');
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

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[#092A1A] text-[#F7F7F0] p-6 border border-[#0F5F2F] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold text-[#B7F36B]">VUSANI ECOSYSTEM · TRUSTED MONEY &amp; MENTOR TOOLS</p>
          <h1 className="font-display text-2xl font-bold mt-1">Mukando, Safety Vault, Prices &amp; Mentors</h1>
          <p className="text-xs text-white/75 mt-1">
            Built so no one can run away with Mukando money and every dollar stays safe inside Vusani.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/studios')}
          className="px-4 py-2.5 rounded-2xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
        >
          <Sparkles className="w-4 h-4" />
          Open AI Photo &amp; Logo Studio
        </button>
      </div>

      {/* Sub Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'mukando', label: '🤝 Safe Mukando (0.02% Fee)' },
          { id: 'emergency', label: '🛡️ Emergency Fund' },
          { id: 'prices', label: '🏷️ Zim Price Checker' },
          { id: 'loan', label: '🧮 Loan Helper' },
          { id: 'mentors', label: '🧭 Mentor Match' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as any)}
            className={`px-4 py-2 rounded-2xl text-xs font-bold border ${
              tab === t.id
                ? 'bg-[#0F5F2F] text-white border-[#0F5F2F]'
                : 'bg-white dark:bg-[#171C19] border-black/10 dark:border-white/10'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. MUKANDO */}
      {tab === 'mukando' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateMukando}
            className="lg:col-span-5 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4 h-fit"
          >
            <h2 className="font-display text-lg font-bold flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
              Start a Vusani-Protected Mukando
            </h2>
            <p className="text-xs opacity-75">
              Vusani holds all cash safely and pays automatically on payout day. <strong>0.02% Vusani Safety Fee</strong> ($100 pool → $0.02 fee, $99.98 paid out).
            </p>
            <div>
              <label className="text-xs font-semibold opacity-75">Group Name</label>
              <input
                required
                value={mukName}
                onChange={(e) => setMukName(e.target.value)}
                placeholder="e.g. Warren Park Poultry Mukando"
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold opacity-75">Members in Payout Order (5–20 comma separated)</label>
              <input
                value={mukMembers}
                onChange={(e) => setMukMembers(e.target.value)}
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold opacity-75">Each Puts In ($)</label>
                <input
                  type="number"
                  min={5}
                  value={mukAmt}
                  onChange={(e) => setMukAmt(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold opacity-75">Cycle</label>
                <select
                  value={mukCycle}
                  onChange={(e) => setMukCycle(e.target.value as any)}
                  className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
                >
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>
            </div>
            <button type="submit" className="w-full py-3 rounded-2xl bg-[#0F5F2F] text-white text-sm font-bold">
              Create Safe Mukando Group
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            {groups.map((g) => {
              const nextRecipient = g.members[g.payoutIndex % g.members.length];
              const fullPool = g.contributionUsd * g.members.length;
              const feePreview = Math.max(0.01, fullPool * MUKANDO_SAFETY_FEE_RATE);
              const netPayout = fullPool - feePreview;
              const paidYou = g.paidThisRound.includes('You');

              return (
                <div
                  key={g.id}
                  className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F5F2F] dark:text-[#B7F36B]">
                        <ShieldCheck className="w-3.5 h-3.5" /> Held Safely by Vusani · Round #{g.currentRound}
                      </span>
                      <h3 className="font-display text-lg font-bold mt-0.5">{g.name}</h3>
                    </div>
                    <div className="text-right">
                      <p className="text-xs opacity-70">Pool Held Now</p>
                      <p className="font-mono-num text-xl font-bold text-[#0F5F2F] dark:text-[#B7F36B]">
                        ${g.poolHeldUsd.toFixed(2)} / ${fullPool.toFixed(2)}
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] text-xs space-y-1">
                    <p>
                      <strong>Next Auto-Payout Recipient:</strong> {nextRecipient} gets <strong>${netPayout.toFixed(2)}</strong> (0.02% safety fee: ${feePreview.toFixed(2)})
                    </p>
                    <p className="opacity-75">
                      Paid this {g.cycle === 'weekly' ? 'week' : 'month'}: {g.paidThisRound.length}/{g.members.length} ({g.paidThisRound.join(', ') || 'None yet'})
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={paidYou}
                    onClick={() => handleContribute(g.id)}
                    className="px-5 py-2.5 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold disabled:opacity-50"
                  >
                    {paidYou ? '✅ You Paid This Round (Waiting on Payout)' : `Pay $${g.contributionUsd} Into Vusani Vault`}
                  </button>

                  {g.payoutHistory.length > 0 && (
                    <div className="pt-2 border-t border-black/10 dark:border-white/10 text-xs space-y-1">
                      <p className="font-bold opacity-75">Completed Auto-Payouts:</p>
                      {g.payoutHistory.slice(0, 3).map((ph, idx) => (
                        <p key={idx} className="opacity-80">
                          • Round {ph.round}: Paid <strong>${ph.netUsd.toFixed(2)}</strong> to {ph.recipient} (Fee ${ph.feeUsd.toFixed(2)})
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. EMERGENCY FUND */}
      {tab === 'emergency' && (
        <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 max-w-2xl space-y-4">
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <PiggyBank className="w-5 h-5 text-[#0F5F2F] dark:text-[#B7F36B]" />
            Business Emergency Shield
          </h2>
          <p className="text-xs opacity-75">
            Even $5/week keeps you safe from ZESA surprises or broken equipment without borrowing from loan sharks.
          </p>
          <div className="p-4 rounded-2xl bg-[#092A1A] text-white">
            <p className="text-xs text-[#B7F36B]">Saved Balance</p>
            <p className="font-mono-num text-3xl font-bold mt-1">
              ${fund.savedUsd.toFixed(2)} <span className="text-sm font-normal opacity-75">/ ${fund.goalUsd} goal</span>
            </p>
            <div className="mt-3 h-2.5 rounded-full bg-white/15 overflow-hidden">
              <div
                style={{ width: `${Math.min(100, (fund.savedUsd / Math.max(1, fund.goalUsd)) * 100)}%` }}
                className="h-full bg-[#B7F36B] rounded-full"
              />
            </div>
          </div>

          <form onSubmit={handleDepositEmergency} className="grid sm:grid-cols-3 gap-3">
            <input
              type="number"
              min={1}
              value={depAmt}
              onChange={(e) => setDepAmt(e.target.value)}
              placeholder="Amount $"
              className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
            />
            <input
              value={depNote}
              onChange={(e) => setDepNote(e.target.value)}
              placeholder="Note"
              className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
            <button type="submit" className="py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold">
              Add to Emergency Fund
            </button>
          </form>
        </div>
      )}

      {/* 3. ZIM PRICE CHECKER */}
      {tab === 'prices' && (
        <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold flex items-center gap-2">
              <Tag className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
              Zimbabwe Market Price Checker (1 USD ≈ {APP_CONFIG.defaultZigRate} ZiG)
            </h2>
            <input
              value={priceQuery}
              onChange={(e) => setPriceQuery(e.target.value)}
              placeholder="Filter tomato, chicken, eggs..."
              className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            {filteredPrices.map((row) => (
              <div
                key={row.item}
                className="p-4 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] border border-black/10 dark:border-white/10"
              >
                <p className="text-sm font-bold">{row.item}</p>
                <p className="text-xs font-mono-num mt-1">
                  Wholesale: <strong>${row.harareMbareUsd}</strong> ({row.harareZig} ZiG) · Retail:{' '}
                  <strong className="text-[#0F5F2F] dark:text-[#B7F36B]">${row.retailUsd}</strong> ({row.retailZig} ZiG)
                </p>
                <p className="text-[11px] opacity-75 mt-1">💡 {row.unitTip}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. LOAN HELPER */}
      {tab === 'loan' && (
        <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 max-w-2xl space-y-4">
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
            Honest Loan Safety Checker
          </h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold opacity-75">Loan Amount ($ USD)</label>
              <input
                type="number"
                value={loanPrincipal}
                onChange={(e) => setLoanPrincipal(e.target.value)}
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold opacity-75">Interest % Per Month</label>
              <input
                type="number"
                value={loanRatePct}
                onChange={(e) => setLoanRatePct(e.target.value)}
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold opacity-75">Months to Repay</label>
              <input
                type="number"
                value={loanMonths}
                onChange={(e) => setLoanMonths(e.target.value)}
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold opacity-75">Your Monthly Business Profit ($)</label>
              <input
                type="number"
                value={monthlyProfitEst}
                onChange={(e) => setMonthlyProfitEst(e.target.value)}
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div
            className={`p-4 rounded-2xl border ${
              loanHealthy
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-500/40'
                : loanBorderline
                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-500/40'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-500/40'
            }`}
          >
            <p className="text-xs font-bold">
              {loanHealthy
                ? '🟢 Safe Loan Size — Repayment stays under half your monthly profit'
                : loanBorderline
                  ? '🟡 Tight Loan — Leaves very little cash for food or emergencies'
                  : '🔴 Dangerous Loan — Monthly repayment will crush your business cash! Try Mukando instead.'}
            </p>
            <p className="text-xs font-mono-num mt-1">
              Total to Pay Back: <strong>${totalRepay.toFixed(2)}</strong> · Monthly Payment:{' '}
              <strong>${monthlyPayment.toFixed(2)}/mo</strong>
            </p>
          </div>
        </div>
      )}

      {/* 5. MENTOR MATCH */}
      {tab === 'mentors' && (
        <div className="grid md:grid-cols-3 gap-4">
          {ZIM_MENTORS.map((m) => (
            <div
              key={m.name}
              className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5 flex flex-col justify-between space-y-4"
            >
              <div>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F5F2F] dark:text-[#B7F36B]">
                  <CheckCircle2 className="w-3.5 h-3.5" /> {m.city}
                </span>
                <h3 className="font-display text-lg font-bold mt-1">{m.name}</h3>
                <p className="text-xs font-semibold opacity-75">{m.specialty}</p>
                <p className="text-xs opacity-80 mt-2 leading-relaxed">{m.tip}</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  openWhatsApp(
                    m.phone,
                    `Mhoro ${m.name}! My name is ${profile?.displayName || 'a founder'} from Vusani. I'd love 1 quick tip about ${m.specialty}.`
                  )
                }
                className="w-full py-2.5 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" /> Chat on WhatsApp
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
