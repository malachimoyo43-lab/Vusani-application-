import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Download, FileText, Lightbulb, MessageCircle, Save, Trash2, WifiOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../../lib/api.ts';
import { exportDocxDocument, exportTextPDF } from '../../lib/export.ts';
import { useOnlineStatus } from '../../hooks/usePWA.tsx';
import {
  STORAGE_KEYS,
  awardLocalXp,
  enqueueSync,
  generateOfflineBusinessIdeas,
  generateOfflineBusinessPlan,
  readJson,
  writeJson,
} from '../../lib/offlineStore.ts';
import { shareBusinessPlan } from '../../lib/whatsapp.ts';
import { spendAiCredits } from '../../lib/aiCredits.ts';
import { recordVentureInMemory } from '../../lib/assistantMemory.ts';

interface PlanSections {
  executiveSummary: string;
  businessDescription: string;
  productsServices: string;
  marketResearch: string;
  targetCustomers: string;
  competitorAnalysis: string;
  marketingStrategy: string;
  operationsPlan: string;
  managementStructure: string;
  financialProjections: string;
  startupBudget: string;
  riskAnalysis: string;
  growthStrategy: string;
}

interface BusinessPlanRecord {
  id: number;
  businessName: string;
  industry: string;
  location: string;
  currency: string;
  availableCapital: string;
  targetMarket: string;
  objectives: string;
  sections: PlanSections;
  updatedAt: string;
}

interface BusinessIdeaRecord {
  id: number;
  title: string;
  capitalTier: string;
  industry: string;
  location: string;
  estimatedCost: string;
  targetMarket: string;
  revenueModel: string;
  monetisation: string;
  description: string;
}

const SECTION_LABELS: Array<{ key: keyof PlanSections; title: string }> = [
  { key: 'executiveSummary', title: 'Executive Summary' },
  { key: 'businessDescription', title: 'Business Description' },
  { key: 'productsServices', title: 'Products and Services' },
  { key: 'marketResearch', title: 'Market Research' },
  { key: 'targetCustomers', title: 'Target Customers' },
  { key: 'competitorAnalysis', title: 'Competitor Analysis' },
  { key: 'marketingStrategy', title: 'Marketing Strategy' },
  { key: 'operationsPlan', title: 'Operations Plan' },
  { key: 'managementStructure', title: 'Management Structure' },
  { key: 'financialProjections', title: 'Financial Projections' },
  { key: 'startupBudget', title: 'Startup Budget' },
  { key: 'riskAnalysis', title: 'Risk Analysis' },
  { key: 'growthStrategy', title: 'Growth Strategy' },
];

