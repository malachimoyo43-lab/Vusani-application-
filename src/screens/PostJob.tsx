import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { getAiCreditsState, spendAiCredits } from '../lib/aiCredits.ts';
import {
  getJobs,
  JOB_TYPES,
  JobCity,
  JobType,
  saveJobs,
  validateJobPostAgainstScams,
  VusaniJob,
  ZIM_CITIES,
} from '../lib/jobs.ts';
import { LocalPaymentMethod, simulateLocalPayment } from '../lib/payments.ts';

export const PostJobScreen: React.FC = () => {
  const navigate = useNavigate();
  const { activeBusiness, notify } = useAuth();
  const [title, setTitle] = useState('');
  const [companyName, setCompanyName] = useState(activeBusiness?.name || '');
  const [city, setCity] = useState<JobCity>('Harare');
  const [areaAddress, setAreaAddress] = useState('');
  const [jobType, setJobType] = useState<JobType>('Full-time');
  const [salaryUsd, setSalaryUsd] = useState('250');
  const [salaryPeriod, setSalaryPeriod] = useState<'month' | 'week' | 'day' | 'task'>('month');
  const [description, setDescription] = useState('');
  const [requirements, setRequirements] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('+26377');
  const [email, setEmail] = useState('');
  const [payWith, setPayWith] = useState<'credits' | 'ecocash' | 'onemoney' | 'innbucks' | 'paynow'>('credits');
  const [mobileNum, setMobileNum] = useState('077');
  const [blockError, setBlockError] = useState<string | null>(null);

  const credits = getAiCreditsState();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setBlockError(null);
    const numSalary = Number(salaryUsd || 0);
    const check = validateJobPostAgainstScams({
      title,
      description,
      requirements,
      areaAddress,
      salaryUsd: numSalary,
    });

    if (!check.allowed) {
      setBlockError(check.blockedReason || 'Job failed Anti-Scam Shield check.');
      return;
    }

    if (payWith === 'credits') {
      const res = spendAiCredits(200, `Posted Job: ${title}`);
      if (!res.ok) {
        setBlockError('Not enough AI Credits (need 200). Select EcoCash/OneMoney/InnBucks ($2) instead.');
        return;
      }
    } else {
      simulateLocalPayment({
        title: `Job Post: ${title}`,
        amountUsd: 2,
        method: payWith as LocalPaymentMethod,
        mobileOrAccount: mobileNum,
      });
    }

    const created: VusaniJob = {
      id: `job-${Date.now()}`,
      title: title.trim(),
      companyName: companyName.trim(),
      companyVerified: areaAddress.trim().length >= 8 && email.includes('@'),
      city,
      areaAddress: areaAddress.trim(),
      jobType,
      salaryUsd: numSalary,
      salaryPeriod,
      description: description.trim(),
      requirements: requirements.trim(),
      whatsappPhone: whatsappPhone.trim(),
      email: email.trim(),
      status: 'open',
      scamFlagsCount: 0,
      postedByOwner: true,
      createdAt: new Date().toISOString(),
    };

    saveJobs([created, ...getJobs()]);
    notify(
      created.companyVerified
        ? '✅ Job published with Verified Company Badge!'
        : '✅ Job published on Vusani Jobs!',
      'success'
    );
    navigate('/jobs');
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <button
        type="button"
        onClick={() => navigate('/jobs')}
        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B]"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Jobs
      </button>

      <form
        onSubmit={handleSubmit}
        className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4"
      >
        <div>
          <p className="text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B]">HIRE HONEST TALENT · $2 OR 200 CREDITS</p>
          <h1 className="font-display text-2xl font-bold mt-1">Post a Job on Vusani</h1>
        </div>

        {blockError && (
          <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-500/40 text-xs text-red-700 dark:text-red-300 font-semibold">
            🚨 {blockError}
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold opacity-75">Job Title</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Shop Till Operator"
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold opacity-75">Company / Shop Name</label>
            <input
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Tariro Fresh Tuckshop"
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className="text-xs font-semibold opacity-75">Town</label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value as JobCity)}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            >
              {ZIM_CITIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold opacity-75">Job Type</label>
            <select
              value={jobType}
              onChange={(e) => setJobType(e.target.value as JobType)}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            >
              {JOB_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="text-xs font-semibold opacity-75">Pay ($)</label>
              <input
                type="number"
                required
                value={salaryUsd}
                onChange={(e) => setSalaryUsd(e.target.value)}
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-semibold opacity-75">Per</label>
              <select
                value={salaryPeriod}
                onChange={(e) => setSalaryPeriod(e.target.value as any)}
                className="mt-1 rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-2 py-2 text-xs"
              >
                <option value="month">mo</option>
                <option value="week">wk</option>
                <option value="day">day</option>
                <option value="task">task</option>
              </select>
            </div>
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold opacity-75">Real Workplace Address (Required for Verified Badge)</label>
          <input
            required
            value={areaAddress}
            onChange={(e) => setAreaAddress(e.target.value)}
            placeholder="e.g. Shop 4, Joina City or Mbare Musika Stand 12"
            className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
          />
        </div>

        <div>
          <label className="text-xs font-semibold opacity-75">Job Description</label>
          <textarea
            required
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Clear daily duties, working hours..."
            className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] p-3 text-xs"
          />
        </div>

        <div>
          <label className="text-xs font-semibold opacity-75">Requirements</label>
          <input
            required
            value={requirements}
            onChange={(e) => setRequirements(e.target.value)}
            placeholder="e.g. Honest, WhatsApp friendly, lives near CBD"
            className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
          />
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold opacity-75">WhatsApp Contact</label>
            <input
              required
              value={whatsappPhone}
              onChange={(e) => setWhatsappPhone(e.target.value)}
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-semibold opacity-75">Company Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jobs@company.co.zw"
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
          </div>
        </div>

        {/* Posting Fee Payment */}
        <div className="p-4 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] space-y-2.5">
          <p className="text-xs font-bold">Job Listing Fee (200 AI Credits or $2 USD)</p>
          <select
            value={payWith}
            onChange={(e) => setPayWith(e.target.value as any)}
            className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#171C19] px-3 py-2 text-xs"
          >
            <option value="credits">Use 200 AI Credits (Balance: {credits.balance})</option>
            <option value="ecocash">EcoCash ($2 USD)</option>
            <option value="onemoney">OneMoney ($2 USD)</option>
            <option value="innbucks">InnBucks ($2 USD)</option>
            <option value="paynow">Paynow ($2 USD)</option>
          </select>
          {payWith !== 'credits' && (
            <input
              value={mobileNum}
              onChange={(e) => setMobileNum(e.target.value)}
              placeholder="Mobile number (077...)"
              className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#171C19] px-3 py-2 text-xs"
            />
          )}
        </div>

        <button
          type="submit"
          className="w-full py-3 rounded-2xl bg-[#0F5F2F] text-white text-sm font-bold inline-flex items-center justify-center gap-2"
        >
          <ShieldCheck className="w-4 h-4" />
          Check Anti-Scam Shield &amp; Publish Job
        </button>
      </form>
    </div>
  );
};
