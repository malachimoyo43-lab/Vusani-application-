import { Router, type Response } from 'express';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { adminAuditLogs, jobApplications, jobs, moderationReports, notifications } from '../db/schema.ts';
import { requireAdmin, requireAuth, type AuthRequest } from '../middleware/auth.ts';

export const jobsRouter = Router();

const VALID_CITIES = new Set([
  'Harare',
  'Bulawayo',
  'Mutare',
  'Gweru',
  'Masvingo',
  'Chitungwiza',
  'Remote',
]);
const VALID_JOB_TYPES = new Set(['Full-time', 'Part-time', 'Piece Work', 'Remote', 'Internship']);
const VALID_SALARY_PERIODS = new Set(['month', 'week', 'day', 'task']);
const VALID_APP_STATUSES = new Set(['Applied', 'Viewed', 'Shortlisted', 'Rejected']);
const VALID_JOB_STATUSES = new Set(['open', 'filled']);

function parsePositiveInt(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function checkJobAntiScam(input: {
  title: string;
  description: string;
  requirements: string;
  areaAddress: string;
}): { allowed: boolean; blockedReason?: string } {
  const combined = `${input.title} ${input.description} ${input.requirements}`.toLowerCase();
  if (
    /(pay|send|deposit).*(?:fee|register|uniform|medical|processing|agent|ecocash|innbucks)/i.test(
      combined
    ) ||
    /ecocash pin|otp/i.test(combined)
  ) {
    return {
      allowed: false,
      blockedReason:
        'Blocked by anti-scam check: Jobs cannot ask applicants to pay registration, medical, uniform, or agent fees.',
    };
  }
  if (/whatsapp only|no address|earn \$?\d{4,} weekly from home/i.test(combined)) {
    return {
      allowed: false,
      blockedReason:
        'Blocked by anti-scam check: Unrealistic earnings or hidden workplace details are not allowed.',
    };
  }
  if (input.areaAddress.trim().length < 5) {
    return {
      allowed: false,
      blockedReason: 'Please include a clear suburb, street, or town workplace address.',
    };
  }
  return { allowed: true };
}

async function notifyUser(params: {
  userId: number;
  category: string;
  title: string;
  body: string;
  metadataJson?: Record<string, unknown>;
}) {
  try {
    await db.insert(notifications).values({
      userId: params.userId,
      category: params.category,
      title: params.title.slice(0, 140),
      body: params.body.slice(0, 600),
      channel: 'in_app',
      deliveryStatus: 'delivered',
      metadataJson: params.metadataJson || {},
    });
  } catch (err) {
    console.warn('Job notification skipped:', err);
  }
}

async function auditAdmin(
  adminUserId: number,
  action: string,
  targetId: string | number,
  detailsJson: Record<string, unknown>
) {
  try {
    await db.insert(adminAuditLogs).values({
      adminUserId,
      action,
      targetType: 'job',
      targetId: String(targetId),
      detailsJson,
    });
  } catch (err) {
    console.warn('Job audit log skipped:', err);
  }
}

// List open/filled jobs (hides removed jobs; flags employer ownership server-side)
jobsRouter.get('/jobs', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const cityFilter = String(req.query.city || '').trim();
    const q = String(req.query.q || '').trim().toLowerCase();
    const rows = await db
      .select()
      .from(jobs)
      .where(ne(jobs.status, 'removed'))
      .orderBy(desc(jobs.createdAt))
      .limit(100);

    const filtered = rows
      .filter((j) => (!cityFilter || cityFilter === 'All' ? true : j.city === cityFilter))
      .filter((j) => {
        if (!q) return true;
        return `${j.title} ${j.companyName} ${j.description} ${j.city}`.toLowerCase().includes(q);
      })
      .map((j) => ({
        ...j,
        postedByOwner: j.employerUserId === user.id,
      }));

    res.json({ jobs: filtered });
  } catch (err) {
    console.error('List jobs error:', err);
    res.status(500).json({ error: 'Failed to load jobs.' });
  }
});