const ZIM_BUSINESS_TEMPLATES = [
  {
    label: 'Food Stall',
    businessName: 'Mbare Fresh Sadza & Grill Stall',
    industry: 'Food & Street Catering',
    location: 'Harare, Zimbabwe',
    currency: 'USD',
    availableCapital: '$250 USD (or ZiG 6,750)',
    targetMarket: 'CBD commuters, market traders & nearby offices',
    description: 'High-turnover daily lunch sadza, beef stew, and grilled chicken packs priced in USD ($2.50) and ZiG equivalent with EcoCash acceptance.',
  },
  {
    label: 'Salon in CBD',
    businessName: 'Crown & Silk Harare CBD Studio',
    industry: 'Beauty & Personal Care',
    location: 'Harare CBD, Zimbabwe',
    currency: 'USD',
    availableCapital: '$650 USD (or ZiG 17,550)',
    targetMarket: 'Young professionals, university students & bridal bookings',
    description: 'Braiding, locs maintenance, barbering, and nail care chair rental inside Harare CBD accepting EcoCash, InnBucks, USD & ZiG.',
  },
  {
    label: 'Mukuru Agent',
    businessName: 'Chitungwiza Remittance & Airtime Booth',
    industry: 'Fintech & Agency Banking',
    location: 'Chitungwiza, Zimbabwe',
    currency: 'USD',
    availableCapital: '$1,200 USD (float + booth)',
    targetMarket: 'Diaspora remittance families, EcoCash & ZESA token buyers',
    description: 'Authorized Mukuru / EcoCash / InnBucks cash-in/cash-out agency booth combined with ZESA electricity tokens and airtime.',
  },
  {
    label: 'Baobab Export',
    businessName: 'Chimanimani Baobab & Moringa Co.',
    industry: 'Agribusiness & Export',
    location: 'Mutare, Zimbabwe',
    currency: 'USD',
    availableCapital: '$1,500 USD (or ZiG 40,500)',
    targetMarket: 'Harare health stores, South African & UK organic buyers',
    description: 'Ethically sourced baobab powder, cold-pressed baobab oil, and moringa capsules packaged for regional and export wholesale.',
  },
  {
    label: 'Chicken / Eggs',
    businessName: 'Highfield Roadrunner & Broiler Poultry',
    industry: 'Poultry Farming',
    location: 'Harare, Zimbabwe',
    currency: 'USD',
    availableCapital: '$450 USD (100 chicks + feed)',
    targetMarket: 'Neighborhood households, tuckshops & wedding caterers',
    description: '6-week broiler batch rotation plus layer egg crates sold direct via WhatsApp neighborhood groups in USD and ZiG.',
  },
  {
    label: 'Clothing Thrift',
    businessName: 'Avondale Curated Thrift & Vintage Bale',
    industry: 'Fashion Retail',
    location: 'Bulawayo / Harare, Zimbabwe',
    currency: 'USD',
    availableCapital: '$300 USD (or ZiG 8,100)',
    targetMarket: 'Gen-Z shoppers, college campuses & Instagram/WhatsApp buyers',
    description: 'Washed, ironed, and styled Grade-A thrift jackets, denim, and sneakers marketed via WhatsApp Status and Vusani Marketplace.',
  },
];

