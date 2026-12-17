import { readJson, writeJson } from './offlineStore.ts';

export const JOBS_KEY = 'vusani_jobs';
export const JOB_PROFILE_KEY = 'vusani_job_profile';
export const JOB_APPS_KEY = 'vusani_job_applications';

export type JobCity = 'Harare' | 'Bulawayo' | 'Mutare' | 'Gweru' | 'Masvingo' | 'Chitungwiza' | 'Remote';
export type JobType = 'Full-time' | 'Part-time' | 'Piece Work' | 'Remote' | 'Internship';

export interface VusaniJob {
  id: string;
  title: string;
  companyName: string;
  companyVerified: boolean;
  city: JobCity;
  areaAddress: string;
  jobType: JobType;
  salaryUsd: number;
  salaryPeriod: 'month' | 'week' | 'day' | 'task';
  description: string;
  requirements: string;
  whatsappPhone: string;
  email: string;
  status: 'open' | 'filled';
  scamFlagsCount: number;
  postedByOwner: boolean;
  createdAt: string;
}

export interface JobSeekerProfile {
  fullName: string;
  phone: string;
  city: JobCity;
  skills: string;
  experience: string;
  photoDataUrl?: string;
}

export interface JobApplication {
  id: string;
  jobId: string;
  jobTitle: string;
  companyName: string;
  applicantName: string;
  applicantPhone: string;
  applicantCity: string;
  note: string;
  status: 'Applied' | 'Viewed' | 'Shortlisted' | 'Rejected';
  appliedAt: string;
}

export const ZIM_CITIES: JobCity[] = ['Harare', 'Bulawayo', 'Mutare', 'Gweru', 'Masvingo', 'Chitungwiza', 'Remote'];
export const JOB_TYPES: JobType[] = ['Full-time', 'Part-time', 'Piece Work', 'Remote', 'Internship'];

const SEED_JOBS: VusaniJob[] = [
  {
    id: 'job-1',
    title: 'Shop Cashier & WhatsApp Orders Assistant',
    companyName: 'GreenHarvest Fresh Mart',
    companyVerified: true,
    city: 'Harare',
    areaAddress: 'Samora Machel Ave, CBD Harare',
    jobType: 'Full-time',
    salaryUsd: 260,
    salaryPeriod: 'month',
    description: 'Manage daily till, EcoCash/USD sales reconciliation, and pack WhatsApp customer orders.',
    requirements: 'Basic maths, polite customer care, honest, Grade 12 / O-Levels.',
    whatsappPhone: '+263771000248',
    email: 'hr@greenharvest.co.zw',
    status: 'open',
    scamFlagsCount: 0,
    postedByOwner: false,
    createdAt: new Date(Date.now() - 86400000).toISOString(),
  },
  {
    id: 'job-2',
    title: 'Weekend Delivery Rider (Own Bicycle or Motorbike)',
    companyName: 'Byo QuickDrop Logistics',
    companyVerified: true,
    city: 'Bulawayo',
    areaAddress: '8th Ave & Fife St, Bulawayo',
    jobType: 'Part-time',
    salaryUsd: 45,
    salaryPeriod: 'week',
    description: 'Deliver sealed food and grocery parcels across Bulawayo suburbs Fri–Sun.',
    requirements: 'Smartphone with WhatsApp, reliable rider, Bulawayo routes knowledge.',
    whatsappPhone: '+263772334455',
    email: 'dispatch@byoquick.co.zw',
    status: 'open',
    scamFlagsCount: 0,
    postedByOwner: false,
    createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
  },
  {
    id: 'job-3',
    title: 'Hair Stylist & Knotless Braider (Commission + Base)',
    companyName: 'CrownGlow Hair Studio',
    companyVerified: false,
    city: 'Gweru',
    areaAddress: 'Robert Mugabe Way, Gweru',
    jobType: 'Full-time',
    salaryUsd: 220,
    salaryPeriod: 'month',
    description: 'Join a busy 4-chair CBD salon serving students and professionals.',
    requirements: 'Neat knotless braids, wig installation, punctual.',
    whatsappPhone: '+263782216626',
    email: 'crownglow@mail.zw',
    status: 'open',
    scamFlagsCount: 0,
    postedByOwner: false,
    createdAt: new Date(Date.now() - 3 * 86400000).toISOString(),
  },
  {
    id: 'job-4',
    title: 'Remote Social Media & Customer Support Intern',
    companyName: 'Vusani Youth Movement Digital',
    companyVerified: true,
    city: 'Remote',
    areaAddress: 'Work from home (Zimbabwe)',
    jobType: 'Internship',
    salaryUsd: 150,
    salaryPeriod: 'month',
    description: 'Help small Zimbabwean entrepreneurs design WhatsApp flyers and reply to buyer questions.',
    requirements: 'Good English/Shona or Ndebele, Canva or Vusani Design Studio skills.',
    whatsappPhone: '+263775839686',
    email: 'Vusaniyouthmovement@gmail.com',
    status: 'open',
    scamFlagsCount: 0,
    postedByOwner: false,
    createdAt: new Date(Date.now() - 4 * 86400000).toISOString(),
  },
];

