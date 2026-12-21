import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Download, Palette, Save } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../../lib/api.ts';
import { exportDocxDocument, exportTextPDF } from '../../lib/export.ts';
import {
  STORAGE_KEYS,
  awardLocalXp,
  enqueueSync,
  generateOfflineCreativeAsset,
  generateOfflineDocument,
  readJson,
  writeJson,
} from '../../lib/offlineStore.ts';

interface CreativeAsset {
  id: number;
  assetType: string;
  platform: string;
  title: string;
  slogan: string;
  caption: string;
  svgMarkup: string;
  palette: string[];
  calendarItems: Array<{ day: string; topic: string; format: string }>;
}

interface GeneratedDocument {
  id: number;
  docType: string;
  title: string;
  content: string;
  requiresLegalReview: boolean;
  createdAt: string;
}

export const CreativeStudioTool: React.FC = () => {
  const { activeBusiness, notify, refreshWorkspace } = useAuth();
  const [assets, setAssets] = useState<CreativeAsset[]>(() =>
    readJson<CreativeAsset[]>(STORAGE_KEYS.CREATIVE, [])
  );
  const [selected, setSelected] = useState<CreativeAsset | null>(() => {
    const cached = readJson<CreativeAsset[]>(STORAGE_KEYS.CREATIVE, []);
    return cached[0] || null;
  });
  const [generating, setGenerating] = useState(false);

  const [form, setForm] = useState({
    businessName: activeBusiness?.name || 'Vusani Enterprise',
    assetType: 'social_graphic',
    platform: 'instagram',
    offerDetails: 'Grand opening offer: 20% off fresh organic superfood starter bundles across Harare.',
    tone: 'Bold, youthful, trustworthy African brand',
    primaryColor: '#0F5F2F',
    accentColor: '#B7F36B',
  });

  const loadAssets = useCallback(async () => {
    const localAssets = readJson<CreativeAsset[]>(STORAGE_KEYS.CREATIVE, []);
    try {
      const data = await apiFetch<{ assets: CreativeAsset[] }>('/api/creative');
      const safeAssets = Array.isArray(data?.assets) ? data.assets : [];
      const offlineOnly = localAssets.filter((a) => a.id < 0);
      const merged = [...offlineOnly, ...safeAssets];
      setAssets(merged);
      writeJson(STORAGE_KEYS.CREATIVE, merged);
      if (merged.length > 0 && !selected) setSelected(merged[0]);
    } catch (err: any) {
      setAssets(localAssets);
      if (localAssets.length > 0 && !selected) setSelected(localAssets[0]);
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load creative assets.', 'error');
      }
    }
  }, [notify, selected]);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    const payload = { ...form, businessId: activeBusiness?.id };
    try {
      const res = await apiFetch<{ asset: CreativeAsset }>('/api/creative/generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSelected(res.asset);
      await loadAssets();
      await refreshWorkspace();
      notify('Brand graphic & 7-day campaign calendar created (+90 XP).', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const offlineAsset = generateOfflineCreativeAsset(form) as CreativeAsset;
        const next = [offlineAsset, ...readJson<CreativeAsset[]>(STORAGE_KEYS.CREATIVE, [])];
        writeJson(STORAGE_KEYS.CREATIVE, next);
        setAssets(next);
        setSelected(offlineAsset);
        awardLocalXp(90);
        enqueueSync('POST', '/api/creative/generate', payload);
        await refreshWorkspace();
        notify('Saved locally (+90 XP) — will sync when online.', 'info');
      } else {
        notify(err.message || 'Creative generation failed.', 'error');
      }
    } finally {
      setGenerating(false);
    }
  };

  const downloadSVG = () => {
    if (!selected) return;
    const blob = new Blob([selected.svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selected.title.replace(/\s+/g, '_')}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadPNG = () => {
    if (!selected) return;
    const svgBlob = new Blob([selected.svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1080;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((pngBlob) => {
          if (pngBlob) {
            const pngUrl = URL.createObjectURL(pngBlob);
            const a = document.createElement('a');
            a.href = pngUrl;
            a.download = `${selected.title.replace(/\s+/g, '_')}.png`;
            a.click();
            URL.revokeObjectURL(pngUrl);
          }
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      <div className="lg:col-span-5 space-y-5">
        <form onSubmit={handleGenerate} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3.5">
          <h2 className="font-display text-lg font-bold">AI Marketing & Design Studio</h2>
          <input
            type="text"
            required
            placeholder="Business Name"
            value={form.businessName}
            onChange={(e) => setForm({ ...form, businessName: e.target.value })}
            className="w-full h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={form.assetType}
              onChange={(e) => setForm({ ...form, assetType: e.target.value })}
              className="h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3 text-[14px] outline-none"
            >
              <option value="logo">Business Logo</option>
              <option value="social_graphic">Social Graphic</option>
              <option value="poster">Promotional Poster</option>
              <option value="flyer">Event / Sales Flyer</option>
              <option value="ad">Product Ad</option>
              <option value="brand_kit">Brand Identity Concept</option>
            </select>
            <select
              value={form.platform}
              onChange={(e) => setForm({ ...form, platform: e.target.value })}
              className="h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3 text-[14px] outline-none"
            >
              <option value="instagram">Instagram</option>
              <option value="whatsapp">WhatsApp Status / Catalog</option>
              <option value="facebook">Facebook</option>
              <option value="linkedin">LinkedIn</option>
            </select>
          </div>
          <textarea
            rows={3}
            required
            placeholder="Describe your product offer, pricing, or brand message..."
            value={form.offerDetails}
            onChange={(e) => setForm({ ...form, offerDetails: e.target.value })}
            className="w-full rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 py-3 text-[14px] outline-none"
          />
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs flex items-center justify-between rounded-xl border border-black/15 dark:border-white/15 px-3 py-2">
              <span>Primary Color</span>
              <input type="color" value={form.primaryColor} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} />
            </label>
            <label className="text-xs flex items-center justify-between rounded-xl border border-black/15 dark:border-white/15 px-3 py-2">
              <span>Accent Color</span>
              <input type="color" value={form.accentColor} onChange={(e) => setForm({ ...form, accentColor: e.target.value })} />
            </label>
          </div>
          <button
            type="submit"
            disabled={generating}
            className="w-full h-[52px] rounded-[16px] bg-[var(--vusani-primary,#0F5F2F)] hover:opacity-90 text-white text-[14px] font-semibold disabled:opacity-60 cursor-pointer"
          >
            {generating ? 'Designing Visual & Campaign...' : 'Generate Creative Package'}
          </button>
        </form>

        <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5">
          <h3 className="font-display text-sm font-bold">Saved Designs ({(assets ?? []).length})</h3>
          <div className="mt-3 space-y-2 max-h-48 overflow-y-auto">
            {(assets ?? []).map((a) => (
              <button
                key={a.id}
                onClick={() => setSelected(a)}
                className={`w-full p-2.5 rounded-xl text-left text-xs border ${
                  selected?.id === a.id
                    ? 'border-[#0F5F2F] bg-[#0F5F2F]/10 font-semibold'
                    : 'border-black/10 dark:border-white/10'
                }`}
              >
                {a.title} · {a.platform}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="lg:col-span-7 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
        {!selected ? (
          <div className="py-16 text-center">
            <Palette className="w-10 h-10 mx-auto text-[#0F5F2F]/50 dark:text-[#B7F36B]/50" />
            <p className="mt-3 font-semibold text-sm">Design your first marketing asset</p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold">{selected.title}</h3>
                <p className="text-xs text-[#0F5F2F] dark:text-[#B7F36B] font-medium">
                  Slogan: "{selected.slogan}"
                </p>
              </div>
              <div className="flex gap-2">
                <button onClick={downloadSVG} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-black/15 dark:border-white/15 text-xs font-semibold">
                  <Download className="w-3.5 h-3.5" /> SVG
                </button>
                <button onClick={downloadPNG} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F5F2F] text-white text-xs font-semibold">
                  <Download className="w-3.5 h-3.5" /> PNG
                </button>
              </div>
            </div>

            <div className="rounded-[16px] overflow-hidden border border-[#E8EDE9] dark:border-white/10 max-w-md mx-auto bg-white">
              <img
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(
                  selected.svgMarkup
                    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
                    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
                    .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
                    .replace(/javascript:/gi, '')
                )}`}
                alt={selected.title || 'Generated marketing visual'}
                className="w-full h-auto block"
              />
            </div>

            <div className="rounded-[16px] border border-[#E8EDE9] dark:border-white/10 bg-white dark:bg-[#0D1310] p-4">
              <p className="text-xs font-semibold">Ready-to-Post Caption ({selected.platform})</p>
              <p className="text-sm mt-1 whitespace-pre-wrap">{selected.caption}</p>
            </div>

            {(selected.calendarItems?.length ?? 0) > 0 && (
              <div>
                <p className="text-xs font-semibold mb-2">7-Day Social Media Calendar</p>
                <div className="grid sm:grid-cols-2 gap-2">
                  {(selected.calendarItems ?? []).map((c, idx) => (
                    <div key={idx} className="p-3 rounded-xl border border-black/10 dark:border-white/10 text-xs">
                      <p className="font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">{c.day} · {c.format}</p>
                      <p className="mt-0.5">{c.topic}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const DocumentGeneratorTool: React.FC = () => {
  const { activeBusiness, notify, refreshWorkspace } = useAuth();
  const [docs, setDocs] = useState<GeneratedDocument[]>(() =>
    readJson<GeneratedDocument[]>(STORAGE_KEYS.DOCUMENTS, [])
  );
  const [selected, setSelected] = useState<GeneratedDocument | null>(() => {
    const cached = readJson<GeneratedDocument[]>(STORAGE_KEYS.DOCUMENTS, []);
    return cached[0] || null;
  });
  const [generating, setGenerating] = useState(false);

  const [form, setForm] = useState({
    docType: 'proposal',
    businessName: activeBusiness?.name || '',
    recipientOrPartner: '',
    location: activeBusiness?.location || 'Harare, Zimbabwe',
    currency: activeBusiness?.currency || 'USD',
    details: '',
  });

  const loadDocs = useCallback(async () => {
    const localDocs = readJson<GeneratedDocument[]>(STORAGE_KEYS.DOCUMENTS, []);
    try {
      const data = await apiFetch<{ documents: GeneratedDocument[] }>('/api/documents');
      const safeDocs = Array.isArray(data?.documents) ? data.documents : [];
      const offlineOnly = localDocs.filter((d) => d.id < 0);
      const merged = [...offlineOnly, ...safeDocs];
      setDocs(merged);
      writeJson(STORAGE_KEYS.DOCUMENTS, merged);
      if (merged.length > 0 && !selected) setSelected(merged[0]);
    } catch (err: any) {
      setDocs(localDocs);
      if (localDocs.length > 0 && !selected) setSelected(localDocs[0]);
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load documents.', 'error');
      }
    }
  }, [notify, selected]);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    const payload = { ...form, businessId: activeBusiness?.id };
    try {
      const res = await apiFetch<{ document: GeneratedDocument }>('/api/documents/generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSelected(res.document);
      await loadDocs();
      await refreshWorkspace();
      notify('Document drafted and saved (+60 XP).', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const offlineDoc = generateOfflineDocument(form) as GeneratedDocument;
        const next = [offlineDoc, ...readJson<GeneratedDocument[]>(STORAGE_KEYS.DOCUMENTS, [])];
        writeJson(STORAGE_KEYS.DOCUMENTS, next);
        setDocs(next);
        setSelected(offlineDoc);
        awardLocalXp(60);
        enqueueSync('POST', '/api/documents/generate', payload);
        await refreshWorkspace();
        notify('Saved locally (+60 XP) — will sync when online.', 'info');
      } else {
        notify(err.message || 'Failed to draft document.', 'error');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleSave = async () => {
    if (!selected) return;
    const nextDocs = (docs ?? []).map((d) => (d.id === selected.id ? selected : d));
    setDocs(nextDocs);
    writeJson(STORAGE_KEYS.DOCUMENTS, nextDocs);
    if (selected.id < 0) {
      notify('Saved locally — will sync when online.', 'info');
      return;
    }
    try {
      await apiFetch(`/api/documents/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: selected.title, content: selected.content }),
      });
      notify('Document saved.', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        enqueueSync('PATCH', `/api/documents/${selected.id}`, {
          title: selected.title,
          content: selected.content,
        });
        notify('Saved locally — will sync when online.', 'info');
      } else {
        notify(err.message || 'Could not save document.', 'error');
      }
    }
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      <div className="lg:col-span-5 space-y-5">
        <form onSubmit={handleGenerate} className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-3">
          <h2 className="font-display text-lg font-bold">Business Document Generator</h2>
          <select
            value={form.docType}
            onChange={(e) => setForm({ ...form, docType: e.target.value })}
            className="w-full h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
          >
            <option value="proposal">Business Proposal</option>
            <option value="company_profile">Company Profile</option>
            <option value="letter">Official Business Letter</option>
            <option value="memorandum">Memorandum of Understanding (MOU)</option>
            <option value="quotation">Formal Quotation</option>
            <option value="agreement">Service / Supply Agreement Template</option>
            <option value="report">Project Status Report</option>
            <option value="presentation">Executive Presentation Outline</option>
            <option value="partnership">Partnership Request</option>
          </select>
          <input
            type="text"
            required
            placeholder="Your Business Name"
            value={form.businessName}
            onChange={(e) => setForm({ ...form, businessName: e.target.value })}
            className="w-full h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
          />
          <input
            type="text"
            placeholder="Recipient / Client / Partner Name"
            value={form.recipientOrPartner}
            onChange={(e) => setForm({ ...form, recipientOrPartner: e.target.value })}
            className="w-full h-[52px] rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 text-[14px] outline-none"
          />
          <textarea
            rows={4}
            required
            placeholder="Key scope, pricing, timeline, or terms to include..."
            value={form.details}
            onChange={(e) => setForm({ ...form, details: e.target.value })}
            className="w-full rounded-[14px] border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-3.5 py-3 text-[14px] outline-none"
          />
          <button
            type="submit"
            disabled={generating}
            className="w-full py-3 rounded-xl bg-[#0F5F2F] text-white text-sm font-semibold disabled:opacity-60"
          >
            {generating ? 'Drafting Document...' : 'Generate Document'}
          </button>
        </form>

        <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5">
          <h3 className="font-display text-sm font-bold">Saved Documents ({(docs ?? []).length})</h3>
          <div className="mt-3 space-y-2 max-h-48 overflow-y-auto">
            {(docs ?? []).map((d) => (
              <button
                key={d.id}
                onClick={() => setSelected(d)}
                className={`w-full p-2.5 rounded-xl text-left text-xs border ${
                  selected?.id === d.id
                    ? 'border-[#0F5F2F] bg-[#0F5F2F]/10 font-semibold'
                    : 'border-black/10 dark:border-white/10'
                }`}
              >
                {d.title}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="lg:col-span-7 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
        {!selected ? (
          <div className="py-16 text-center text-sm text-[#171C19]/60 dark:text-[#F7F7F0]/60">
            Generate or select a document on the left to edit and export.
          </div>
        ) : (
          <div className="space-y-4">
            {selected.requiresLegalReview && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 p-3.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  <strong>Legal Review Recommended:</strong> Agreements and memorandums drafted by AI are structured templates and must be reviewed by a qualified legal practitioner before signing.
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={selected.title}
                onChange={(e) => setSelected({ ...selected, title: e.target.value })}
                className="font-display text-lg font-bold bg-transparent border-b border-black/10 dark:border-white/10 flex-1 pb-1"
              />
              <div className="flex gap-2">
                <button onClick={handleSave} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F5F2F] text-white text-xs font-semibold">
                  <Save className="w-3.5 h-3.5" /> Save
                </button>
                <button
                  onClick={() =>
                    exportTextPDF(
                      selected.title,
                      `Document Type: ${selected.docType.toUpperCase()}`,
                      [{ heading: selected.title, body: selected.content }],
                      `${selected.title.replace(/\s+/g, '_')}.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-black/15 dark:border-white/15 text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </button>
                <button
                  onClick={() =>
                    exportDocxDocument(
                      selected.title,
                      `Document Type: ${selected.docType.toUpperCase()}`,
                      [{ heading: selected.title, body: selected.content }],
                      `${selected.title.replace(/\s+/g, '_')}.docx`
                    )
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-black/15 dark:border-white/15 text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" /> DOCX
                </button>
              </div>
            </div>

            <textarea
              rows={18}
              value={selected.content}
              onChange={(e) => setSelected({ ...selected, content: e.target.value })}
              className="w-full rounded-[14px] border border-[#DDE5DF] dark:border-white/10 bg-white dark:bg-[#0D1310] p-4 text-[14px] leading-relaxed font-sans outline-none"
            />
          </div>
        )}
      </div>
    </div>
  );
};
