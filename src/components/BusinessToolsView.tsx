import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Briefcase,
  Calculator,
  CheckCircle2,
  Clapperboard,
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
import { ReelFactoryTool } from './tools/ReelFactoryTool.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { enqueueSync, getLocalWorkspace, saveLocalWorkspace } from '../lib/offlineStore.ts';
import { type RoomId, useRoleRooms } from '../lib/rooms.ts';
import {
  Card,
  GhostButton,
  Input,
  ScreenHeader,
  ToolChipItem,
  ToolChips,
  ToolPanel,
} from './DesignSystem.tsx';
import { NumberCountUp, ScrollReveal } from './MotionPrimitives.tsx';

export type BusinessSubTool =
  | 'planner'
  | 'ideas'
  | 'finance'
  | 'registration'
  | 'creative'
  | 'reel-factory'
  | 'documents'
  | 'academy';

const TOOL_TABS: Array<ToolChipItem<BusinessSubTool>> = [
  { id: 'planner', label: 'Business Plan', icon: Briefcase },
  { id: 'ideas', label: 'Idea Lab', icon: Lightbulb },
  { id: 'finance', label: 'Finance', icon: Calculator },
  { id: 'registration', label: 'Registration', icon: ClipboardCheck },
  { id: 'creative', label: 'Design Studio', icon: Palette },
  { id: 'reel-factory', label: 'Reel Factory', icon: Clapperboard },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'academy', label: 'Academy', icon: GraduationCap },
];

const STUDIO_TAB_ROOM: Partial<Record<BusinessSubTool, RoomId>> = {
  planner: 'business_plan',
  ideas: 'idea_lab',
  finance: 'finance',
  'reel-factory': 'reel_factory',
  documents: 'documents',
  academy: 'academy',
};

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
    summary: 'Open a separate SME bank account and merchant line to keep personal and business cash separate.',
  },
] as const;

const BusinessRegistrationTracker: React.FC = () => {
  const { profile, refreshWorkspace, notify } = useAuth();
  const { theme: c, isDark } = useTheme();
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
      notify(next[key] ? 'Registration milestone saved.' : 'Milestone unchecked.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        enqueueSync('PATCH', '/api/me', { registrationSteps: next });
        await refreshWorkspace();
        notify(next[key] ? 'Milestone saved locally.' : 'Milestone unchecked locally.', 'success');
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
    <div className="space-y-3">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[12px] font-medium" style={{ color: c.primary }}>
              Zimbabwe formalization guide
            </p>
            <h2 className="text-[16px] font-semibold mt-0.5" style={{ color: c.text }}>
              Business Registration Tracker
            </h2>
          </div>
          <span className="font-mono-num text-[18px] font-semibold" style={{ color: c.primary }}>
            {completedCount} / 4 (<NumberCountUp value={pct} suffix="%" />)
          </span>
        </div>
        <div
          className="h-2 rounded-full overflow-hidden"
          style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : '#ECEAE3' }}
        >
          <div
            style={{ width: `${pct}%`, backgroundColor: c.primary }}
            className="h-full rounded-full transition-all duration-300 ease-out"
          />
        </div>
        <p className="text-[13px]" style={{ color: c.grey }}>
          Track each step from DCIP Name Search through PBC, ZIMRA BPN, and SME bank account setup.
        </p>
      </Card>

      <ScrollReveal>
        <div className="grid md:grid-cols-2 gap-3.5">
        {REGISTRATION_STEPS.map((step) => {
          const done = Boolean(steps[step.key]);
          return (
            <Card
              key={step.key}
              className="space-y-3"
              style={done ? { borderColor: c.primary } : undefined}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[12px] font-medium" style={{ color: c.primary }}>
                    {step.agency}
                  </p>
                  <h3 className="text-[16px] font-semibold mt-0.5" style={{ color: c.text }}>
                    {step.title}
                  </h3>
                </div>
                <GhostButton
                  compact
                  disabled={saving}
                  onClick={() => toggleStep(step.key)}
                  style={
                    done
                      ? { backgroundColor: c.primary, color: c.onPrimary, borderColor: c.primary }
                      : undefined
                  }
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {done ? 'Done' : 'Mark Done'}
                </GhostButton>
              </div>
              <p className="text-[14px] leading-relaxed" style={{ color: c.grey }}>
                {step.summary}
              </p>
              <div>
                <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>
                  Reference number (CV4, PBC, BPN, or Account)
                </label>
                <Input
                  type="text"
                  placeholder="Enter reference or certificate number"
                  value={docRefs[step.key] || ''}
                  onChange={(e) => updateDocRef(step.key, e.target.value)}
                  className="font-mono-num"
                />
              </div>
            </Card>
          );
        })}
        </div>
      </ScrollReveal>
    </div>
  );
};

export const BusinessToolsView: React.FC<{
  initialTool?: BusinessSubTool;
  priceCalculatorOnly?: boolean;
}> = ({
  initialTool = 'planner',
  priceCalculatorOnly = false,
}) => {
  const location = useLocation();
  const { isActive: isRoomActive } = useRoleRooms();
  const resolveTool = (): BusinessSubTool => {
    const search = location.search || (typeof window !== 'undefined' ? window.location.search : '');
    const t = new URLSearchParams(search).get('tool');
    const valid: BusinessSubTool[] = [
      'planner',
      'ideas',
      'finance',
      'registration',
      'creative',
      'reel-factory',
      'documents',
      'academy',
    ];
    if (t && valid.includes(t as BusinessSubTool)) return t as BusinessSubTool;
    return initialTool;
  };
  const [activeTool, setActiveTool] = useState<BusinessSubTool>(() => resolveTool());
  const [planPrefill, setPlanPrefill] = useState<any>(undefined);

  useEffect(() => {
    setActiveTool(resolveTool());
  }, [initialTool, location.search]);

  if (priceCalculatorOnly) {
    return (
      <div className="space-y-4">
        <ScreenHeader
          title="Price Calculator"
          subtitle="Calculate USD and ZiG margins including fees."
          subdivision="studios"
        />
        <FinanceTool calculatorOnly />
      </div>
    );
  }

  const visibleToolTabs = TOOL_TABS.filter((tab) => {
    const room = STUDIO_TAB_ROOM[tab.id];
    if (!room) return true;
    return isRoomActive(room) || isRoomActive('business_studios');
  });

  return (
    <div className="space-y-4">
      <ScreenHeader
        title="Business Studios"
        subtitle="Plans, finance, registration, design, documents, and courses."
        subdivision="studios"
      />

      {visibleToolTabs.length > 1 && (
        <ToolChips
          items={visibleToolTabs}
          value={activeTool}
          onChange={setActiveTool}
          ariaLabel="Business studios tools"
        />
      )}

      <ToolPanel panelKey={activeTool}>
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
        {activeTool === 'reel-factory' && <ReelFactoryTool />}
        {activeTool === 'documents' && <DocumentGeneratorTool />}
        {activeTool === 'academy' && <AcademyTool />}
      </ToolPanel>
    </div>
  );
};
