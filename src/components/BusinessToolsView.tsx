import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Briefcase,
  Calculator,
  Check,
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
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { enqueueSync, getLocalWorkspace, saveLocalWorkspace } from '../lib/offlineStore.ts';
import { type RoomId, useRoleRooms } from '../lib/rooms.ts';
import { isRemoved } from '../lib/v01-scope.ts';
import {
  Input,
  ToolPanel,
} from './DesignSystem.tsx';
import {
  CategoryHeader,
  CategoryList,
  CategorySheet,
  type CategoryNavItem,
} from './CategoryNav.tsx';
import { NumberCountUp } from './MotionPrimitives.tsx';

export type BusinessSubTool =
  | 'planner'
  | 'ideas'
  | 'finance'
  | 'registration'
  | 'creative'
  | 'documents'
  | 'academy';

const TOOL_TABS: Array<CategoryNavItem<BusinessSubTool>> = [
  { id: 'planner', label: 'Business Plan', subtitle: 'Build a complete business plan', icon: Briefcase, primary: true },
  { id: 'finance', label: 'Finance', subtitle: 'Sales, expenses, budgets & invoices', icon: Calculator, primary: true },
  { id: 'documents', label: 'Documents', subtitle: 'Letters, contracts & templates', icon: FileText, primary: true },
  { id: 'ideas', label: 'Idea Lab', subtitle: 'Test and shape business ideas', icon: Lightbulb },
  { id: 'registration', label: 'Registration', subtitle: 'Track company formalization steps', icon: ClipboardCheck },
  { id: 'creative', label: 'Design Studio', subtitle: 'Visual posts and captions', icon: Palette },
  { id: 'academy', label: 'Academy', subtitle: 'Short practical business courses', icon: GraduationCap },
];

const STUDIO_TAB_ROOM: Partial<Record<BusinessSubTool, RoomId>> = {
  planner: 'business_plan',
  ideas: 'idea_lab',
  finance: 'finance',
  documents: 'documents',
  academy: 'academy',
};

