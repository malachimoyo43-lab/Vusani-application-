import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  JOB_TYPES,
  JobCity,
  JobType,
  validateJobPostAgainstScams,
  ZIM_CITIES,
} from '../lib/jobs.ts';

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
  const [submitting, setSubmitting] = useState(false);
  const [blockError, setBlockError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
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

    try {
      setSubmitting(true);
      await apiFetch('/api/jobs', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          companyName: companyName.trim(),
          city,
          areaAddress: areaAddress.trim(),
          jobType,
          salaryUsd: numSalary,
          salaryPeriod,
          description: description.trim(),
          requirements: requirements.trim(),
          whatsappPhone: whatsappPhone.trim(),
          email: email.trim(),
        }),
      });
      notify('Job published! Verification badge is added after admin review.', 'success');
      navigate('/jobs');
    } catch (err: any) {
      setBlockError(err?.message || 'Could not publish job listing.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <button
        type="button"
        onClick={() => navigate('/jobs')}
        className="inline-flex items-center gap-1.5 text-xs font-bold"
        style={{ color: 'var(--primary)' }}
      >
        <ArrowLeft className="w-4 h-4" /> Back to Jobs
      </button>

      <form
        onSubmit={handleSubmit}
        className="rounded-3xl border p-6 space-y-4"
        style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)', color: 'var(--text)' }}
      >
        <div>
          <p className="text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B]">HIRE HONEST TALENT · ANTI-SCAM CHECKED</p>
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
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold opacity-75">Company / Shop Name</label>
            <input
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Tariro Fresh Tuckshop"
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className="text-xs font-semibold opacity-75">Town</label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value as JobCity)}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-xs"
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
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-xs"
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
                className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-semibold opacity-75">Per</label>
              <select
                value={salaryPeriod}
                onChange={(e) => setSalaryPeriod(e.target.value as any)}
                className="mt-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-2 py-2 text-xs"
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
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-xs"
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
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] p-3 text-xs"
          />
        </div>

        <div>
          <label className="text-xs font-semibold opacity-75">Requirements</label>
          <input
            required
            value={requirements}
            onChange={(e) => setRequirements(e.target.value)}
            placeholder="e.g. Honest, WhatsApp friendly, lives near CBD"
            className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-xs"
          />
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold opacity-75">WhatsApp Contact</label>
            <input
              required
              value={whatsappPhone}
              onChange={(e) => setWhatsappPhone(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-xs"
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
              className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="p-4 rounded-2xl border border-[var(--border)] bg-[var(--bg)] text-xs opacity-80">
          Every listing is screened automatically against fee scams. The Verified Company badge is granted only after admin review.
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3 rounded-2xl text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          style={{ backgroundColor: 'var(--primary)', color: 'var(--on-primary)' }}
        >
          <ShieldCheck className="w-4 h-4" />
          {submitting ? 'Publishing...' : 'Check Anti-Scam Shield & Publish Job'}
        </button>
      </form>
    </div>
  );
};
