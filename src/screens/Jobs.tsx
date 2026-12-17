import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  FileCheck,
  Flag,
  MapPin,
  MessageCircle,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  applyToJob,
  checkSingleJobAuthenticity,
  getJobApplications,
  getJobs,
  getJobSeekerProfile,
  JOB_TYPES,
  JobCity,
  JobType,
  saveJobs,
  saveJobSeekerProfile,
  VusaniJob,
  ZIM_CITIES,
} from '../lib/jobs.ts';
import { pickOrTakePhoto } from '../lib/settings.ts';
import { openWhatsApp } from '../lib/whatsapp.ts';

export const JobsScreen: React.FC = () => {
  const { profile, notify } = useAuth();
  const [jobs, setJobs] = useState<VusaniJob[]>(() => getJobs());
  const [apps, setApps] = useState(() => getJobApplications());
  const [seeker, setSeeker] = useState(() => {
    const p = getJobSeekerProfile();
    return {
      ...p,
      fullName: p.fullName || profile?.displayName || '',
    };
  });

  const [search, setSearch] = useState('');
  const [cityFilter, setCityFilter] = useState<'All' | JobCity>('All');
  const [typeFilter, setTypeFilter] = useState<'All' | JobType>('All');
  const [selectedJob, setSelectedJob] = useState<VusaniJob | null>(null);
  const [applyNote, setApplyNote] = useState('');
  const [editingProfile, setEditingProfile] = useState(false);

  const filtered = jobs.filter((j) => {
    const matchSearch =
      !search.trim() ||
      `${j.title} ${j.companyName} ${j.description}`.toLowerCase().includes(search.toLowerCase());
    const matchCity = cityFilter === 'All' || j.city === cityFilter;
    const matchType = typeFilter === 'All' || j.jobType === typeFilter;
    return matchSearch && matchCity && matchType;
  });

  const handleApply = (job: VusaniJob) => {
    if (!seeker.fullName.trim() || !seeker.phone.trim()) {
      setEditingProfile(true);
      notify('Fill in your quick Name & WhatsApp number once so bosses can reach you.', 'info');
      return;
    }
    saveJobSeekerProfile(seeker);
    const nextApps = applyToJob(job, seeker, applyNote);
    setApps(nextApps);
    setApplyNote('');
    setSelectedJob(null);
    notify(`✅ Free application sent to ${job.companyName}! Track it in My Applications.`, 'success');
  };

  const handleReportScam = (jobId: string) => {
    const next = jobs.map((j) => (j.id === jobId ? { ...j, scamFlagsCount: j.scamFlagsCount + 1 } : j));
    setJobs(saveJobs(next));
    notify('🚨 Scam flag recorded. Vusani Safety Team will review this listing.', 'info');
  };

  const handleAttachPhoto = async () => {
    const res = await pickOrTakePhoto('gallery');
    if (res.dataUrl) {
      const updated = saveJobSeekerProfile({ ...seeker, photoDataUrl: res.dataUrl });
      setSeeker(updated);
      notify('Profile photo saved offline!', 'success');
    } else {
      notify('Tip: You can apply right away with your skills & phone number.', 'info');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl bg-[#092A1A] text-[#F7F7F0] p-6 border border-[#0F5F2F] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold text-[#B7F36B]">VUSANI JOBS · ZERO-SCAM ZIMBABWE BOARD</p>
          <h1 className="font-display text-2xl font-bold mt-1">Real Work. Zero Agent Fees.</h1>
          <p className="text-xs text-white/75 mt-1">
            Apply FREE directly. Every job is screened by Vusani Anti-Scam Shield.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/jobs/applications"
            className="px-4 py-2.5 rounded-2xl bg-white/10 border border-white/15 text-xs font-bold inline-flex items-center gap-1.5"
          >
            <FileCheck className="w-4 h-4 text-[#B7F36B]" />
            My Applications ({apps.length})
          </Link>
          <Link
            to="/jobs/post"
            className="px-4 py-2.5 rounded-2xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Post a Job
          </Link>
        </div>
      </div>

      {/* Anti-Scam Golden Rule Card */}
      <div className="rounded-3xl border border-amber-500/35 bg-amber-50 dark:bg-amber-950/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs">
            <p className="font-bold text-amber-900 dark:text-amber-200">
              Anti-Scam Rule: NEVER pay money for a job, uniform, medical, or registration!
            </p>
            <p className="opacity-80 mt-0.5">
              Real Zimbabwe employers pay YOU. Tap &quot;Is This Job Real?&quot; on any listing or report scams immediately.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setEditingProfile((v) => !v)}
          className="px-4 py-2 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold shrink-0"
        >
          {editingProfile ? 'Hide My Job Profile' : 'Edit My Job Profile'}
        </button>
      </div>

      {/* Seeker Offline Profile */}
      {editingProfile && (
        <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">My Offline Job Seeker Profile</h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <input
              value={seeker.fullName}
              onChange={(e) => setSeeker({ ...seeker, fullName: e.target.value })}
              placeholder="Full Name"
              className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
            <input
              value={seeker.phone}
              onChange={(e) => setSeeker({ ...seeker, phone: e.target.value })}
              placeholder="WhatsApp Phone (e.g. +26377...)"
              className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
            <select
              value={seeker.city}
              onChange={(e) => setSeeker({ ...seeker, city: e.target.value as JobCity })}
              className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            >
              {ZIM_CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              value={seeker.skills}
              onChange={(e) => setSeeker({ ...seeker, skills: e.target.value })}
              placeholder="Skills (e.g. Cashier, Till, Delivery, Braiding, Excel)"
              className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
            <input
              value={seeker.experience}
              onChange={(e) => setSeeker({ ...seeker, experience: e.target.value })}
              placeholder="Short Experience (e.g. 2 years shop till at OK)"
              className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                saveJobSeekerProfile(seeker);
                setEditingProfile(false);
                notify('Job Profile saved offline!', 'success');
              }}
              className="px-5 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold"
            >
              Save Profile
            </button>
            <button
              type="button"
              onClick={handleAttachPhoto}
              className="px-4 py-2 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold"
            >
              {seeker.photoDataUrl ? '✅ Photo Saved' : 'Add Photo from Gallery'}
            </button>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-4 grid sm:grid-cols-4 gap-3">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 absolute left-3 top-2.5 opacity-50" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search cashier, rider, intern, salon..."
            className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] pl-9 pr-3 py-2 text-xs"
          />
        </div>
        <select
          value={cityFilter}
          onChange={(e) => setCityFilter(e.target.value as any)}
          className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
        >
          <option value="All">All Zimbabwe Towns</option>
          {ZIM_CITIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as any)}
          className="rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
        >
          <option value="All">All Job Types</option>
          {JOB_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {/* Job Listings */}
      <div className="grid md:grid-cols-2 gap-5">
        {filtered.map((job) => {
          const auth = checkSingleJobAuthenticity(job);
          const alreadyApplied = apps.some((a) => a.jobId === job.id);
          return (
            <div
              key={job.id}
              className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5 flex flex-col justify-between space-y-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B]">
                        {job.companyName}
                      </span>
                      {job.companyVerified && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-bold">
                          <ShieldCheck className="w-3 h-3" /> Verified
                        </span>
                      )}
                      {job.status === 'filled' && (
                        <span className="px-2 py-0.5 rounded-md bg-black/10 text-[10px] font-bold">Filled</span>
                      )}
                    </div>
                    <h3 className="font-display text-lg font-bold mt-1">{job.title}</h3>
                  </div>
                  <span className="px-3 py-1 rounded-xl bg-[#092A1A] text-[#B7F36B] font-mono-num text-xs font-bold shrink-0">
                    ${job.salaryUsd}/{job.salaryPeriod}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap gap-2 text-[11px] opacity-75">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3" /> {job.city} · {job.areaAddress}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Briefcase className="w-3 h-3" /> {job.jobType}
                  </span>
                </div>

                <p className="text-xs opacity-85 mt-3 leading-relaxed">{job.description}</p>
                <p className="text-[11px] opacity-70 mt-2">
                  <strong>Needs:</strong> {job.requirements}
                </p>
              </div>

              <div className="pt-3 border-t border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={alreadyApplied || job.status === 'filled'}
                    onClick={() => setSelectedJob(job)}
                    className="px-4 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold disabled:opacity-50"
                  >
                    {alreadyApplied ? 'Applied ✅' : 'Apply Free'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      notify(
                        `${auth.status === 'safe' ? '✅ Looks Real:' : '⚠️ Check Carefully:'} ${auth.reasons.join(' ')}`,
                        auth.status === 'danger' ? 'error' : 'info'
                      )
                    }
                    className="px-3 py-2 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold"
                  >
                    Is This Real?
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openWhatsApp(
                        job.whatsappPhone,
                        `Mhoro ${job.companyName}! I saw the "${job.title}" job on Vusani and I'd love to apply. My name is ${seeker.fullName || 'a Vusani applicant'}.`
                      )
                    }
                    className="px-3 py-2 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold inline-flex items-center gap-1"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleReportScam(job.id)}
                  className="text-[11px] text-red-600/80 hover:underline inline-flex items-center gap-1"
                >
                  <Flag className="w-3 h-3" /> Report
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Apply Modal */}
      {selectedJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/10 p-6 space-y-4">
            <h3 className="font-display text-lg font-bold">Apply Free — {selectedJob.title}</h3>
            <p className="text-xs opacity-75">
              Applying to <strong>{selectedJob.companyName}</strong> ({selectedJob.city}). Zero fees — 100% free.
            </p>
            <textarea
              rows={3}
              value={applyNote}
              onChange={(e) => setApplyNote(e.target.value)}
              placeholder={`Why you're great for this job (e.g. Honest, 2 years till experience, live near ${selectedJob.city})...`}
              className="w-full rounded-2xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] p-3 text-xs"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleApply(selectedJob)}
                className="flex-1 py-2.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" /> Send Application
              </button>
              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                className="px-4 py-2.5 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
