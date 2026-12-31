import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, MessageCircle } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { openWhatsApp } from '../lib/whatsapp.ts';
import { useAuth } from '../context/AuthContext.tsx';

interface MyAppRow {
  id: number;
  jobId: number;
  jobTitle: string;
  companyName: string;
  note: string;
  status: 'Applied' | 'Viewed' | 'Shortlisted' | 'Rejected';
  appliedAt: string;
}

interface PostedJobRow {
  id: number;
  title: string;
  city: string;
  status: string;
  whatsappPhone: string;
  postedByOwner?: boolean;
}

interface EmployerAppRow {
  id: number;
  jobId: number;
  applicantName: string;
  applicantPhone: string;
  applicantCity: string;
  note: string;
  status: 'Applied' | 'Viewed' | 'Shortlisted' | 'Rejected';
  appliedAt: string;
}

export const MyApplicationsScreen: React.FC = () => {
  const { notify } = useAuth();
  const [apps, setApps] = useState<MyAppRow[]>([]);
  const [jobs, setJobs] = useState<PostedJobRow[]>([]);
  const [applicantsByJob, setApplicantsByJob] = useState<Record<number, EmployerAppRow[]>>({});
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [appsRes, jobsRes] = await Promise.all([
        apiFetch<{ applications: MyAppRow[] }>('/api/jobs/applications/mine'),
        apiFetch<{ jobs: PostedJobRow[] }>('/api/jobs'),
      ]);
      setApps(Array.isArray(appsRes?.applications) ? appsRes.applications : []);
      setJobs(Array.isArray(jobsRes?.jobs) ? jobsRes.jobs : []);
    } catch (err: any) {
      notify(err?.message || 'Sign in to view your job applications.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const myPostedJobs = jobs.filter((j) => j.postedByOwner);

  const handleLoadApplicants = async (jobId: number) => {
    try {
      const res = await apiFetch<{ applications: EmployerAppRow[] }>(`/api/jobs/${jobId}/applications`);
      setApplicantsByJob((prev) => ({ ...prev, [jobId]: res?.applications || [] }));
    } catch (err: any) {
      notify(err?.message || 'Could not load applicants.', 'error');
    }
  };

  const handleEmployerStatusChange = async (
    jobId: number,
    appId: number,
    status: 'Applied' | 'Viewed' | 'Shortlisted' | 'Rejected'
  ) => {
    try {
      await apiFetch(`/api/jobs/applications/${appId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await handleLoadApplicants(jobId);
      notify(`Updated applicant status to ${status}.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not update applicant status.', 'error');
    }
  };

  const handleMarkFilled = async (jobId: number) => {
    try {
      await apiFetch(`/api/jobs/${jobId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'filled' }),
      });
      await loadData();
      notify('Job marked as Filled.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not update job status.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <Link
        to="/jobs"
        className="inline-flex items-center gap-1.5 text-xs font-bold"
        style={{ color: 'var(--primary)' }}
      >
        <ArrowLeft className="w-4 h-4" /> Back to Jobs Board
      </Link>

      <div className="rounded-3xl border border-[var(--border)] bg-[var(--card)] text-[var(--text)] p-6 space-y-4">
        <h1 className="font-display text-2xl font-bold">My Job Applications ({apps.length})</h1>
        {loading ? (
          <p className="text-xs opacity-70">Loading applications...</p>
        ) : apps.length === 0 ? (
          <p className="text-xs opacity-70">
            You haven&apos;t applied to any jobs yet. Browse open Zimbabwe jobs and apply free!
          </p>
        ) : (
          <div className="space-y-3">
            {apps.map((app) => (
              <div
                key={app.id}
                className="p-4 rounded-2xl border border-[var(--border)] bg-[var(--bg)] flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-bold">{app.jobTitle}</p>
                  <p className="text-xs opacity-75">
                    {app.companyName} · Applied {new Date(app.appliedAt).toLocaleDateString()}
                  </p>
                  {app.note && <p className="text-xs opacity-80 mt-1">{app.note}</p>}
                </div>
                <span className="px-3 py-1 rounded-xl bg-[var(--vusani-deep)] text-[var(--accent)] text-xs font-bold">
                  {app.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {myPostedJobs.length > 0 && (
        <div className="rounded-3xl border border-[var(--border)] bg-[var(--card)] text-[var(--text)] p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">Jobs I Posted ({myPostedJobs.length})</h2>
          <div className="space-y-4">
            {myPostedJobs.map((j) => {
              const jobApps = applicantsByJob[j.id];
              return (
                <div
                  key={j.id}
                  className="p-4 rounded-2xl border border-[var(--border)] bg-[var(--bg)] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold">{j.title}</p>
                      <p className="text-xs opacity-70">
                        {j.city} · Status: {j.status.toUpperCase()}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleLoadApplicants(j.id)}
                        className="px-3 py-1.5 rounded-xl border border-[var(--border)] text-xs font-bold"
                      >
                        View Applicants
                      </button>
                      {j.whatsappPhone && (
                        <button
                          type="button"
                          onClick={() => openWhatsApp(j.whatsappPhone, `Checking applicants for ${j.title}`)}
                          className="px-3 py-1.5 rounded-xl bg-[var(--vusani-deep)] text-[var(--accent)] text-xs font-bold inline-flex items-center gap-1"
                        >
                          <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                        </button>
                      )}
                      {j.status === 'open' && (
                        <button
                          type="button"
                          onClick={() => handleMarkFilled(j.id)}
                          className="px-3 py-1.5 rounded-xl text-xs font-bold"
                          style={{ backgroundColor: 'var(--primary)', color: 'var(--on-primary)' }}
                        >
                          Mark Filled
                        </button>
                      )}
                    </div>
                  </div>

                  {jobApps && (
                    <div className="pt-2 border-t border-[var(--border)] space-y-2">
                      {jobApps.length === 0 ? (
                        <p className="text-xs opacity-70">No applications yet.</p>
                      ) : (
                        jobApps.map((app) => (
                          <div
                            key={app.id}
                            className="p-3 rounded-xl border border-[var(--border)] bg-[var(--card)] flex flex-wrap items-center justify-between gap-2"
                          >
                            <div>
                              <p className="text-xs font-bold">
                                {app.applicantName} · {app.applicantCity}
                              </p>
                              <p className="text-xs opacity-75">{app.applicantPhone}</p>
                              {app.note && <p className="text-xs opacity-80 mt-0.5">{app.note}</p>}
                            </div>
                            <select
                              value={app.status}
                              onChange={(e) =>
                                handleEmployerStatusChange(j.id, app.id, e.target.value as any)
                              }
                              aria-label="Update applicant status"
                              className="rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--text)] px-2 py-1 text-xs"
                            >
                              <option>Applied</option>
                              <option>Viewed</option>
                              <option>Shortlisted</option>
                              <option>Rejected</option>
                            </select>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