const REGISTRATION_STEPS = [
  {
    key: 'nameSearch',
    title: 'Name Search (DCIP)',
    agency: 'Department of Deeds, Companies & Intellectual Property',
    summary: 'Reserve up to 4 preferred company or PBC names and receive your CV4 approval.',
  },
  {
    key: 'pbc',
    title: 'PBC / Company Incorporation',
    agency: 'Private Business Corporation (PBC) or Pvt Ltd',
    summary: 'Submit incorporation forms and obtain your Certificate of Incorporation to trade formally.',
  },
  {
    key: 'zimra',
    title: 'ZIMRA Tax Registration (BPN & ITF263)',
    agency: 'Zimbabwe Revenue Authority (ZIMRA)',
    summary: 'Register for a Business Partner Number (BPN) and Tax Clearance Certificate (ITF263).',
  },
  {
    key: 'bank',
    title: 'Business Bank & Merchant Wallet',
    agency: 'Local USD/ZiG Commercial Bank + EcoCash Merchant',
    summary: 'Open a separate SME bank account and merchant line for business cash flow.',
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
    <div className="space-y-6">
      <div className="space-y-2 px-1">
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
          Formalization Progress
        </p>
        <div className="flex items-baseline gap-2.5">
          <span className="font-mono-num text-[32px] leading-[36px] font-bold tracking-[-0.03em]" style={{ color: c.text }}>
            {completedCount} / 4
          </span>
          <span className="text-[15px]" style={{ color: c.grey }}>
            <NumberCountUp value={pct} suffix="%" /> complete
          </span>
        </div>
        <div
          className="h-1.5 rounded-full overflow-hidden max-w-sm"
          style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : '#ECEAE3' }}
        >
          <div
            style={{ width: `${pct}%`, backgroundColor: c.primary }}
            className="h-full rounded-full transition-all duration-300 ease-out"
          />
        </div>
      </div>

      <section className="space-y-4">
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
          Registration Steps
        </p>
        <div className="space-y-6">
          {REGISTRATION_STEPS.map((step) => {
            const done = Boolean(steps[step.key]);
            return (
              <div key={step.key} className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-[17px] leading-[22px] font-medium" style={{ color: c.text }}>
                      {step.title}
                    </h3>
                    <p className="text-[15px] leading-[20px] mt-0.5" style={{ color: c.grey }}>
                      {step.summary}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => toggleStep(step.key)}
                    className="shrink-0 inline-flex items-center gap-1 text-[15px] font-medium min-h-[36px] px-1 cursor-pointer disabled:opacity-50"
                    style={{ color: done ? c.primary : c.grey }}
                  >
                    {done && <Check className="w-4 h-4" />}
                    {done ? 'Done' : 'Mark done'}
                  </button>
                </div>
                <div className="space-y-1">
                  <label className="block text-[12px] font-medium" style={{ color: c.grey }}>
                    Reference number
                  </label>
                  <Input
                    type="text"
                    placeholder="CV4, PBC, BPN, or account"
                    value={docRefs[step.key] || ''}
                    onChange={(e) => updateDocRef(step.key, e.target.value)}
                    className="font-mono-num"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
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
  const navigate = useNavigate();
  const { isActive: isRoomActive } = useRoleRooms();
  const validTools: BusinessSubTool[] = [
    'planner',
    'ideas',
    'finance',
    'registration',
    'creative',
    'documents',
    'academy',
  ];
  const resolveToolFromUrl = (): BusinessSubTool | null => {
    const search = location.search || (typeof window !== 'undefined' ? window.location.search : '');
    const t = new URLSearchParams(search).get('tool');
    if (!t) return null;
    if (t === 'reel-factory' && isRemoved('reelFactoryAiGeneration')) return null;
    if (validTools.includes(t as BusinessSubTool)) return t as BusinessSubTool;
    return null;
  };
  const [activeTool, setActiveTool] = useState<BusinessSubTool | null>(() => resolveToolFromUrl());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [planPrefill, setPlanPrefill] = useState<any>(undefined);

  useEffect(() => {
    setActiveTool(resolveToolFromUrl());
  }, [initialTool, location.search]);

  const visibleToolTabs = TOOL_TABS.filter((tab) => {
    const room = STUDIO_TAB_ROOM[tab.id];
    if (!room) return true;
    return isRoomActive(room) || isRoomActive('business_studios');
  });

  const landingTools = visibleToolTabs.filter((tab) => tab.primary).slice(0, 3);
  const fallbackLandingTools = landingTools.length > 0 ? landingTools : visibleToolTabs.slice(0, 3);

  const handleSelectTool = (toolId: BusinessSubTool) => {
    setActiveTool(toolId);
    navigate(`/studios?tool=${toolId}`, { replace: true });
  };

  if (priceCalculatorOnly) {
    return (
      <div className="space-y-4">
        <CategoryHeader
          subdivision="studios"
          title="Price Calculator"
          subtitle="Calculate USD and ZiG margins including fees."
          onOpenSwitcher={() => setSheetOpen(true)}
          switcherAriaLabel="Switch studio feature"
        />
        <FinanceTool calculatorOnly />
        <CategorySheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title="Business Studios"
          items={visibleToolTabs}
          activeId="finance"
          onSelect={handleSelectTool}
        />
      </div>
    );
  }

  const currentTabItem = activeTool ? visibleToolTabs.find((t) => t.id === activeTool) : undefined;

  return (
    <div className="space-y-4">
      <CategoryHeader
        subdivision="studios"
        title={currentTabItem ? currentTabItem.label : 'Business Studios'}
        onOpenSwitcher={() => setSheetOpen(true)}
        switcherAriaLabel="Switch studio feature"
      />

      {!activeTool ? (
        <CategoryList items={fallbackLandingTools} onSelect={handleSelectTool} />
      ) : (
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
                handleSelectTool('planner');
              }}
            />
          )}
          {activeTool === 'finance' && <FinanceTool />}
          {activeTool === 'registration' && <BusinessRegistrationTracker />}
          {activeTool === 'creative' && <CreativeStudioTool />}
          {activeTool === 'documents' && <DocumentGeneratorTool />}
          {activeTool === 'academy' && <AcademyTool />}
        </ToolPanel>
      )}

      <CategorySheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Business Studios"
        items={visibleToolTabs}
        activeId={activeTool}
        onSelect={handleSelectTool}
      />
    </div>
  );
};
