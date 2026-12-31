import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { getUserMemory, recordVentureInMemory, saveUserMemory } from '../lib/assistantMemory.ts';
import { getTalkMode, setTalkMode, TalkLanguage, TalkMode } from '../lib/talkMode.ts';
import { getAiCreditsState } from '../lib/aiCredits.ts';
import { AppIcon } from './AppIcon.tsx';

export const OnboardingModal: React.FC<{
  userName: string;
  onComplete: () => void;
}> = ({ userName, onComplete }) => {
  const initial = getUserMemory();
  const [businessName, setBusinessName] = useState(initial.businessName || '');
  const [whatTheySell, setWhatTheySell] = useState(initial.whatTheySell || '');
  const [location, setLocation] = useState(initial.location || 'Harare');
  const [biggestChallenge, setBiggestChallenge] = useState(initial.biggestChallenge || '');
  const [monthlyIncomeGoal, setMonthlyIncomeGoal] = useState(initial.monthlyIncomeGoal || '$500');
  const [talkMode, setMode] = useState<TalkMode>(() => getTalkMode());
  const [language, setLanguage] = useState<TalkLanguage>(initial.language || 'english');

  const credits = getAiCreditsState();

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setTalkMode(talkMode);
    saveUserMemory({
      fullName: userName || initial.fullName,
      businessName: businessName.trim() || 'My Business',
      businessType: whatTheySell.trim() || 'SME Trade',
      whatTheySell: whatTheySell.trim() || 'Daily goods & services',
      location: location.trim() || 'Harare',
      biggestChallenge: biggestChallenge.trim() || 'Getting steady daily customers',
      monthlyIncomeGoal: monthlyIncomeGoal.trim() || '$500',
      language,
      onboardingCompleted: true,
    });
    if (businessName.trim()) {
      recordVentureInMemory(businessName.trim(), whatTheySell.trim() || 'Trade', 'Active');
    }
    onComplete();
  };

  const handleSkip = () => {
    saveUserMemory({ onboardingCompleted: true });
    onComplete();
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 overflow-y-auto">
      <form
        onSubmit={handleSave}
        className="w-full max-w-lg rounded-3xl border p-5 sm:p-6 space-y-4 shadow-2xl my-auto"
        style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', color: 'var(--text)' }}
      >
        <div className="flex items-center gap-3">
          <AppIcon size={48} />
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-[#0F5F2F] dark:text-[#B7F36B] truncate">
              +{credits.balance.toLocaleString()} FREE WELCOME AI CREDITS ADDED
            </p>
            <h2 className="font-display text-xl font-bold truncate">
              Welcome, {userName}!
            </h2>
          </div>
        </div>

        <p className="text-xs opacity-75">
          4 quick questions so Vusani remembers your business and gives practical advice tailored to you.
        </p>

        {/* Talk Mode Choice */}
        <div>
          <label className="text-xs font-bold block mb-1.5">How should Vusani talk to you?</label>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setMode('friend')}
              className={`p-3 rounded-2xl border text-left transition-colors ${
                talkMode === 'friend'
                  ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]'
                  : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)]'
              }`}
            >
              <p className="text-xs font-bold text-[var(--accent)]">FRIEND MODE (Default)</p>
              <p className="text-[11px] opacity-80 mt-0.5">Simple, warm, easy to read</p>
            </button>
            <button
              type="button"
              onClick={() => setMode('professional')}
              className={`p-3 rounded-2xl border text-left transition-colors ${
                talkMode === 'professional'
                  ? 'bg-[var(--primary)] text-[var(--on-primary)] border-[var(--primary)]'
                  : 'bg-[var(--bg)] text-[var(--text)] border-[var(--border)]'
              }`}
            >
              <p className="text-xs font-bold">PROFESSIONAL MODE</p>
              <p className="text-[11px] opacity-80 mt-0.5">Formal English for banks &amp; clients</p>
            </button>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold opacity-80">1. What is your business name?</label>
            <input
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="e.g. Tariro Tuckshop, Rudo Hair Studio"
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="text-xs font-semibold opacity-80">2. What do you sell?</label>
            <input
              value={whatTheySell}
              onChange={(e) => setWhatTheySell(e.target.value)}
              placeholder="e.g. Produce, clothing, braids, food packs"
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold opacity-80">3. Where are you based?</label>
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Harare, Bulawayo, Mutare..."
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-semibold opacity-80">Monthly Goal &amp; Language</label>
              <div className="mt-1 flex gap-1.5">
                <input
                  value={monthlyIncomeGoal}
                  onChange={(e) => setMonthlyIncomeGoal(e.target.value)}
                  className="w-20 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-2 py-2 text-xs"
                />
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as TalkLanguage)}
                  className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-2 py-2 text-xs"
                >
                  <option value="english">English</option>
                  <option value="mix">Mixed</option>
                  <option value="shona">Shona Mix</option>
                  <option value="ndebele">Ndebele Mix</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold opacity-80">4. What is your biggest challenge right now?</label>
            <input
              value={biggestChallenge}
              onChange={(e) => setBiggestChallenge(e.target.value)}
              placeholder="e.g. Slow sales, pricing, rent, finding suppliers"
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 pt-2">
          <button
            type="submit"
            className="flex-1 min-h-[46px] rounded-2xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--on-primary)' }}
          >
            <CheckCircle2 className="w-4 h-4" /> Save &amp; Start Building
          </button>
          <button
            type="button"
            onClick={handleSkip}
            className="min-h-[46px] px-4 rounded-2xl border border-[var(--border)] text-[var(--text)] text-xs font-semibold cursor-pointer"
          >
            Skip
          </button>
        </div>
      </form>
    </div>
  );
};
