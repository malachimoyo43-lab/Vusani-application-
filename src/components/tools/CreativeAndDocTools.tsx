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
    primaryColor: '#1C1917',
    accentColor: '#C2512C',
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

  const fieldClass = 'w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3.5 text-[16px] outline-none border-0';
  return (
    <div className="grid lg:grid-cols-12 gap-6">
      <div className="lg:col-span-5 space-y-6">
        <form onSubmit={handleGenerate} className="space-y-4">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">Design Studio</p>
          <div className="space-y-3">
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
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-[12px] font-medium text-[var(--muted)]">Asset type</label>
                <select
                  value={form.assetType}
                  onChange={(e) => setForm({ ...form, assetType: e.target.value })}
                  className={fieldClass}
                >
                  <option value="logo">Business Logo</option>
                  <option value="social_graphic">Social Graphic</option>
                  <option value="poster">Promotional Poster</option>
                  <option value="flyer">Event / Sales Flyer</option>
                  <option value="ad">Product Ad</option>
                  <option value="brand_kit">Brand Identity Concept</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[12px] font-medium text-[var(--muted)]">Platform</label>
                <select
                  value={form.platform}
                  onChange={(e) => setForm({ ...form, platform: e.target.value })}
                  className={fieldClass}
                >
                  <option value="instagram">Instagram</option>
                  <option value="whatsapp">WhatsApp Status / Catalog</option>
                  <option value="facebook">Facebook</option>
                  <option value="linkedin">LinkedIn</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-[var(--muted)]">Offer details</label>
              <textarea
                rows={3}
                required
                placeholder="Describe your product offer, pricing, or brand message..."
                value={form.offerDetails}
                onChange={(e) => setForm({ ...form, offerDetails: e.target.value })}
                className="w-full rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3.5 py-3 text-[16px] outline-none border-0"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-[15px] flex items-center justify-between rounded-[10px] bg-[var(--vusani-stone)] px-3 py-2">
                <span>Primary</span>
                <input type="color" value={form.primaryColor} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} />
              </label>
              <label className="text-[15px] flex items-center justify-between rounded-[10px] bg-[var(--vusani-stone)] px-3 py-2">
                <span>Accent</span>
                <input type="color" value={form.accentColor} onChange={(e) => setForm({ ...form, accentColor: e.target.value })} />
              </label>
            </div>
            <button
              type="submit"
              disabled={generating}
              className="w-full h-[48px] rounded-[12px] bg-[var(--primary)] hover:opacity-90 text-[var(--on-primary)] text-[16px] font-semibold disabled:opacity-60 cursor-pointer"
            >
              {generating ? 'Creating design...' : 'Create Design'}
            </button>
          </div>
        </form>

        <div className="space-y-2 pt-2">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
            Saved Designs ({(assets ?? []).length})
          </p>
          {(assets ?? []).length === 0 ? (
            <p className="text-[15px] text-[var(--muted)]">No saved designs yet.</p>
          ) : (
            <div className="max-h-56 overflow-y-auto text-[var(--text)] space-y-1">
              {(assets ?? []).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setSelected(a)}
                  className="w-full py-2.5 text-left text-[15px] cursor-pointer hover:opacity-80"
                  style={{
                    color: selected?.id === a.id ? 'var(--primary)' : 'var(--text)',
                    fontWeight: selected?.id === a.id ? 600 : 400,
                  }}
                >
                  {a.title} · {a.platform}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="lg:col-span-7 space-y-5">
        {!selected ? (
          <p className="text-[15px] text-[var(--muted)] px-1 py-4">
            Create a design to preview and download it here.
          </p>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 px-1">
              <div>
                <h3 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text)]">{selected.title}</h3>
                <p className="text-[15px] text-[var(--muted)]">
                  &ldquo;{selected.slogan}&rdquo;
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button type="button" onClick={downloadSVG} className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-[var(--primary)] cursor-pointer">
                  <Download className="w-4 h-4" /> SVG
                </button>
                <button type="button" onClick={downloadPNG} className="inline-flex items-center gap-1.5 px-4 h-[40px] rounded-[10px] bg-[var(--primary)] text-[var(--on-primary)] text-[15px] font-semibold cursor-pointer">
                  <Download className="w-4 h-4" /> PNG
                </button>
              </div>
            </div>

            <div className="rounded-[12px] overflow-hidden max-w-md bg-white">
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

            <div className="text-[var(--text)] space-y-1.5 pt-2">
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
                Caption ({selected.platform})
              </p>
              <p className="text-[15px] whitespace-pre-wrap">{selected.caption}</p>
            </div>

            {(selected.calendarItems?.length ?? 0) > 0 && (
              <div className="space-y-2 pt-2">
                <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
                  7-Day Social Calendar
                </p>
                <div className="text-[var(--text)] space-y-3">
                  {(selected.calendarItems ?? []).map((item, idx) => (
                    <div key={idx} className="text-[15px]">
                      <p className="font-medium">{item.day} · {item.format}</p>
                      <p className="text-[14px] text-[var(--muted)] mt-0.5">{item.topic}</p>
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

  const fieldClass = 'w-full h-[46px] rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3.5 text-[16px] outline-none border-0';
  return (
    <div className="grid lg:grid-cols-12 gap-6">
      <div className="lg:col-span-5 space-y-6">
        <form onSubmit={handleGenerate} className="space-y-4">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
            Business Documents
          </p>
          <div className="text-[var(--text)] space-y-3">
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-[var(--muted)]">Document type</label>
              <select
                value={form.docType}
                onChange={(e) => setForm({ ...form, docType: e.target.value })}
                className={fieldClass}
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
            </div>
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-[var(--muted)]">Your business name</label>
              <input
                type="text"
                required
                placeholder="Your business name"
                value={form.businessName}
                onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                className={fieldClass}
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-[var(--muted)]">Recipient / client / partner</label>
              <input
                type="text"
                placeholder="Recipient / client / partner name"
                value={form.recipientOrPartner}
                onChange={(e) => setForm({ ...form, recipientOrPartner: e.target.value })}
                className={fieldClass}
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[12px] font-medium text-[var(--muted)]">Key scope & terms</label>
              <textarea
                rows={4}
                required
                placeholder="Key scope, pricing, timeline, or terms to include..."
                value={form.details}
                onChange={(e) => setForm({ ...form, details: e.target.value })}
                className="w-full rounded-[10px] bg-[var(--vusani-stone)] text-[var(--text)] px-3.5 py-3 text-[16px] outline-none border-0"
              />
            </div>
            <button
              type="submit"
              disabled={generating}
              className="w-full h-[48px] rounded-[12px] bg-[var(--primary)] text-[var(--on-primary)] text-[16px] font-semibold disabled:opacity-60 cursor-pointer"
            >
              {generating ? 'Drafting document...' : 'Generate Document'}
            </button>
          </div>
        </form>

        <div className="space-y-2 pt-2">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
            Saved Documents ({(docs ?? []).length})
          </p>
          {(docs ?? []).length === 0 ? (
            <p className="text-[15px] text-[var(--muted)]">No saved documents yet.</p>
          ) : (
            <div className="max-h-56 overflow-y-auto text-[var(--text)] space-y-1">
              {(docs ?? []).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelected(d)}
                  className="w-full py-2.5 text-left text-[15px] cursor-pointer hover:opacity-80"
                  style={{
                    color: selected?.id === d.id ? 'var(--primary)' : 'var(--text)',
                    fontWeight: selected?.id === d.id ? 600 : 400,
                  }}
                >
                  {d.title}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="lg:col-span-7 space-y-4">
        {!selected ? (
          <p className="text-[15px] text-[var(--muted)] px-1 py-4">
            Generate or select a document to edit and export.
          </p>
        ) : (
          <div className="space-y-4">
            {selected.requiresLegalReview && (
              <p className="px-1 text-[13px] text-[var(--muted)]">
                Review drafted agreements and memorandums with a qualified legal practitioner before signing.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="text"
                value={selected.title}
                onChange={(e) => setSelected({ ...selected, title: e.target.value })}
                className="text-[20px] font-bold tracking-[-0.02em] bg-transparent border-0 flex-1 px-1 outline-none text-[var(--text)]"
              />
              <div className="flex items-center gap-3">
                <button type="button" onClick={handleSave} className="inline-flex items-center gap-1.5 px-4 h-[40px] rounded-[10px] bg-[var(--primary)] text-[var(--on-primary)] text-[15px] font-semibold cursor-pointer">
                  <Save className="w-4 h-4" /> Save
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportTextPDF(
                      selected.title,
                      `Document Type: ${selected.docType.toUpperCase()}`,
                      [{ heading: selected.title, body: selected.content }],
                      `${selected.title.replace(/\s+/g, '_')}.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1 text-[15px] font-semibold text-[var(--primary)] cursor-pointer"
                >
                  <Download className="w-4 h-4" /> PDF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportDocxDocument(
                      selected.title,
                      `Document Type: ${selected.docType.toUpperCase()}`,
                      [{ heading: selected.title, body: selected.content }],
                      `${selected.title.replace(/\s+/g, '_')}.docx`
                    )
                  }
                  className="inline-flex items-center gap-1 text-[15px] font-semibold text-[var(--primary)] cursor-pointer"
                >
                  <Download className="w-4 h-4" /> DOCX
                </button>
              </div>
            </div>

            <textarea
              rows={18}
              value={selected.content}
              onChange={(e) => setSelected({ ...selected, content: e.target.value })}
              className="w-full rounded-[12px] bg-[var(--vusani-stone)] text-[var(--text)] p-4 text-[16px] leading-relaxed font-sans outline-none border-0"
            />
          </div>
        )}
      </div>
    </div>
  );
};