// Post a job (employer identity derived from session; companyVerified is ALWAYS false until admin verifies)
jobsRouter.post('/jobs', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const title = String(req.body?.title || '').trim().slice(0, 140);
    const companyName = String(req.body?.companyName || '').trim().slice(0, 120);
    const rawCity = String(req.body?.city || 'Harare').trim();
    const city = VALID_CITIES.has(rawCity) ? rawCity : 'Harare';
    const areaAddress = String(req.body?.areaAddress || '').trim().slice(0, 200);
    const rawJobType = String(req.body?.jobType || 'Full-time').trim();
    const jobType = VALID_JOB_TYPES.has(rawJobType) ? rawJobType : 'Full-time';
    const salaryUsd = Number(req.body?.salaryUsd);
    const rawPeriod = String(req.body?.salaryPeriod || 'month').trim();
    const salaryPeriod = VALID_SALARY_PERIODS.has(rawPeriod) ? rawPeriod : 'month';
    const description = String(req.body?.description || '').trim().slice(0, 2000);
    const requirements = String(req.body?.requirements || '').trim().slice(0, 1000);
    const whatsappPhone = String(req.body?.whatsappPhone || '').replace(/[^\d+\s-]/g, '').slice(0, 24);
    const email = String(req.body?.email || '').trim().slice(0, 160);

    if (title.length < 3) {
      return res.status(400).json({ error: 'Job title must be at least 3 characters.' });
    }
    if (companyName.length < 2) {
      return res.status(400).json({ error: 'Company name is required.' });
    }
    if (!Number.isFinite(salaryUsd) || salaryUsd < 0 || salaryUsd > 100000) {
      return res.status(400).json({ error: 'Enter a valid salary amount in USD.' });
    }
    if (description.length < 10) {
      return res.status(400).json({ error: 'Provide a clear job description (at least 10 characters).' });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid contact email address.' });
    }

    const antiScam = checkJobAntiScam({ title, description, requirements, areaAddress });
    if (!antiScam.allowed) {
      return res.status(400).json({ error: antiScam.blockedReason });
    }

    const [created] = await db
      .insert(jobs)
      .values({
        employerUserId: user.id,
        title,
        companyName,
        companyVerified: false, // Only admins can grant verified employer status
        city,
        areaAddress,
        jobType,
        salaryUsd: Number(salaryUsd.toFixed(2)),
        salaryPeriod,
        description,
        requirements,
        whatsappPhone,
        email,
        status: 'open',
        scamFlagsCount: 0,
      })
      .returning();

    res.status(201).json({ job: { ...created, postedByOwner: true } });
  } catch (err) {
    console.error('Create job error:', err);
    res.status(500).json({ error: 'Failed to publish job.' });
  }
});

// List current user's submitted job applications
jobsRouter.get('/jobs/applications/mine', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const rows = await db
      .select({
        id: jobApplications.id,
        jobId: jobApplications.jobId,
        applicantName: jobApplications.applicantName,
        applicantPhone: jobApplications.applicantPhone,
        applicantCity: jobApplications.applicantCity,
        note: jobApplications.note,
        status: jobApplications.status,
        appliedAt: jobApplications.appliedAt,
        jobTitle: jobs.title,
        companyName: jobs.companyName,
        companyVerified: jobs.companyVerified,
        city: jobs.city,
      })
      .from(jobApplications)
      .innerJoin(jobs, eq(jobApplications.jobId, jobs.id))
      .where(eq(jobApplications.applicantUserId, user.id))
      .orderBy(desc(jobApplications.appliedAt));

    res.json({ applications: rows });
  } catch (err) {
    console.error('Load my job applications error:', err);
    res.status(500).json({ error: 'Failed to load your job applications.' });
  }
});

// Update application status — ONLY the job's employer or an admin may do this
jobsRouter.patch('/jobs/applications/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const appId = parsePositiveInt(req.params.id);
    if (!appId) return res.status(400).json({ error: 'Invalid application ID.' });

    const nextStatus = String(req.body?.status || '').trim();
    if (!VALID_APP_STATUSES.has(nextStatus)) {
      return res.status(400).json({ error: 'Invalid application status.' });
    }

    const [row] = await db
      .select({
        application: jobApplications,
        employerUserId: jobs.employerUserId,
        jobTitle: jobs.title,
        companyName: jobs.companyName,
      })
      .from(jobApplications)
      .innerJoin(jobs, eq(jobApplications.jobId, jobs.id))
      .where(eq(jobApplications.id, appId))
      .limit(1);

    if (!row) return res.status(404).json({ error: 'Application not found.' });
    if (user.role !== 'admin' && row.employerUserId !== user.id) {
      return res.status(403).json({ error: 'Only the employer who posted this job can update application status.' });
    }

    const [updated] = await db
      .update(jobApplications)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(eq(jobApplications.id, appId))
      .returning();

    await notifyUser({
      userId: row.application.applicantUserId,
      category: 'jobs',
      title: `Application ${nextStatus}`,
      body: `${row.companyName} updated your application for ${row.jobTitle} to ${nextStatus}.`,
      metadataJson: { jobId: row.application.jobId, applicationId: appId, status: nextStatus },
    });

    res.json({ application: updated });
  } catch (err) {
    console.error('Update job application status error:', err);
    res.status(500).json({ error: 'Failed to update application status.' });
  }
});