export const BusinessPlanGenerator: React.FC<{
  prefill?: Partial<{ businessName: string; industry: string; location: string; description: string; targetMarket: string; availableCapital: string }>;
}> = ({ prefill }) => {
  const { activeBusiness, notify, refreshWorkspace } = useAuth();
  const isOnline = useOnlineStatus();
  const [plans, setPlans] = useState<BusinessPlanRecord[]>(() =>
    readJson<BusinessPlanRecord[]>(STORAGE_KEYS.PLANS, [])
  );
  const [selectedPlan, setSelectedPlan] = useState<BusinessPlanRecord | null>(() => {
    const cached = readJson<BusinessPlanRecord[]>(STORAGE_KEYS.PLANS, []);
    return cached[0] || null;
  });
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    businessName: prefill?.businessName || activeBusiness?.name || '',
    industry: prefill?.industry || activeBusiness?.industry || '',
    location: prefill?.location || activeBusiness?.location || 'Harare, Zimbabwe',
    currency: activeBusiness?.currency || 'USD',
    description: prefill?.description || activeBusiness?.description || '',
    targetMarket: prefill?.targetMarket || activeBusiness?.targetMarket || '',
    availableCapital: prefill?.availableCapital || '500',
    objectives: 'Achieve profitability within 6 months and build recurring local distribution.',
  });

  useEffect(() => {
    if (prefill?.businessName) {
      setForm((prev) => ({
        ...prev,
        businessName: prefill.businessName || prev.businessName,
        industry: prefill.industry || prev.industry,
        location: prefill.location || prev.location,
        description: prefill.description || prev.description,
        targetMarket: prefill.targetMarket || prev.targetMarket,
        availableCapital: prefill.availableCapital || prev.availableCapital,
      }));
    }
  }, [prefill]);

  const loadPlans = useCallback(async () => {
    const localPlans = readJson<BusinessPlanRecord[]>(STORAGE_KEYS.PLANS, []);
    try {
      const data = await apiFetch<{ plans: BusinessPlanRecord[] }>('/api/business-plans');
      const safePlans = Array.isArray(data?.plans) ? data.plans : [];
      const offlineOnly = localPlans.filter((p) => p.id < 0);
      const merged = [...offlineOnly, ...safePlans];
      setPlans(merged);
      writeJson(STORAGE_KEYS.PLANS, merged);
      if (merged.length > 0 && !selectedPlan) {
        setSelectedPlan(merged[0]);
      }
    } catch (err: any) {
      setPlans(localPlans);
      if (localPlans.length > 0 && !selectedPlan) setSelectedPlan(localPlans[0]);
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load saved plans.', 'error');
      }
    }
  }, [notify, selectedPlan]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    const payload = { ...form, businessId: activeBusiness?.id };
    try {
      const res = await apiFetch<{ plan: BusinessPlanRecord }>('/api/business-plans/generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSelectedPlan(res.plan);
      spendAiCredits(100, `Business Plan: ${form.businessName}`);
      recordVentureInMemory(form.businessName, form.industry, 'Planned');
      await loadPlans();
      await refreshWorkspace();
      notify('13-section business plan generated and saved (+150 XP).', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const offlinePlan = generateOfflineBusinessPlan(form) as BusinessPlanRecord;
        const nextPlans = [offlinePlan, ...readJson<BusinessPlanRecord[]>(STORAGE_KEYS.PLANS, [])];
        writeJson(STORAGE_KEYS.PLANS, nextPlans);
        setPlans(nextPlans);
        setSelectedPlan(offlinePlan);
        spendAiCredits(100, `Business Plan: ${form.businessName}`);
        recordVentureInMemory(form.businessName, form.industry, 'Planned');
        awardLocalXp(150, {
          key: 'first_plan_offline',
          title: 'Venture Architect',
          description: 'Generated a 13-section Business Plan.',
        });
        enqueueSync('POST', '/api/business-plans/generate', payload);
        await refreshWorkspace();
        notify('13-section business plan drafted & saved locally (+150 XP) — will sync when online.', 'info');
      } else {
        notify(err.message || 'Failed to generate business plan.', 'error');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveEdits = async () => {
    if (!selectedPlan) return;
    setSaving(true);
    const updatedList = (plans ?? []).map((p) => (p.id === selectedPlan.id ? selectedPlan : p));
    writeJson(STORAGE_KEYS.PLANS, updatedList);
    setPlans(updatedList);

    if (!navigator.onLine || selectedPlan.id < 0) {
      if (selectedPlan.id > 0) {
        enqueueSync('PATCH', `/api/business-plans/${selectedPlan.id}`, {
          businessName: selectedPlan.businessName,
          sections: selectedPlan.sections,
        });
      }
      setSaving(false);
      notify('Saved locally — will sync when online.', 'info');
      return;
    }

    try {
      const res = await apiFetch<{ plan: BusinessPlanRecord }>(`/api/business-plans/${selectedPlan.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          businessName: selectedPlan.businessName,
          sections: selectedPlan.sections,
        }),
      });
      setSelectedPlan(res.plan);
      notify('Business plan edits saved.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        enqueueSync('PATCH', `/api/business-plans/${selectedPlan.id}`, {
          businessName: selectedPlan.businessName,
          sections: selectedPlan.sections,
        });
        notify('Saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not save edits.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleExportPDF = () => {
    if (!selectedPlan) return;
    exportTextPDF(
      `${selectedPlan.businessName} — Business Plan`,
      `${selectedPlan.industry} · ${selectedPlan.location} · Currency: ${selectedPlan.currency}`,
      SECTION_LABELS.map((s) => ({
        heading: s.title,
        body: selectedPlan.sections[s.key] || '',
      })),
      `${selectedPlan.businessName.replace(/\s+/g, '_')}_Business_Plan.pdf`
    );
  };

  const handleExportDOCX = async () => {
    if (!selectedPlan) return;
    await exportDocxDocument(
      `${selectedPlan.businessName} — Business Plan`,
      `${selectedPlan.industry} · ${selectedPlan.location} · Currency: ${selectedPlan.currency}`,
      SECTION_LABELS.map((s) => ({
        heading: s.title,
        body: selectedPlan.sections[s.key] || '',
      })),
      `${selectedPlan.businessName.replace(/\s+/g, '_')}_Business_Plan.docx`
    );
  };

  const fieldClass = 'w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3.5 text-[16px] outline-none border-0';
  return (
    <div className="grid lg:grid-cols-12 gap-6">
      {/* Input Form & Saved List */}
      <div className="lg:col-span-5 space-y-6">
        {!isOnline && (
          <p className="px-1 text-[15px] text-[var(--muted)] flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            Offline mode: saved plans remain editable and sync later.
          </p>
        )}

        {/* Zimbabwe Business Templates */}
        <div className="space-y-2">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
            Templates (USD + ZiG)
          </p>
          <div className="text-[var(--text)] space-y-1">
            {ZIM_BUSINESS_TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => {
                  setForm({
                    ...form,
                    businessName: tpl.businessName,
                    industry: tpl.industry,
                    location: tpl.location,
                    currency: tpl.currency,
                    availableCapital: tpl.availableCapital,
                    targetMarket: tpl.targetMarket,
                    description: tpl.description,
                  });
                  notify(`Loaded "${tpl.label}" template.`, 'info');
                }}
                className="w-full py-2.5 flex items-center justify-between text-left text-[17px] hover:opacity-80 cursor-pointer"
              >
                <span>{tpl.label}</span>
                <span className="text-[14px] text-[var(--muted)]">{tpl.industry}</span>
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleGenerate} className="space-y-4 pt-2">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
            Business Plan Builder
          </p>
          <div className="text-[var(--text)] space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-[12px] font-medium text-[var(--muted)]">Business name</label>
                <input
                  type="text"
                  required
                  placeholder="Business name"
                  value={form.businessName}
                  onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                  className={fieldClass}
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[12px] font-medium text-[var(--muted)]">Industry</label>
                <input
                  type="text"
                  required
                  placeholder="Industry"
                  value={form.industry}
                  onChange={(e) => setForm({ ...form, industry: e.target.value })}
                  className={fieldClass}
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="block text-[12px] font-medium text-[var(--muted)]">Location</label>
                <input
                  type="text"
                  required
                  placeholder="Location"
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  className={fieldClass}
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[12px] font-medium text-[var(--muted)]">Currency</label>
                <select
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  className={fieldClass}
                >
                  <option value="USD">USD</option>
                  <option value="ZiG">ZiG</option>
                  <option value="ZAR">ZAR</option>
                  <option value="GBP">GBP</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-[12px] font-medium text-[var(--muted)]">Capital</label>
                <input
                  type="text"
                  required
                  placeholder="Capital (e.g. $500)"
                  value={form.availableCapital}
                  onChange={(e) => setForm({ ...form, availableCapital: e.target.value })}
                  className={fieldClass}
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[12px] font-medium text-[var(--muted)]">Target market</label>
                <input
                  type="text"
                  required
                  placeholder="Target market"
                  value={form.targetMarket}
                  onChange={(e) => setForm({ ...form, targetMarket: e.target.value })}
                  className={fieldClass}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-[var(--muted)]">Business description</label>
              <textarea
                required
                rows={2}
                placeholder="Business description & core offering"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3.5 py-3 text-[16px] outline-none border-0"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-[var(--muted)]">12-month objectives</label>
              <textarea
                required
                rows={2}
                placeholder="Key 12-month objectives"
                value={form.objectives}
                onChange={(e) => setForm({ ...form, objectives: e.target.value })}
                className="w-full rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3.5 py-3 text-[16px] outline-none border-0"
              />
            </div>
            <button
              type="submit"
              disabled={generating}
              className="w-full h-[48px] rounded-[12px] bg-[var(--primary)] hover:opacity-90 text-[var(--on-primary)] font-semibold text-[16px] disabled:opacity-60 cursor-pointer"
            >
              {generating ? 'Drafting business plan...' : 'Generate Business Plan'}
            </button>
          </div>
        </form>

        <div className="space-y-2 pt-2">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
            Saved Plans ({(plans ?? []).length})
          </p>
          {(plans ?? []).length === 0 ? (
            <p className="text-[15px] text-[var(--muted)]">No business plans yet.</p>
          ) : (
            <div className="text-[var(--text)] max-h-60 overflow-y-auto space-y-2">
              {(plans ?? []).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPlan(p)}
                  className="w-full py-2 text-left cursor-pointer hover:opacity-80"
                  style={{
                    color: selectedPlan?.id === p.id ? 'var(--primary)' : 'var(--text)',
                  }}
                >
                  <p className="text-[17px] leading-[22px]" style={{ fontWeight: selectedPlan?.id === p.id ? 600 : 400 }}>{p.businessName}</p>
                  <p className="text-[14px] text-[var(--muted)] mt-0.5">
                    {p.industry} · {p.location} · {p.currency}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Editable Viewer */}
      <div className="lg:col-span-7 space-y-5">
        {!selectedPlan ? (
          <p className="text-[15px] text-[var(--muted)] px-1 py-4">
            Create or select a business plan to edit and export.
          </p>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 px-1">
              <div>
                <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text)]">{selectedPlan.businessName}</h2>
                <p className="text-[15px] text-[var(--muted)]">
                  {selectedPlan.industry} · {selectedPlan.location} · {selectedPlan.availableCapital} ({selectedPlan.currency})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleSaveEdits}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 h-[40px] rounded-[10px] bg-[var(--primary)] text-[var(--on-primary)] text-[15px] font-semibold cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving' : 'Save Edits'}
                </button>
                <button
                  type="button"
                  onClick={handleExportPDF}
                  className="inline-flex items-center gap-1 text-[15px] font-semibold text-[var(--primary)] cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={handleExportDOCX}
                  className="inline-flex items-center gap-1 text-[15px] font-semibold text-[var(--primary)] cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  DOCX
                </button>
                <button
                  type="button"
                  onClick={() =>
                    shareBusinessPlan(
                      selectedPlan.businessName,
                      `${selectedPlan.sections.executiveSummary}\n\nStartup Budget:\n${selectedPlan.sections.startupBudget}`
                    )
                  }
                  className="inline-flex items-center gap-1 text-[15px] font-semibold text-[var(--primary)] cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp
                </button>
              </div>
            </div>

            <div className="text-[var(--text)] space-y-5">
              {SECTION_LABELS.map((sec) => (
                <div key={sec.key} className="space-y-1.5">
                  <label className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)] block">
                    {sec.title}
                  </label>
                  <textarea
                    rows={4}
                    value={selectedPlan.sections[sec.key] || ''}
                    onChange={(e) =>
                      setSelectedPlan({
                        ...selectedPlan,
                        sections: {
                          ...selectedPlan.sections,
                          [sec.key]: e.target.value,
                        },
                      })
                    }
                    className="w-full rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] p-3 text-[16px] leading-relaxed outline-none border-0"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const BusinessIdeaLab: React.FC<{
  onTurnIntoPlan: (idea: BusinessIdeaRecord) => void;
}> = ({ onTurnIntoPlan }) => {
  const { notify, refreshWorkspace } = useAuth();
  const [ideas, setIdeas] = useState<BusinessIdeaRecord[]>(() =>
    readJson<BusinessIdeaRecord[]>(STORAGE_KEYS.IDEAS, [])
  );
  const [capitalTier, setCapitalTier] = useState<'zero' | 'low' | 'growth'>('zero');
  const [industry, setIndustry] = useState('');
  const [location, setLocation] = useState('Harare, Zimbabwe');
  const [skills, setSkills] = useState('');
  const [generating, setGenerating] = useState(false);

  const loadIdeas = useCallback(async () => {
    const localIdeas = readJson<BusinessIdeaRecord[]>(STORAGE_KEYS.IDEAS, []);
    try {
      const data = await apiFetch<{ ideas: BusinessIdeaRecord[] }>('/api/ideas');
      const apiIdeas = Array.isArray(data?.ideas) ? data.ideas : [];
      const offlineOnly = localIdeas.filter((i) => i.id < 0);
      const merged = [...offlineOnly, ...apiIdeas];
      setIdeas(merged);
      writeJson(STORAGE_KEYS.IDEAS, merged);
    } catch (err: any) {
      setIdeas(localIdeas);
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load ideas.', 'error');
      }
    }
  }, [notify]);

  useEffect(() => {
    loadIdeas();
  }, [loadIdeas]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    const payload = { capitalTier, industry, location, skills };
    try {
      await apiFetch('/api/ideas/generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await loadIdeas();
      await refreshWorkspace();
      notify('4 tailored business ideas saved (+100 XP).', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const offlineIdeas = generateOfflineBusinessIdeas(payload) as BusinessIdeaRecord[];
        const next = [...offlineIdeas, ...readJson<BusinessIdeaRecord[]>(STORAGE_KEYS.IDEAS, [])];
        writeJson(STORAGE_KEYS.IDEAS, next);
        setIdeas(next);
        awardLocalXp(100);
        enqueueSync('POST', '/api/ideas/generate', payload);
        await refreshWorkspace();
        notify('4 tailored business ideas generated & saved locally (+100 XP) — will sync when online.', 'info');
      } else {
        notify(err.message || 'Failed to generate ideas.', 'error');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async (id: number) => {
    const next = (ideas ?? []).filter((i) => i.id !== id);
    setIdeas(next);
    writeJson(STORAGE_KEYS.IDEAS, next);
    if (id < 0) return;
    try {
      await apiFetch(`/api/ideas/${id}`, { method: 'DELETE' });
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        enqueueSync('DELETE', `/api/ideas/${id}`);
      }
    }
  };

  const fieldClass = 'w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3.5 text-[16px] outline-none border-0';
  return (
    <div className="space-y-6">
      <form onSubmit={handleGenerate} className="space-y-4">
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
          Business Idea Lab
        </p>
        <div className="text-[var(--text)] space-y-3">
          <div className="grid sm:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-[var(--muted)]">Capital tier</label>
              <select
                value={capitalTier}
                onChange={(e) => setCapitalTier(e.target.value as 'zero' | 'low' | 'growth')}
                className={fieldClass}
              >
                <option value="zero">Zero-Capital ($0-$20)</option>
                <option value="low">Low-Capital ($50-$500)</option>
                <option value="growth">Growth Capital ($1,000+)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-[var(--muted)]">Industry</label>
              <input
                type="text"
                placeholder="Industry"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className={fieldClass}
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-[var(--muted)]">Location</label>
              <input
                type="text"
                placeholder="Location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className={fieldClass}
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-[var(--muted)]">Skills or assets</label>
              <input
                type="text"
                placeholder="Skills or assets"
                value={skills}
                onChange={(e) => setSkills(e.target.value)}
                className={fieldClass}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={generating}
            className="px-5 h-[48px] rounded-[12px] bg-[var(--primary)] hover:opacity-90 text-[var(--on-primary)] text-[16px] font-semibold disabled:opacity-60 cursor-pointer"
          >
            {generating ? 'Generating ideas...' : 'Generate Ideas'}
          </button>
        </div>
      </form>

      {(ideas ?? []).length === 0 ? (
        <p className="text-[15px] text-[var(--muted)]">
          No saved ideas yet. Generate ideas above to compare options.
        </p>
      ) : (
        <div className="space-y-4 pt-2">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
            Saved Ideas ({(ideas ?? []).length})
          </p>
          <div className="text-[var(--text)] space-y-6">
            {(ideas ?? []).map((idea) => (
              <div key={idea.id} className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
                      {idea.capitalTier} · {idea.location} · Est. {idea.estimatedCost}
                    </p>
                    <h3 className="text-[17px] leading-[22px] font-semibold mt-0.5">{idea.title}</h3>
                  </div>
                  <button type="button" onClick={() => handleDelete(idea.id)} aria-label="Delete idea" className="text-[var(--muted)] hover:text-red-600 cursor-pointer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[15px] leading-[21px] text-[var(--muted)]">{idea.description}</p>
                <p className="text-[14px] text-[var(--muted)]">
                  Target: {idea.targetMarket} · Model: {idea.revenueModel}
                </p>
                <button
                  type="button"
                  onClick={() => onTurnIntoPlan(idea)}
                  className="inline-flex items-center gap-1 text-[15px] font-semibold text-[var(--primary)] cursor-pointer pt-1"
                >
                  Create Business Plan
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
