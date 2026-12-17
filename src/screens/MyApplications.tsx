import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, MessageCircle } from 'lucide-react';
import { getJobApplications, getJobs, saveJobs, updateApplicationStatus } from '../lib/jobs.ts';
import { openWhatsApp } from '../lib/whatsapp.ts';
import { useAuth } from '../context/AuthContext.tsx';

export const MyApplicationsScreen: React.FC = () => {
  const { notify } = useAuth();
  const [apps, setApps] = useState(() => getJobApplications());
  const [jobs, setJobs] = useState(() => getJobs());
  const myPostedJobs = jobs.filter((j) => j.postedByOwner);

  const handleStatusChange = (id: string, status: 'Applied' | 'Viewed' | 'Shortlisted' | 'Rejected') => {
    setApps(updateApplicationStatus(id, status));
    notify(`Updated status to ${status}.`, 'info');
  };

  const handleMarkFilled = (jobId: string) => {
    const next = jobs.map((j) => (j.id === jobId ? { ...j, status: 'filled' as const } : j));
    setJobs(saveJobs(next));
    notify('Job marked as Filled ✅', 'success');
  };

  return (
    <div className="space-y-6">
      <Link
        to="/jobs"
        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B]"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Jobs Board
      </Link>

      <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
        <h1 className="font-display text-2xl font-bold">My Job Applications ({apps.length})</h1>
        {apps.length === 0 ? (
          <p className="text-xs opacity-70">
            You haven&apos;t applied to any jobs yet. Browse open Zimbabwe jobs and apply free!
          </p>
        ) : (
          <div className="space-y-3">
            {apps.map((app) => (
              <div
                key={app.id}
                className="p-4 rounded-2xl border border-black/10 dark:border-white/10 bg-[#F7F7F0] dark:bg-[#0D1310] flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-bold">{app.jobTitle}</p>
                  <p className="text-xs opacity-75">
                    {app.companyName} · Applied {new Date(app.appliedAt).toLocaleDateString()}
                  </p>
                  {app.note && <p className="text-xs opacity-80 mt-1">{app.note}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold">
                    {app.status}
                  </span>
                  <select
                    value={app.status}
                    onChange={(e) => handleStatusChange(app.id, e.target.value as any)}
                    aria-label="Update application status"
                    className="rounded-xl border border-black/15 dark:border-white/15 bg-white dark:bg-[#171C19] px-2 py-1 text-xs"
                  >
                    <option>Applied</option>
                    <option>Viewed</option>
                    <option>Shortlisted</option>
                    <option>Rejected</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {myPostedJobs.length > 0 && (
        <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">Jobs I Posted ({myPostedJobs.length})</h2>
          <div className="space-y-3">
            {myPostedJobs.map((j) => (
              <div
                key={j.id}
                className="p-4 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-bold">{j.title}</p>
                  <p className="text-xs opacity-70">
                    {j.city} · Status: {j.status.toUpperCase()}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => openWhatsApp(j.whatsappPhone, `Checking applicants for ${j.title}`)}
                    className="px-3 py-1.5 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold inline-flex items-center gap-1"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </button>
                  {j.status === 'open' && (
                    <button
                      type="button"
                      onClick={() => handleMarkFilled(j.id)}
                      className="px-3 py-1.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold"
                    >
                      Mark Filled
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
