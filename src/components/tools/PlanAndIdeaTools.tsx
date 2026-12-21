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
  { key: 'executiveSummary', title: '1. Executive Summary' },
  { key: 'businessDescription', title: '2. Business Description' },
  { key: 'productsServices', title: '3. Products and Services' },
  { key: 'marketResearch', title: '4. Market Research' },
  { key: 'targetCustomers', title: '5. Target Customers' },
  { key: 'competitorAnalysis', title: '6. Competitor Analysis' },
  { key: 'marketingStrategy', title: '7. Marketing Strategy' },
  { key: 'operationsPlan', title: '8. Operations Plan' },
  { key: 'managementStructure', title: '9. Management Structure' },
  { key: 'financialProjections', title: '10. Financial Projections' },
  { key: 'startupBudget', title: '11. Startup Budget' },
  { key: 'riskAnalysis', title: '12. Risk Analysis' },
  { key: 'growthStrategy', title: '13. Growth Strategy' },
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

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      {/* Input Form & Saved List */}
      <div className="lg:col-span-5 space-y-6">
        {!isOnline && (
          <div className="rounded-[16px] bg-white dark:bg-[#171C19] border border-[#E8EDE9] dark:border-white/10 px-4 py-3 text-[13px] font-medium flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            Works Without Data: view &amp; edit saved plans offline; edits sync automatically when online.
          </div>
        )}

        {/* 6 Real Zim Business Templates (USD + ZiG) */}
        <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5 space-y-3">
          <p className="text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B]">
            Zim Business Templates (USD + ZiG)
          </p>
          <div className="flex flex-wrap gap-2">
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
                  notify(`Loaded "${tpl.label}" Zimbabwe template (USD + ZiG).`, 'info');
                }}
                className="px-3.5 h-[38px] rounded-full bg-white dark:bg-[#0D1310] border border-[#DDE5DF] dark:border-white/15 text-[13px] font-medium hover:border-[#0F5F2F] cursor-pointer"
              >
                {tpl.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleGenerate} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">Generate 13-Section Business Plan</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Business Name"
              value={form.businessName}
              onChange={(e) => setForm({ ...form, businessName: e.target.value })}
              className="h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
            />
            <input
              type="text"
              required
              placeholder="Industry (e.g. AgriTech, Retail)"
              value={form.industry}
              onChange={(e) => setForm({ ...form, industry: e.target.value })}
              className="h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
            />
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              placeholder="Location"
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
              className="sm:col-span-2 h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
            />
            <select
              value={form.currency}
              onChange={(e) => setForm({ ...form, currency: e.target.value })}
              className="h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3 text-[14px] outline-none"
            >
              <option value="USD">USD</option>
              <option value="ZiG">ZiG</option>
              <option value="ZAR">ZAR</option>
              <option value="GBP">GBP</option>
              <option value="EUR">EUR</option>
            </select>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Available Capital (e.g. $500)"
              value={form.availableCapital}
              onChange={(e) => setForm({ ...form, availableCapital: e.target.value })}
              className="h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
            />
            <input
              type="text"
              required
              placeholder="Target Market"
              value={form.targetMarket}
              onChange={(e) => setForm({ ...form, targetMarket: e.target.value })}
              className="h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
            />
          </div>
          <textarea
            required
            rows={2}
            placeholder="Business description & core offering"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="w-full rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 py-3 text-[14px] outline-none"
          />
          <textarea
            required
            rows={2}
            placeholder="Key 12-month objectives"
            value={form.objectives}
            onChange={(e) => setForm({ ...form, objectives: e.target.value })}
            className="w-full rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 py-3 text-[14px] outline-none"
          />
          <button
            type="submit"
            disabled={generating}
            className="w-full h-[52px] rounded-[16px] bg-[#0F5F2F] hover:opacity-90 text-white font-semibold text-[14px] disabled:opacity-60 cursor-pointer"
          >
            {generating ? 'Drafting 13 Sections with AI...' : 'Generate Complete Business Plan'}
          </button>
        </form>

        <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5">
          <h3 className="font-display text-base font-bold">Saved Plans ({(plans ?? []).length})</h3>
          <div className="mt-3 space-y-2 max-h-60 overflow-y-auto">
            {(plans ?? []).length === 0 ? (
              <p className="text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60">No business plans generated yet.</p>
            ) : (
              (plans ?? []).map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedPlan(p)}
                  className={`w-full p-3 rounded-xl text-left text-xs border transition-colors ${
                    selectedPlan?.id === p.id
                      ? 'border-[#0F5F2F] bg-[#0F5F2F]/10 font-semibold'
                      : 'border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <p>{p.businessName}</p>
                  <p className="text-[11px] text-[#171C19]/60 dark:text-[#F7F7F0]/60 mt-0.5">
                    {p.industry} · {p.location} · {p.currency}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Editable 13-Section Viewer */}
      <div className="lg:col-span-7 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
        {!selectedPlan ? (
          <div className="py-16 text-center">
            <FileText className="w-10 h-10 mx-auto text-[#0F5F2F]/50 dark:text-[#B7F36B]/50" />
            <p className="mt-3 font-display text-lg font-bold">No Business Plan Selected</p>
            <p className="text-sm text-[#171C19]/65 dark:text-[#F7F7F0]/65 mt-1">
              Fill out your venture details on the left to generate an editable 13-section plan.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-black/10 dark:border-white/10">
              <div>
                <h2 className="font-display text-xl font-bold">{selectedPlan.businessName}</h2>
                <p className="text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60">
                  {selectedPlan.industry} · {selectedPlan.location} · Capital: {selectedPlan.availableCapital} ({selectedPlan.currency})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleSaveEdits}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F5F2F] text-white text-xs font-semibold"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving' : 'Save Edits'}
                </button>
                <button
                  onClick={handleExportPDF}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 dark:border-white/15 text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF
                </button>
                <button
                  onClick={handleExportDOCX}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 dark:border-white/15 text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  DOCX
                </button>
                <button
                  onClick={() =>
                    shareBusinessPlan(
                      selectedPlan.businessName,
                      `${selectedPlan.sections.executiveSummary}\n\nStartup Budget:\n${selectedPlan.sections.startupBudget}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0F5F2F] text-[#0F5F2F] dark:text-[#B7F36B] text-xs font-semibold"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp
                </button>
              </div>
            </div>

            <div className="space-y-5 max-h-[620px] overflow-y-auto pr-1">
              {SECTION_LABELS.map((sec) => (
                <div key={sec.key} className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">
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
                    className="w-full rounded-[14px] border border-[#DDE5DF] dark:border-white/10 bg-white dark:bg-[#0D1310] p-3 text-[14px] leading-relaxed outline-none"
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

  return (
    <div className="space-y-6">
      <form onSubmit={handleGenerate} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
        <h2 className="font-display text-lg font-bold">Business Idea Lab</h2>
        <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65 mt-1">
          Discover zero-capital, low-capital, or growth opportunities customized for your city and skills.
        </p>

        <div className="mt-4 grid sm:grid-cols-4 gap-3">
          <select
            value={capitalTier}
            onChange={(e) => setCapitalTier(e.target.value as 'zero' | 'low' | 'growth')}
            className="h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
          >
            <option value="zero">Zero-Capital ($0-$20)</option>
            <option value="low">Low-Capital ($50-$500)</option>
            <option value="growth">Growth Capital ($1,000+)</option>
          </select>
          <input
            type="text"
            placeholder="Industry (e.g. Logistics, Food, Tech)"
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
            className="h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
          />
          <input
            type="text"
            placeholder="Location (e.g. Bulawayo, Zimbabwe)"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
          />
          <input
            type="text"
            placeholder="Your skills or assets"
            value={skills}
            onChange={(e) => setSkills(e.target.value)}
            className="h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={generating}
          className="mt-4 px-5 h-[52px] rounded-[16px] bg-[#0F5F2F] hover:opacity-90 text-white text-[14px] font-semibold disabled:opacity-60 cursor-pointer"
        >
          {generating ? 'Generating Ideas...' : 'Generate Tailored Business Ideas'}
        </button>
      </form>

      {(ideas ?? []).length === 0 ? (
        <div className="rounded-2xl border border-dashed border-black/15 dark:border-white/15 p-10 text-center">
          <Lightbulb className="w-8 h-8 mx-auto text-[#0F5F2F]/50 dark:text-[#B7F36B]/50" />
          <p className="mt-2 font-semibold text-sm">No saved ideas yet</p>
          <p className="text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60">Generate your first batch above and convert winners into full plans.</p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-5">
          {(ideas ?? []).map((idea) => (
            <div key={idea.id} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xs font-medium text-[#0F5F2F] dark:text-[#B7F36B]">
                    {idea.capitalTier.toUpperCase()} CAPITAL · {idea.location} · Est. {idea.estimatedCost}
                  </p>
                  <button onClick={() => handleDelete(idea.id)} aria-label="Delete idea" className="text-[#171C19]/40 hover:text-red-600">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <h3 className="font-display text-lg font-bold mt-2">{idea.title}</h3>
                <p className="text-sm text-[#171C19]/75 dark:text-[#F7F7F0]/75 mt-2 leading-relaxed">{idea.description}</p>
                <div className="mt-4 pt-3 border-t border-black/10 dark:border-white/10 space-y-1 text-xs text-[#171C19]/70 dark:text-[#F7F7F0]/70">
                  <p><strong>Target Market:</strong> {idea.targetMarket}</p>
                  <p><strong>Revenue Model:</strong> {idea.revenueModel}</p>
                  <p><strong>Monetisation:</strong> {idea.monetisation}</p>
                </div>
              </div>
              <button
                onClick={() => onTurnIntoPlan(idea)}
                className="mt-5 w-full h-[52px] rounded-[16px] bg-[#0F5F2F] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity cursor-pointer"
              >
                Turn Into 13-Section Business Plan
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
