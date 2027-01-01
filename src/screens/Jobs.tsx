import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Flag, MessageCircle, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { Btn, Row, Screen, Search, Tabs } from '../components/CleanUI.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  checkSingleJobAuthenticity,
  getJobSeekerProfile,
  JobCity,
  saveJobSeekerProfile,
  VusaniJob,
  ZIM_CITIES,
} from '../lib/jobs.ts';
import { pickOrTakePhoto } from '../lib/settings.ts';
import { openWhatsApp } from '../lib/whatsapp.ts';
import { getStaggerStyle, MOTION } from '../lib/motion.ts';

const CITY_CHIPS: ReadonlyArray<'All' | JobCity> = ['All', 'Harare', 'Bulawayo'];

export const JobsScreen: React.FC = () => {
  const { profile, notify } = useAuth();
  const { theme: c } = useTheme();
  const [jobs, setJobs] = useState<VusaniJob[]>([]);
  const [apps, setApps] = useState<Array<{ id: string | number; jobId: string | number }>>([]);
  const [loading, setLoading] = useState(true);
  const [seeker, setSeeker] = useState(() => {
    const p = getJobSeekerProfile();
    return {
      ...p,
      fullName: p.fullName || profile?.displayName || '',
    };
  });

  const [search, setSearch] = useState('');
  const [cityFilter, setCityFilter] = useState<'All' | JobCity>('All');
  const [selectedJob, setSelectedJob] = useState<VusaniJob | null>(null);
  const [applyNote, setApplyNote] = useState('');
  const [editingProfile, setEditingProfile] = useState(false);

  const loadJobsData = useCallback(async () => {
    try {
      setLoading(true);
      const [jobsRes, appsRes] = await Promise.all([
        apiFetch<{ jobs: any[] }>('/api/jobs'),
        apiFetch<{ applications: any[] }>('/api/jobs/applications/mine'),
      ]);
      const normalizedJobs: VusaniJob[] = (jobsRes?.jobs || []).map((j) => ({
        ...j,
        id: String(j.id),
      }));
      const normalizedApps = (appsRes?.applications || []).map((a) => ({
        id: String(a.id),
        jobId: String(a.jobId),
      }));
      setJobs(normalizedJobs);
      setApps(normalizedApps);
    } catch (err: any) {
      notify(err?.message || 'Sign in to browse and apply to verified jobs.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadJobsData();
  }, [loadJobsData]);

  const filtered = jobs.filter((j) => {
    const matchSearch =
      !search.trim() ||
      `${j.title} ${j.companyName} ${j.description} ${j.city}`
        .toLowerCase()
        .includes(search.toLowerCase());
    const matchCity = cityFilter === 'All' || j.city === cityFilter;
    return matchSearch && matchCity;
  });

  const handleApply = async (job: VusaniJob) => {
    if (!seeker.fullName.trim() || !seeker.phone.trim()) {
      setEditingProfile(true);
      notify('Add your Name & WhatsApp number once so employers can contact you.', 'info');
      return;
    }
    saveJobSeekerProfile(seeker);
    try {
      await apiFetch(`/api/jobs/${job.id}/apply`, {
        method: 'POST',
        body: JSON.stringify({
          applicantName: seeker.fullName.trim(),
          applicantPhone: seeker.phone.trim(),
          applicantCity: seeker.city,
          note: applyNote.trim() || (seeker.skills ? `Skills: ${seeker.skills}` : ''),
        }),
      });
      setApplyNote('');
      setSelectedJob(null);
      await loadJobsData();
      notify(`Application sent to ${job.companyName}. Track it in My Applications.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not submit application.', 'error');
    }
  };

  const handleReportScam = async (jobId: string) => {
    try {
      await apiFetch(`/api/jobs/${jobId}/flag`, { method: 'POST' });
      await loadJobsData();
      notify('Listing flagged for review.', 'info');
    } catch (err: any) {
      notify(err?.message || 'Could not report listing.', 'error');
    }
  };

  const handleAttachPhoto = async () => {
    const res = await pickOrTakePhoto('gallery');
    if (res.dataUrl) {
      const updated = saveJobSeekerProfile({ ...seeker, photoDataUrl: res.dataUrl });
      setSeeker(updated);
      notify('Profile photo saved.', 'success');
    } else {
      notify('You can apply right away with your skills and phone number.', 'info');
    }
  };

  return (
    <Screen
      title="Jobs"
      sub="Free to apply."
      action={
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Link
            to="/jobs/applications"
            className="min-h-[36px] inline-flex items-center text-[14px] font-semibold whitespace-nowrap"
            style={{ color: c.primary }}
          >
            Applied ({apps.length})
          </Link>
          <button
            type="button"
            onClick={() => setEditingProfile((v) => !v)}
            className="min-h-[36px] inline-flex items-center text-[14px] font-semibold whitespace-nowrap cursor-pointer"
            style={{ color: c.text }}
          >
            Profile
          </button>
          <Link
            to="/jobs/post"
            className="min-h-[36px] inline-flex items-center text-[14px] font-semibold whitespace-nowrap"
            style={{ color: c.primary }}
          >
            Post
          </Link>
        </div>
      }
    >
      <Search placeholder="Search job" value={search} onChange={setSearch} />

      <Tabs items={CITY_CHIPS} value={cityFilter} setValue={setCityFilter} />

      {editingProfile && (
        <div className="space-y-3 py-2">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
            My Job Profile
          </p>
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[12px] font-medium block" style={{ color: c.grey }}>Full Name</label>
              <input
                value={seeker.fullName}
                onChange={(e) => setSeeker({ ...seeker, fullName: e.target.value })}
                placeholder="Full Name"
                style={{ backgroundColor: 'var(--vusani-stone)', color: c.text }}
                className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[12px] font-medium block" style={{ color: c.grey }}>WhatsApp Phone</label>
              <input
                value={seeker.phone}
                onChange={(e) => setSeeker({ ...seeker, phone: e.target.value })}
                placeholder="WhatsApp Phone"
                style={{ backgroundColor: 'var(--vusani-stone)', color: c.text }}
                className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[12px] font-medium block" style={{ color: c.grey }}>City</label>
              <select
                value={seeker.city}
                onChange={(e) => setSeeker({ ...seeker, city: e.target.value as JobCity })}
                style={{ backgroundColor: 'var(--vusani-stone)', color: c.text }}
                className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
              >
                {ZIM_CITIES.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[12px] font-medium block" style={{ color: c.grey }}>Skills</label>
              <input
                value={seeker.skills}
                onChange={(e) => setSeeker({ ...seeker, skills: e.target.value })}
                placeholder="Skills"
                style={{ backgroundColor: 'var(--vusani-stone)', color: c.text }}
                className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[12px] font-medium block" style={{ color: c.grey }}>Short Experience</label>
              <input
                value={seeker.experience}
                onChange={(e) => setSeeker({ ...seeker, experience: e.target.value })}
                placeholder="Short Experience"
                style={{ backgroundColor: 'var(--vusani-stone)', color: c.text }}
                className="w-full rounded-[10px] px-3 py-2.5 text-[15px] focus:outline-none"
              />
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <Btn
              label="Save profile"
              onPress={() => {
                saveJobSeekerProfile(seeker);
                setEditingProfile(false);
                notify('Job profile saved.', 'success');
              }}
            />
            <Btn
              variant="subtle"
              label={seeker.photoDataUrl ? 'Photo saved' : 'Add photo'}
              onPress={handleAttachPhoto}
            />
          </div>
        </div>
      )}

      {loading ? (
        <p className="text-[15px] py-2" style={{ color: c.grey }}>
          Loading jobs...
        </p>
      ) : filtered.length === 0 ? (
        <p className="text-[15px] py-2" style={{ color: c.grey }}>
          No jobs found. Try another search or city, or post the first opening.
        </p>
      ) : (
        <div className="space-y-6 pt-2">
          {filtered.map((job, idx) => {
            const auth = checkSingleJobAuthenticity(job);
            const alreadyApplied = apps.some((a) => a.jobId === job.id);
            return (
              <div
                key={job.id}
                className={`space-y-2.5 ${
                  idx < MOTION.staggerMaxItems ? 'motion-stagger-item' : 'motion-stagger-instant'
                }`}
                style={getStaggerStyle(idx)}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[13px]" style={{ color: c.grey }}>
                      <span>{job.companyName}</span>
                      {job.companyVerified && (
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" style={{ color: c.primary }} />
                      )}
                      <span>·</span>
                      <span>{job.city}</span>
                      <span>·</span>
                      <span>{job.jobType}</span>
                    </div>
                    <h3 className="text-[17px] leading-[23px] font-medium mt-0.5" style={{ color: c.text }}>
                      {job.title}
                    </h3>
                  </div>
                  <span
                    className="text-[15px] font-semibold tabular-nums shrink-0"
                    style={{ color: c.primary }}
                  >
                    ${job.salaryUsd}/{job.salaryPeriod}
                  </span>
                </div>

                <p className="text-[15px] leading-[21px]" style={{ color: c.grey }}>
                  {job.description}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      disabled={alreadyApplied || job.status === 'filled'}
                      onClick={() => setSelectedJob(job)}
                      style={{ backgroundColor: c.primary, color: c.onPrimary }}
                      className="h-9 px-4 rounded-[10px] text-[14px] font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      {alreadyApplied ? 'Applied' : 'Apply'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openWhatsApp(
                          job.whatsappPhone,
                          `Hello ${job.companyName}, I saw the "${job.title}" job on Vusani and I would like to apply. My name is ${seeker.fullName || 'a Vusani applicant'}.`
                        )
                      }
                      style={{ color: c.text }}
                      className="text-[14px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4" style={{ color: c.primary }} />
                      WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        notify(
                          `${auth.status === 'safe' ? 'Looks real:' : 'Check carefully:'} ${auth.reasons.join(' ')}`,
                          auth.status === 'danger' ? 'error' : 'info'
                        )
                      }
                      style={{ color: c.grey }}
                      className="text-[14px] font-medium cursor-pointer"
                    >
                      Check
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleReportScam(job.id)}
                    style={{ color: c.grey }}
                    className="text-[13px] inline-flex items-center gap-1 hover:text-red-600 cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" /> Report
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedJob && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelectedJob(null)}
        >
          <div
            style={{ backgroundColor: c.card }}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-[16px] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <h3 className="text-[20px] font-semibold" style={{ color: c.text }}>
                Apply — {selectedJob.title}
              </h3>
              <p className="text-[15px]" style={{ color: c.grey }}>
                {selectedJob.companyName} · {selectedJob.city}
              </p>
            </div>
            <textarea
              rows={3}
              value={applyNote}
              onChange={(e) => setApplyNote(e.target.value)}
              placeholder={`Short note for ${selectedJob.companyName}...`}
              style={{ backgroundColor: 'var(--vusani-stone)', color: c.text }}
              className="w-full rounded-[10px] p-3 text-[15px] focus:outline-none"
            />
            <div className="flex flex-col sm:flex-row gap-3">
              <Btn
                label={
                  <span className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" /> Send Application
                  </span>
                }
                onPress={() => handleApply(selectedJob)}
              />
              <Btn variant="subtle" label="Cancel" onPress={() => setSelectedJob(null)} />
            </div>
          </div>
        </div>
      )}
    </Screen>
  );
};
