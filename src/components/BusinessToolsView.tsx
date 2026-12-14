import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Lightbulb,
  Palette,
} from 'lucide-react';
import { BusinessIdeaLab, BusinessPlanGenerator } from './tools/PlanAndIdeaTools.tsx';
import { FinanceTool } from './tools/FinanceTool.tsx';
import { CreativeStudioTool, DocumentGeneratorTool } from './tools/CreativeAndDocTools.tsx';
import { AcademyTool } from './tools/AcademyTool.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { enqueueSync, getLocalWorkspace, saveLocalWorkspace } from '../lib/offlineStore.ts';

export type BusinessSubTool =
  | 'planner'
  | 'ideas'
  | 'finance'
  | 'registration'
  | 'creative'
  | 'documents'
  | 'academy';

const TOOL_TABS: Array<{ id: BusinessSubTool; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'planner', label: 'Business Plan', icon: Briefcase },
  { id: 'ideas', label: 'Idea Lab', icon: Lightbulb },
  { id: 'finance', label: 'Finance & Invoices', icon: Calculator },
  { id: 'registration', label: 'Zim Registration', icon: ClipboardCheck },
  { id: 'creative', label: 'Design Studio', icon: Palette },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'academy', label: 'Academy', icon: GraduationCap },
];

const REGISTRATION_STEPS = [
  {
    key: 'nameSearch',
    stepNumber: 1,
    title: '1. Name Search (DCIP)',
    agency: 'Department of Deeds, Companies & Intellectual Property',
    summary: 'Reserve up to 4 preferred company or PBC names and receive your CV4 / Name Reservation approval.',
  },
  {
    key: 'pbc',
    stepNumber: 2,
    title: '2. PBC / Company Incorporation',
    agency: 'Private Business Corporation (PBC) or Pvt Ltd',
    summary: 'Submit incorporation forms and obtain your Certificate of Incorporation to trade formally.',
  },
  {
    key: 'zimra',
    stepNumber: 3,
    title: '3. ZIMRA Tax Registration (BPN & ITF263)',
    agency: 'Zimbabwe Revenue Authority (ZIMRA)',
    summary: 'Register for a Business Partner Number (BPN) and Tax Clearance Certificate (ITF263) for corporate tenders.',
  },
  {
    key: 'bank',
    stepNumber: 4,
    title: '4. Business Bank & Merchant Wallet',
    agency: 'Local USD/ZiG Commercial Bank + EcoCash Merchant',
    summary: 'Open a separate SME bank account + EcoCash/InnBucks merchant line to keep personal cash separate.',
  },
] as const;