// Update job status (open/filled) — employer owner or admin only
jobsRouter.patch('/jobs/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const jobId = parsePositiveInt(req.params.id);
    if (!jobId) return res.status(400).json({ error: 'Invalid job ID.' });

    const [existing] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
    if (!existing || existing.status === 'removed') {
      return res.status(404).json({ error: 'Job not found.' });
    }
    if (user.role !== 'admin' && existing.employerUserId !== user.id) {
      return res.status(403).json({ error: 'Only the employer who posted this job can edit it.' });
    }

    const nextStatus = req.body?.status !== undefined ? String(req.body.status).trim() : existing.status;
    if (!VALID_JOB_STATUSES.has(nextStatus)) {
      return res.status(400).json({ error: 'Invalid job status. Use open or filled.' });
    }

    const [updated] = await db
      .update(jobs)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(eq(jobs.id, jobId))
      .returning();

    res.json({ job: { ...updated, postedByOwner: updated.employerUserId === user.id } });
  } catch (err) {
    console.error('Update job error:', err);
    res.status(500).json({ error: 'Failed to update job.' });
  }
});

// Report suspicious job listing (Claude M1: one report per user per job)
jobsRouter.post('/jobs/:id/flag', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const jobId = parsePositiveInt(req.params.id);
    if (!jobId) return res.status(400).json({ error: 'Invalid job ID.' });

    const reason = String(req.body?.reason || 'Suspicious listing').trim().slice(0, 300) || 'Suspicious listing';

    const outcome = await db.transaction(async (tx) => {
      const [existingJob] = await tx
        .select({ id: jobs.id, status: jobs.status })
        .from(jobs)
        .where(and(eq(jobs.id, jobId), ne(jobs.status, 'removed')))
        .limit(1);
      if (!existingJob) return { status: 404 as const, error: 'Job not found.' };

      const [existingReport] = await tx
        .select({ id: moderationReports.id })
        .from(moderationReports)
        .where(
          and(
            eq(moderationReports.reporterUserId, user.id),
            eq(moderationReports.targetType, 'job'),
            eq(moderationReports.targetId, jobId)
          )
        )
        .limit(1);
      if (existingReport) {
        return { status: 409 as const, error: 'You have already reported this job listing.' };
      }

      await tx.insert(moderationReports).values({
        reporterUserId: user.id,
        targetType: 'job',
        targetId: jobId,
        reason,
        status: 'open',
      });

      const [updated] = await tx
        .update(jobs)
        .set({
          scamFlagsCount: sql`${jobs.scamFlagsCount} + 1`,
          status: sql`CASE WHEN ${jobs.scamFlagsCount} + 1 >= 3 THEN 'flagged' ELSE ${jobs.status} END`,
          updatedAt: new Date(),
        })
        .where(and(eq(jobs.id, jobId), ne(jobs.status, 'removed')))
        .returning({ id: jobs.id, scamFlagsCount: jobs.scamFlagsCount, status: jobs.status });

      return { status: 200 as const, job: updated };
    });

    if ('error' in outcome) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    res.json({ job: outcome.job });
  } catch (err) {
    console.error('Flag job error:', err);
    res.status(500).json({ error: 'Failed to report listing.' });
  }
});