export function getJobs(): VusaniJob[] {
  const saved = readJson<VusaniJob[] | null>(JOBS_KEY, null);
  if (Array.isArray(saved) && saved.length > 0) return saved;
  writeJson(JOBS_KEY, SEED_JOBS);
  return SEED_JOBS;
}

export function saveJobs(jobs: VusaniJob[]): VusaniJob[] {
  writeJson(JOBS_KEY, jobs);
  return jobs;
}

export function validateJobPostAgainstScams(input: {
  title: string;
  description: string;
  requirements: string;
  areaAddress: string;
  salaryUsd: number;
}): { allowed: boolean; warnings: string[]; blockedReason?: string } {
  const combined = `${input.title} ${input.description} ${input.requirements}`.toLowerCase();
  const warnings: string[] = [];

  if (/(pay|send|deposit).*(?:fee|register|uniform|medical|processing|agent|ecocash|innbucks)/i.test(combined) || /ecocash pin|otp/i.test(combined)) {
    return {
      allowed: false,
      warnings: [],
      blockedReason:
        'Blocked by Vusani Anti-Scam Shield: Jobs cannot ask applicants to pay registration, medical, uniform, or agent fees.',
    };
  }
  if (/whatsapp only|no address|earn \$?\d{4,} weekly from home/i.test(combined)) {
    return {
      allowed: false,
      warnings: [],
      blockedReason:
        'Blocked by Vusani Anti-Scam Shield: Unrealistic earnings or hidden workplace details are not allowed.',
    };
  }

  if (input.salaryUsd > 2500) {
    warnings.push('High salary flagged for manual clarity — please ensure real job duties are clear.');
  }
  if (!input.areaAddress || input.areaAddress.trim().length < 5) {
    warnings.push('Please include a clear suburb, street, or town address so seekers know where the workplace is.');
  }

  return { allowed: true, warnings };
}

export function checkSingleJobAuthenticity(job: VusaniJob): {
  status: 'safe' | 'caution' | 'danger';
  reasons: string[];
} {
  const text = `${job.title} ${job.description} ${job.requirements}`.toLowerCase();
  const reasons: string[] = [];
  if (/(pay|fee|uniform|medical|deposit).*\$?\d+/i.test(text) || job.scamFlagsCount >= 2) {
    reasons.push('Contains fee request or multiple user scam reports.');
    return { status: 'danger', reasons };
  }
  if (!job.companyVerified) {
    reasons.push('Company badge is not verified yet — confirm interview address before travelling.');
  } else {
    reasons.push('Verified company on Vusani with real address & free application.');
  }
  if (job.areaAddress && job.areaAddress.length >= 6) {
    reasons.push(`Physical/work location listed: ${job.areaAddress}.`);
  }
  return { status: job.companyVerified ? 'safe' : 'caution', reasons };
}

export function getJobSeekerProfile(): JobSeekerProfile {
  return readJson<JobSeekerProfile>(JOB_PROFILE_KEY, {
    fullName: '',
    phone: '',
    city: 'Harare',
    skills: '',
    experience: '',
  });
}

export function saveJobSeekerProfile(p: JobSeekerProfile): JobSeekerProfile {
  writeJson(JOB_PROFILE_KEY, p);
  return p;
}

export function getJobApplications(): JobApplication[] {
  const list = readJson<JobApplication[]>(JOB_APPS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function applyToJob(job: VusaniJob, seeker: JobSeekerProfile, note: string): JobApplication[] {
  const created: JobApplication = {
    id: `app-${Date.now()}`,
    jobId: job.id,
    jobTitle: job.title,
    companyName: job.companyName,
    applicantName: seeker.fullName || 'Vusani Applicant',
    applicantPhone: seeker.phone || '+26377',
    applicantCity: seeker.city || 'Harare',
    note: note.trim() || `Skills: ${seeker.skills}`,
    status: 'Applied',
    appliedAt: new Date().toISOString(),
  };
  const next = [created, ...getJobApplications()];
  writeJson(JOB_APPS_KEY, next);
  return next;
}

export function updateApplicationStatus(appId: string, status: JobApplication['status']): JobApplication[] {
  const next = getJobApplications().map((a) => (a.id === appId ? { ...a, status } : a));
  writeJson(JOB_APPS_KEY, next);
  return next;
}