const BusinessRegistrationTracker: React.FC = () => {
  const { profile, refreshWorkspace, notify } = useAuth();
  const [steps, setSteps] = useState<Record<string, boolean>>({
    nameSearch: Boolean(profile?.registrationSteps?.nameSearch),
    pbc: Boolean(profile?.registrationSteps?.pbc),
    zimra: Boolean(profile?.registrationSteps?.zimra),
    bank: Boolean(profile?.registrationSteps?.bank),
  });
  const [docRefs, setDocRefs] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('vusani_registration_doc_refs');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile?.registrationSteps) {
      setSteps({
        nameSearch: Boolean(profile.registrationSteps.nameSearch),
        pbc: Boolean(profile.registrationSteps.pbc),
        zimra: Boolean(profile.registrationSteps.zimra),
        bank: Boolean(profile.registrationSteps.bank),
      });
    }
  }, [profile?.registrationSteps]);

  const completedCount = REGISTRATION_STEPS.filter((s) => steps[s.key]).length;
  const pct = Math.round((completedCount / REGISTRATION_STEPS.length) * 100);

  const toggleStep = async (key: string) => {
    const next = { ...steps, [key]: !steps[key] };
    setSteps(next);
    setSaving(true);
    const ws = getLocalWorkspace();
    if (ws.user) {
      saveLocalWorkspace({ ...ws, user: { ...ws.user, registrationSteps: next } });
    }
    try {
      await apiFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ registrationSteps: next }),
      });
      await refreshWorkspace();
      notify(next[key] ? 'Registration milestone saved!' : 'Milestone unchecked.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        enqueueSync('PATCH', '/api/me', { registrationSteps: next });
        await refreshWorkspace();
        notify(next[key] ? 'Milestone saved locally!' : 'Milestone unchecked locally.', 'success');
      } else {
        notify(err.message || 'Could not save registration progress.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const updateDocRef = (key: string, val: string) => {
    const next = { ...docRefs, [key]: val };
    setDocRefs(next);
    try {
      localStorage.setItem('vusani_registration_doc_refs', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-[#092A1A] text-white border border-[#0F5F2F] p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-[#B7F36B]">Zimbabwe Step-by-Step Formalization Guide</p>
            <h2 className="font-display text-2xl font-bold mt-1">Business Registration Tracker</h2>
          </div>
          <span className="font-mono-num text-xl font-bold text-[#B7F36B]">
            {completedCount} / 4 Steps ({pct}%)
          </span>
        </div>
        <div className="h-3 rounded-full bg-white/15 overflow-hidden">
          <div style={{ width: `${pct}%` }} className="h-full bg-[#B7F36B] transition-all" />
        </div>
        <p className="text-xs text-white/75">
          Track each formalization step from DCIP Name Search through PBC, ZIMRA BPN, and SME Bank Account setup.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {REGISTRATION_STEPS.map((step) => {
          const done = Boolean(steps[step.key]);
          return (
            <div
              key={step.key}
              className={`rounded-2xl border p-5 space-y-3 bg-white dark:bg-[#171C19] ${
                done ? 'border-[#0F5F2F]' : 'border-black/10 dark:border-white/10'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">{step.agency}</p>
                  <h3 className="font-display text-base font-bold mt-0.5">{step.title}</h3>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => toggleStep(step.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 ${
                    done
                      ? 'bg-[#0F5F2F] text-white'
                      : 'border border-black/15 dark:border-white/15 hover:bg-black/5'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {done ? 'Completed' : 'Mark Done'}
                </button>
              </div>
              <p className="text-xs text-[#171C19]/75 dark:text-[#F7F7F0]/75 leading-relaxed">{step.summary}</p>
              <div>
                <label className="text-[11px] text-[#171C19]/60 dark:text-[#F7F7F0]/60">
                  Saved Document / Reference Number (e.g. CV4 #, PBC #, BPN, Account #)
                </label>
                <input
                  type="text"
                  placeholder="Enter reference or certificate number..."
                  value={docRefs[step.key] || ''}
                  onChange={(e) => updateDocRef(step.key, e.target.value)}
                  className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs font-mono-num"
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const BusinessToolsView: React.FC<{ initialTool?: BusinessSubTool }> = ({
  initialTool = 'planner',
}) => {
  const [activeTool, setActiveTool] = useState<BusinessSubTool>(initialTool);
  const [planPrefill, setPlanPrefill] = useState<any>(undefined);

  useEffect(() => {
    setActiveTool(initialTool);
  }, [initialTool]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-black/10 dark:border-white/10 pb-4">
        {TOOL_TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTool === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTool(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#092A1A] text-[#B7F36B]'
                  : 'bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {activeTool === 'planner' && <BusinessPlanGenerator prefill={planPrefill} />}
      {activeTool === 'ideas' && (
        <BusinessIdeaLab
          onTurnIntoPlan={(idea) => {
            setPlanPrefill({
              businessName: idea.title,
              industry: idea.industry,
              location: idea.location,
              description: idea.description,
              targetMarket: idea.targetMarket,
              availableCapital: idea.estimatedCost,
            });
            setActiveTool('planner');
          }}
        />
      )}
      {activeTool === 'finance' && <FinanceTool />}
      {activeTool === 'registration' && <BusinessRegistrationTracker />}
      {activeTool === 'creative' && <CreativeStudioTool />}
      {activeTool === 'documents' && <DocumentGeneratorTool />}
      {activeTool === 'academy' && <AcademyTool />}
    </div>
  );
};