// Apply to an open job (blocks duplicate & self-applications)
jobsRouter.post('/jobs/:id/apply', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const jobId = parsePositiveInt(req.params.id);
    if (!jobId) return res.status(400).json({ error: 'Invalid job ID.' });

    const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
    if (!job || job.status !== 'open') {
      return res.status(404).json({ error: 'This job is no longer accepting applications.' });
    }
    if (job.employerUserId === user.id) {
      return res.status(400).json({ error: 'You cannot apply to your own job listing.' });
    }

    const applicantName = String(req.body?.applicantName || user.displayName || '').trim().slice(0, 100);
    const applicantPhone = String(req.body?.applicantPhone || '').replace(/[^\d+\s-]/g, '').slice(0, 24);
    const rawCity = String(req.body?.applicantCity || user.city || 'Harare').trim();
    const applicantCity = VALID_CITIES.has(rawCity) ? rawCity : 'Harare';
    const note = String(req.body?.note || '').trim().slice(0, 1000);

    if (applicantName.length < 2) {
      return res.status(400).json({ error: 'Please provide your full name.' });
    }
    if (applicantPhone.replace(/\D/g, '').length < 7) {
      return res.status(400).json({ error: 'Please provide a valid phone or WhatsApp number.' });
    }

    try {
      const [created] = await db
        .insert(jobApplications)
        .values({
          jobId,
          applicantUserId: user.id,
          applicantName,
          applicantPhone,
          applicantCity,
          note,
          status: 'Applied',
        })
        .returning();

      await notifyUser({
        userId: job.employerUserId,
        category: 'jobs',
        title: `New application: ${job.title}`,
        body: `${applicantName} from ${applicantCity} applied to your job posting.`,
        metadataJson: { jobId, applicationId: created.id },
      });

      res.status(201).json({ application: created });
    } catch (insertErr: any) {
      if (insertErr?.code === '23505' || insertErr?.cause?.code === '23505') {
        return res.status(409).json({ error: 'You have already applied to this job.' });
      }
      throw insertErr;
    }
  } catch (err) {
    console.error('Apply job error:', err);
    res.status(500).json({ error: 'Failed to submit application.' });
  }
});

// Employer (or admin) views applications for their posted job
jobsRouter.get('/jobs/:id/applications', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const jobId = parsePositiveInt(req.params.id);
    if (!jobId) return res.status(400).json({ error: 'Invalid job ID.' });

    const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
    if (!job) return res.status(404).json({ error: 'Job not found.' });
    if (user.role !== 'admin' && job.employerUserId !== user.id) {
      return res.status(403).json({ error: 'Only the employer who posted this job can view applicants.' });
    }

    const rows = await db
      .select()
      .from(jobApplications)
      .where(eq(jobApplications.jobId, jobId))
      .orderBy(desc(jobApplications.appliedAt));

    res.json({ jobId, applications: rows });
  } catch (err) {
    console.error('List job applicants error:', err);
    res.status(500).json({ error: 'Failed to load job applicants.' });
  }
});

// Admin verification / moderation for employers & jobs
jobsRouter.patch('/admin/jobs/:id/verify', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const admin = req.dbUser!;
    const jobId = parsePositiveInt(req.params.id);
    if (!jobId) return res.status(400).json({ error: 'Invalid job ID.' });

    const companyVerified = Boolean(req.body?.companyVerified);
    const rawStatus = req.body?.status !== undefined ? String(req.body.status).trim() : undefined;
    if (rawStatus !== undefined && !['open', 'filled', 'flagged', 'removed'].includes(rawStatus)) {
      return res.status(400).json({ error: 'Invalid job moderation status.' });
    }

    const [updated] = await db
      .update(jobs)
      .set({
        companyVerified,
        ...(rawStatus ? { status: rawStatus } : {}),
        updatedAt: new Date(),
      })
      .where(eq(jobs.id, jobId))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Job not found.' });

    await auditAdmin(admin.id, 'admin_verify_job', jobId, {
      companyVerified,
      status: updated.status,
    });

    await notifyUser({
      userId: updated.employerUserId,
      category: 'moderation',
      title: companyVerified ? 'Company verified on Jobs Board' : 'Job listing updated by admin',
      body: `Your job "${updated.title}" verification is now ${companyVerified ? 'verified' : 'unverified'} (status: ${updated.status}).`,
      metadataJson: { jobId, companyVerified, status: updated.status },
    });

    res.json({ job: updated });
  } catch (err) {
    console.error('Admin verify job error:', err);
    res.status(500).json({ error: 'Failed to update job verification.' });
  }
});
