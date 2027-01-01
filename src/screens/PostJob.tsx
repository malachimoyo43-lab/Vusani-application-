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
        className="inline-flex items-center gap-1.5 text-[15px] font-medium cursor-pointer"
        style={{ color: 'var(--primary)' }}
      >
        <ArrowLeft className="w-4 h-4" /> Back to Jobs
      </button>

      <div className="space-y-1">
        <h1
          className="text-[28px] leading-[1.12] font-bold tracking-[-0.03em]"
          style={{ color: 'var(--text)' }}
        >
          Post a Job
        </h1>
        <p className="text-[15px]" style={{ color: 'var(--grey)' }}>
          Every listing is screened automatically against fee scams.
        </p>
      </div>

      {blockError && (
        <p className="text-[14px] font-medium text-red-600 dark:text-red-400">
          {blockError}
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-4">
          <p
            className="text-[12px] font-semibold uppercase tracking-[0.06em]"
            style={{ color: 'var(--grey)' }}
          >
            Role details
          </p>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-[12px] font-medium block" style={{ color: 'var(--grey)' }}>
                Job Title
              </label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Shop Till Operator"
                className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
                style={{ backgroundColor: 'var(--vusani-stone)', color: 'var(--text)' }}
              />
            </div>

            <div className="space-y-1">
              <label className="text-[12px] font-medium block" style={{ color: 'var(--grey)' }}>
                Company / Shop Name
              </label>
              <input
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Tariro Fresh Tuckshop"
                className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
                style={{ backgroundColor: 'var(--vusani-stone)', color: 'var(--text)' }}
              />
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[12px] font-medium block" style={{ color: 'var(--grey)' }}>
                  Town
                </label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value as JobCity)}
                  className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
                  style={{ backgroundColor: 'var(--vusani-stone)', color: 'var(--text)' }}
                >
                  {ZIM_CITIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[12px] font-medium block" style={{ color: 'var(--grey)' }}>
                  Job Type
                </label>
                <select
                  value={jobType}
                  onChange={(e) => setJobType(e.target.value as JobType)}
                  className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
                  style={{ backgroundColor: 'var(--vusani-stone)', color: 'var(--text)' }}
                >
                  {JOB_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <div className="flex-1 space-y-1">
                  <label className="text-[12px] font-medium block" style={{ color: 'var(--grey)' }}>
                    Pay ($)
                  </label>
                  <input
                    type="number"
                    required
                    value={salaryUsd}
                    onChange={(e) => setSalaryUsd(e.target.value)}
                    className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
                    style={{ backgroundColor: 'var(--vusani-stone)', color: 'var(--text)' }}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] font-medium block" style={{ color: 'var(--grey)' }}>
                    Per
                  </label>
                  <select
                    value={salaryPeriod}
                    onChange={(e) => setSalaryPeriod(e.target.value as any)}
                    className="rounded-[10px] px-2.5 py-2.5 text-[15px] focus:outline-none"
                    style={{ backgroundColor: 'var(--vusani-stone)', color: 'var(--text)' }}
                  >
                    <option value="month">mo</option>
                    <option value="week">wk</option>
                    <option value="day">day</option>
                    <option value="task">task</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[12px] font-medium block" style={{ color: 'var(--grey)' }}>
                Workplace Address
              </label>
              <input
                required
                value={areaAddress}
                onChange={(e) => setAreaAddress(e.target.value)}
                placeholder="e.g. Shop 4, Joina City or Mbare Musika Stand 12"
                className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
                style={{ backgroundColor: 'var(--vusani-stone)', color: 'var(--text)' }}
              />
            </div>

            <div className="space-y-1">
              <label className="text-[12px] font-medium block" style={{ color: 'var(--grey)' }}>
                Job Description
              </label>
              <textarea
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Clear daily duties, working hours..."
                className="w-full rounded-[10px] p-3 text-[15px] focus:outline-none"
                style={{ backgroundColor: 'var(--vusani-stone)', color: 'var(--text)' }}
              />
            </div>

            <div className="space-y-1">
              <label className="text-[12px] font-medium block" style={{ color: 'var(--grey)' }}>
                Requirements
              </label>
              <input
                required
                value={requirements}
                onChange={(e) => setRequirements(e.target.value)}
                placeholder="e.g. Honest, WhatsApp friendly, lives near CBD"
                className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
                style={{ backgroundColor: 'var(--vusani-stone)', color: 'var(--text)' }}
              />
            </div>
          </div>
        </div>

        <div className="space-y-4 pt-2">
          <p
            className="text-[12px] font-semibold uppercase tracking-[0.06em]"
            style={{ color: 'var(--grey)' }}
          >
            Contact
          </p>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-[12px] font-medium block" style={{ color: 'var(--grey)' }}>
                WhatsApp Contact
              </label>
              <input
                required
                value={whatsappPhone}
                onChange={(e) => setWhatsappPhone(e.target.value)}
                className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
                style={{ backgroundColor: 'var(--vusani-stone)', color: 'var(--text)' }}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[12px] font-medium block" style={{ color: 'var(--grey)' }}>
                Company Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="jobs@company.co.zw"
                className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
                style={{ backgroundColor: 'var(--vusani-stone)', color: 'var(--text)' }}
              />
            </div>
          </div>
        </div>

        <p className="text-[13px]" style={{ color: 'var(--grey)' }}>
          The Verified Company badge is granted after admin review.
        </p>

        <button
          type="submit"
          disabled={submitting}
          className="w-full h-12 rounded-[12px] text-[16px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          style={{ backgroundColor: 'var(--primary)', color: 'var(--on-primary)' }}
        >
          <ShieldCheck className="w-4 h-4" />
          {submitting ? 'Publishing...' : 'Publish Job'}
        </button>
      </form>
    </div>
  );
};
