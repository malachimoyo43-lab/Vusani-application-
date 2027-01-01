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
        className="inline-flex items-center gap-1.5 text-[15px] font-medium"
        style={{ color: 'var(--primary)' }}
      >
        <ArrowLeft className="w-4 h-4" /> Back to Jobs Board
      </Link>

      <h1
        className="text-[28px] leading-[1.12] font-bold tracking-[-0.03em]"
        style={{ color: 'var(--text)' }}
      >
        Applications
      </h1>

      <section className="space-y-3">
        <p
          className="text-[12px] font-semibold uppercase tracking-[0.06em]"
          style={{ color: 'var(--grey)' }}
        >
          My Job Applications ({apps.length})
        </p>
        {loading ? (
          <p className="text-[15px]" style={{ color: 'var(--grey)' }}>
            Loading applications...
          </p>
        ) : apps.length === 0 ? (
          <p className="text-[15px]" style={{ color: 'var(--grey)' }}>
            You haven&apos;t applied to any jobs yet.
          </p>
        ) : (
          <div className="space-y-4">
            {apps.map((app) => (
              <div key={app.id} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[17px] leading-[22px] font-medium" style={{ color: 'var(--text)' }}>
                    {app.jobTitle}
                  </p>
                  <p className="text-[15px]" style={{ color: 'var(--grey)' }}>
                    {app.companyName} · {new Date(app.appliedAt).toLocaleDateString()}
                  </p>
                  {app.note && (
                    <p className="text-[14px] mt-1" style={{ color: 'var(--grey)' }}>
                      {app.note}
                    </p>
                  )}
                </div>
                <span className="text-[14px] font-semibold shrink-0" style={{ color: 'var(--primary)' }}>
                  {app.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {myPostedJobs.length > 0 && (
        <section className="space-y-4">
          <p
            className="text-[12px] font-semibold uppercase tracking-[0.06em]"
            style={{ color: 'var(--grey)' }}
          >
            Jobs I Posted ({myPostedJobs.length})
          </p>
          <div className="space-y-6">
            {myPostedJobs.map((j) => {
              const jobApps = applicantsByJob[j.id];
              return (
                <div key={j.id} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-[17px] font-medium" style={{ color: 'var(--text)' }}>
                        {j.title}
                      </p>
                      <p className="text-[15px]" style={{ color: 'var(--grey)' }}>
                        {j.city} · {j.status.toUpperCase()}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                      <button
                        type="button"
                        onClick={() => handleLoadApplicants(j.id)}
                        className="text-[14px] font-medium cursor-pointer"
                        style={{ color: 'var(--primary)' }}
                      >
                        View Applicants
                      </button>
                      {j.whatsappPhone && (
                        <button
                          type="button"
                          onClick={() => openWhatsApp(j.whatsappPhone, `Checking applicants for ${j.title}`)}
                          className="text-[14px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          style={{ color: 'var(--text)' }}
                        >
                          <MessageCircle className="w-4 h-4" style={{ color: 'var(--primary)' }} /> WhatsApp
                        </button>
                      )}
                      {j.status === 'open' && (
                        <button
                          type="button"
                          onClick={() => handleMarkFilled(j.id)}
                          className="h-9 px-4 rounded-[10px] text-[14px] font-semibold cursor-pointer"
                          style={{ backgroundColor: 'var(--primary)', color: 'var(--on-primary)' }}
                        >
                          Mark Filled
                        </button>
                      )}
                    </div>
                  </div>

                  {jobApps && (
                    <div className="pt-2 space-y-3">
                      {jobApps.length === 0 ? (
                        <p className="text-[14px]" style={{ color: 'var(--grey)' }}>
                          No applications yet.
                        </p>
                      ) : (
                        jobApps.map((app) => (
                          <div
                            key={app.id}
                            className="flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-[15px] font-medium" style={{ color: 'var(--text)' }}>
                                {app.applicantName} · {app.applicantCity}
                              </p>
                              <p className="text-[14px]" style={{ color: 'var(--grey)' }}>
                                {app.applicantPhone}
                              </p>
                              {app.note && (
                                <p className="text-[13px] mt-0.5" style={{ color: 'var(--grey)' }}>
                                  {app.note}
                                </p>
                              )}
                            </div>
                            <select
                              value={app.status}
                              onChange={(e) =>
                                handleEmployerStatusChange(j.id, app.id, e.target.value as any)
                              }
                              aria-label="Update applicant status"
                              className="rounded-[10px] px-2.5 py-1.5 text-[14px] focus:outline-none"
                              style={{ backgroundColor: 'var(--vusani-stone)', color: 'var(--text)' }}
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
        </section>
      )}
    </div>
  );
};
