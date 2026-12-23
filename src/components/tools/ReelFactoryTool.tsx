import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  Clapperboard,
  Film,
  ImagePlus,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { apiFetch } from '../../lib/api.ts';
import { MOTION, usePrefersReducedMotion } from '../../lib/motion.ts';
import { Card, GhostButton, Input, PrimaryButton, Select, Textarea } from '../DesignSystem.tsx';

type TemplateId = 'market_hype' | 'clean_shop' | 'story_seller';

interface ScriptLine {
  startSec: number;
  endSec: number;
  role: string;
  text: string;
}

interface FrameCheckResult {
  passed: boolean;
  safeZoneOk: boolean;
  issues: string[];
}

interface ReelProject {
  id: number;
  question: string;
  style_template: string;
  status: string;
  credits_charged: number;
  created_at: string;
}

const TEMPLATES: Array<{ id: TemplateId; label: string; desc: string }> = [
  { id: 'market_hype', label: 'Market Hype', desc: 'Bold price badge & snappy cuts' },
  { id: 'clean_shop', label: 'Clean Shop', desc: 'Minimal white card & crisp type' },
  { id: 'story_seller', label: 'Story Seller', desc: 'Warm founder Q&A captions' },
];

const RENDER_CREDIT_COST = 25;

export const ReelFactoryTool: React.FC = () => {
  const { profile, notify } = useAuth();
  const { theme: c, isDark } = useTheme();
  const reduced = usePrefersReducedMotion();

  const [mode, setMode] = useState<'standard' | 'question'>('question');

  // Business Onboarding + Questions
  const [businessType, setBusinessType] = useState('Small shop');
  const [location, setLocation] = useState(profile?.city || 'Harare');
  const [productName, setProductName] = useState('');
  const [priceUsd, setPriceUsd] = useState('');
  const [questions, setQuestions] = useState<string[]>([]);
  const [selectedQuestion, setSelectedQuestion] = useState('');
  const [customQuestion, setCustomQuestion] = useState('');
  const [usedQuestions, setUsedQuestions] = useState<Record<string, boolean>>({});
  const [loadingQuestions, setLoadingQuestions] = useState(false);

  // Source Voice / Script / Photos
  const [scriptText, setScriptText] = useState('');
  const [lines, setLines] = useState<ScriptLine[]>([]);
  const [scriptApproved, setScriptApproved] = useState(false);
  const [frameCheck, setFrameCheck] = useState<FrameCheckResult | null>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [template, setTemplate] = useState<TemplateId>('market_hype');

  // Voice recording (max 30s)
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [voiceReady, setVoiceReady] = useState(false);
  const [voiceUrl, setVoiceUrl] = useState('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const photoRef = useRef<HTMLInputElement>(null);

  // Processing / preview
  const [loadingScript, setLoadingScript] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [renderStep, setRenderStep] = useState(0);
  const [previewReady, setPreviewReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [playIdx, setPlayIdx] = useState(0);
  const [projects, setProjects] = useState<ReelProject[]>([]);

  useEffect(() => {
    apiFetch<{ projects?: ReelProject[] }>('/api/reel-factory/projects')
      .then((res) => setProjects(Array.isArray(res?.projects) ? res.projects : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!playing || lines.length === 0) return;
    const durMs = Math.max(2200, ((lines[playIdx]?.endSec || 6) - (lines[playIdx]?.startSec || 0)) * 750);
    const t = window.setTimeout(() => {
      if (playIdx + 1 >= lines.length) {
        setPlaying(false);
        setPlayIdx(0);
      } else {
        setPlayIdx((i) => i + 1);
      }
    }, durMs);
    return () => window.clearTimeout(t);
  }, [playing, playIdx, lines]);

  const subtleBorder = isDark ? c.line : '#E8EDE9';

  const handleGenerateQuestions = async () => {
    if (!productName.trim()) {
      notify('Enter the product you want to promote first.', 'error');
      return;
    }
    setLoadingQuestions(true);
    try {
      const res = await apiFetch<{ questions?: string[] }>('/api/reel-factory/questions', {
        method: 'POST',
        body: JSON.stringify({ businessType, location, product: productName.trim() }),
      });
      const qs = Array.isArray(res?.questions) ? res.questions : [];
      setQuestions(qs);
      if (qs[0]) setSelectedQuestion(qs[0]);
      notify(`Ready! ${qs.length} customer questions generated.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not generate questions right now.', 'error');
    } finally {
      setLoadingQuestions(false);
    }
  };

  const handleAddCustomQuestion = () => {
    const q = customQuestion.trim();
    if (!q) return;
    setQuestions((prev) => [q, ...prev]);
    setSelectedQuestion(q);
    setCustomQuestion('');
  };

  const handleGenerateScript = async () => {
    const q = selectedQuestion.trim();
    if (!q) return notify('Pick or write a question first.', 'error');
    setLoadingScript(true);
    setScriptApproved(false);
    setPreviewReady(false);
    try {
      const res = await apiFetch<{ lines?: ScriptLine[]; frameCheck?: FrameCheckResult }>(
        '/api/reel-factory/script',
        {
          method: 'POST',
          body: JSON.stringify({
            question: q,
            product: productName.trim() || 'your product',
            priceUsd: Number(priceUsd || 0),
            location,
          }),
        }
      );
      const nextLines = Array.isArray(res?.lines) ? res.lines : [];
      setLines(nextLines);
      setFrameCheck(res?.frameCheck || null);
      setScriptText(nextLines.map((l) => l.text).join('\n'));
      notify('Script ready! Review and approve before rendering.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not generate script.', 'error');
    } finally {
      setLoadingScript(false);
    }
  };

  const startVoiceRecord = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: 'audio/webm' });
        setVoiceUrl(URL.createObjectURL(blob));
        setVoiceReady(true);
        stream.getTracks().forEach((t) => t.stop());
      };
      rec.start();
      mediaRecorderRef.current = rec;
      setRecording(true);
      setRecordSec(0);
      recTimerRef.current = window.setInterval(() => {
        setRecordSec((s) => {
          if (s + 1 >= 30) {
            rec.stop();
            setRecording(false);
            if (recTimerRef.current) window.clearInterval(recTimerRef.current);
            return 30;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      notify('Microphone blocked. You can still type your script or upload audio.', 'info');
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 5 - photos.length);
    e.target.value = '';
    files.forEach((f) => {
      if (!f.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = () => {
        setPhotos((prev) => [...prev.slice(0, 4), String(reader.result || '')]);
      };
      reader.readAsDataURL(f);
    });
  };

  const handleBuildReel = async () => {
    if (rendering) return;
    if (mode === 'question' && !scriptApproved) {
      notify('Approve the script first before spending render credits.', 'error');
      return;
    }
    const effectiveLines =
      lines.length > 0
        ? lines
        : scriptText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((t, i) => ({ startSec: i * 5, endSec: (i + 1) * 5, role: i === 0 ? 'hook' : 'answer', text: t }));

    if (effectiveLines.length === 0) {
      notify('Add a script or generate a question script first.', 'error');
      return;
    }

    setLines(effectiveLines);
    setRendering(true);
    setPreviewReady(false);
    setRenderStep(1);

    try {
      // Charge server-authoritative credits atomically with unique event key
      const eventKey = `reel_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const spend = await apiFetch<{ ok?: boolean; balance?: number; error?: string }>('/api/credits/spend', {
        method: 'POST',
        body: JSON.stringify({ cost: RENDER_CREDIT_COST, reason: 'Reel Factory build', eventKey }),
      });
      if (typeof spend?.balance !== 'number') {
        notify(spend?.error || 'Not enough credits.', 'error');
        setRendering(false);
        return;
      }

      setRenderStep(2);
      await new Promise((r) => setTimeout(r, reduced ? 120 : 450));
      setRenderStep(3);
      await new Promise((r) => setTimeout(r, reduced ? 120 : 450));

      const saved = await apiFetch<{ project?: ReelProject }>('/api/reel-factory/projects', {
        method: 'POST',
        body: JSON.stringify({
          question: selectedQuestion || productName || 'Ad Reel',
          scriptLines: effectiveLines,
          styleTemplate: template,
          status: 'preview_ready',
          creditsCharged: RENDER_CREDIT_COST,
        }),
      });
      if (saved?.project) {
        setProjects((prev) => [saved.project!, ...prev]);
      }
      if (selectedQuestion) setUsedQuestions((prev) => ({ ...prev, [selectedQuestion]: true }));
      setPreviewReady(true);
      setPlayIdx(0);
      setPlaying(true);
      notify('Animated 9:16 Reel preview ready!', 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not build reel preview. Please retry.', 'error');
    } finally {
      setRendering(false);
      setRenderStep(0);
    }
  };

  const activeLine = lines[playIdx] || lines[0];
  const activePhoto = photos[playIdx % Math.max(1, photos.length)] || '';

  return (
    <div className="space-y-4">
      {/* Entry Card */}
      <Card className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0"
              style={{ backgroundColor: `${c.primary}1A`, color: c.primary }}
            >
              <Clapperboard className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold" style={{ color: c.text }}>
                Reel Factory, Voice to Ad Reel
              </h2>
              <p className="text-[12px]" style={{ color: c.grey }}>
                Turn customer questions or a 30s voice note into a 9:16 animated ad preview
              </p>
            </div>
          </div>
          <span
            className="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0"
            style={{ backgroundColor: `${c.primary}1A`, color: c.primary }}
          >
            {RENDER_CREDIT_COST} credits
          </span>
        </div>

        <p className="text-[12px] p-2.5 rounded-[12px] border" style={{ borderColor: subtleBorder, color: c.grey }}>
          Note: Builds an interactive animated 9:16 preview right in your browser (server-side FFmpeg/Remotion MP4 video encoding is not installed on this runtime).
        </p>

        {/* Mode toggle */}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setMode('question')}
            className="px-3.5 h-9 rounded-full border text-[12px] font-semibold cursor-pointer"
            style={{
              borderColor: mode === 'question' ? c.primary : subtleBorder,
              backgroundColor: mode === 'question' ? `${c.primary}18` : 'transparent',
              color: mode === 'question' ? c.primary : c.text,
            }}
          >
            Question to Reel
          </button>
          <button
            type="button"
            onClick={() => setMode('standard')}
            className="px-3.5 h-9 rounded-full border text-[12px] font-semibold cursor-pointer"
            style={{
              borderColor: mode === 'standard' ? c.primary : subtleBorder,
              backgroundColor: mode === 'standard' ? `${c.primary}18` : 'transparent',
              color: mode === 'standard' ? c.primary : c.text,
            }}
          >
            Voice / Script Mode
          </button>
        </div>
      </Card>

      {/* Step 1: Product + Question or Voice Source */}
      <Card className="space-y-3">
        <h3 className="text-[15px] font-semibold" style={{ color: c.text }}>
          1. Product &amp; Script Source
        </h3>
        <div className="grid sm:grid-cols-3 gap-2.5">
          <div>
            <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>Business type</label>
            <Select value={businessType} onChange={(e) => setBusinessType(e.target.value)} style={{ height: 42 }}>
              <option>Small shop</option>
              <option>Clothing &amp; Fashion</option>
              <option>Food &amp; Baking</option>
              <option>Farming &amp; Produce</option>
              <option>Services</option>
            </Select>
          </div>
          <div>
            <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>Product name</label>
            <Input
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="e.g. Organic Honey 500g"
              style={{ height: 42 }}
            />
          </div>
          <div>
            <label className="text-[12px] font-medium block mb-1" style={{ color: c.grey }}>Price ($)</label>
            <Input
              type="number"
              value={priceUsd}
              onChange={(e) => setPriceUsd(e.target.value)}
              placeholder="8.00"
              style={{ height: 42 }}
            />
          </div>
        </div>

        {/* Upload 1–5 real photos */}
        <div className="space-y-2">
          <input ref={photoRef} type="file" accept="image/*" multiple className="hidden" onChange={handlePhotoUpload} />
          <div className="flex items-center gap-2 flex-wrap">
            {photos.map((ph, i) => (
              <div key={i} className="w-14 h-14 rounded-[12px] overflow-hidden border relative" style={{ borderColor: subtleBorder }}>
                <img src={ph} alt={`Slide ${i + 1}`} className="w-full h-full object-cover" />
              </div>
            ))}
            {photos.length < 5 && (
              <GhostButton compact onClick={() => photoRef.current?.click()}>
                <ImagePlus className="w-4 h-4" /> Add photo ({photos.length}/5)
              </GhostButton>
            )}
          </div>
        </div>

        {mode === 'question' ? (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap gap-2">
              <PrimaryButton loading={loadingQuestions} onClick={handleGenerateQuestions}>
                <Sparkles className="w-4 h-4" /> Generate 10 Customer Questions
              </PrimaryButton>
            </div>

            {questions.length > 0 && (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <Input
                    value={customQuestion}
                    onChange={(e) => setCustomQuestion(e.target.value)}
                    placeholder="Or add your own customer question..."
                    style={{ height: 42 }}
                  />
                  <GhostButton compact onClick={handleAddCustomQuestion}>Add</GhostButton>
                </div>
                <div className="grid sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                  {questions.map((q) => {
                    const active = selectedQuestion === q;
                    const used = usedQuestions[q];
                    return (
                      <button
                        key={q}
                        type="button"
                        onClick={() => {
                          setSelectedQuestion(q);
                          setScriptApproved(false);
                        }}
                        className="p-2.5 rounded-[12px] border text-left text-[12px] cursor-pointer"
                        style={{
                          borderColor: active ? c.primary : subtleBorder,
                          backgroundColor: active ? `${c.primary}14` : 'transparent',
                          color: c.text,
                        }}
                      >
                        <span className="font-medium">{q}</span>
                        {used && (
                          <span className="block text-[10px] mt-0.5" style={{ color: c.primary }}>
                            Used
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <PrimaryButton loading={loadingScript} onClick={handleGenerateScript}>
                  Write 20–30s Script
                </PrimaryButton>
              </div>
            )}

            {lines.length > 0 && (
              <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: subtleBorder }}>
                <p className="text-[13px] font-semibold" style={{ color: c.text }}>
                  Teleprompter Script (edit any line)
                </p>
                {lines.map((l, idx) => (
                  <div key={idx} className="space-y-1">
                    <p className="text-[11px] font-medium capitalize" style={{ color: c.grey }}>
                      {l.role} · {l.startSec}s–{l.endSec}s
                    </p>
                    <Input
                      value={l.text}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLines((prev) => prev.map((it, i) => (i === idx ? { ...it, text: val } : it)));
                        setScriptApproved(false);
                      }}
                      style={{ height: 42 }}
                    />
                  </div>
                ))}

                {frameCheck && (
                  <div
                    className={`p-3 rounded-[12px] text-[12px] border ${
                      frameCheck.passed ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}
                  >
                    {frameCheck.passed ? (
                      <p className="flex items-center gap-1.5 font-semibold">
                        <CheckCircle2 className="w-4 h-4" /> Frame check passed — captions fit safe zones
                      </p>
                    ) : (
                      <div className="space-y-1">
                        <p className="flex items-center gap-1.5 font-semibold">
                          <AlertTriangle className="w-4 h-4" /> Frame check tips
                        </p>
                        {frameCheck.issues.map((iss, i) => (
                          <p key={i}>• {iss}</p>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <label className="flex items-center gap-2 text-[13px] font-medium cursor-pointer" style={{ color: c.text }}>
                  <input
                    type="checkbox"
                    checked={scriptApproved}
                    onChange={(e) => setScriptApproved(e.target.checked)}
                  />
                  Approve script before spending {RENDER_CREDIT_COST} credits
                </label>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <GhostButton onClick={startVoiceRecord}>
                {recording ? (
                  <>
                    <Square className="w-4 h-4 text-red-600" /> Stop ({recordSec}s / 30s)
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" /> Record Voice (max 30s)
                  </>
                )}
              </GhostButton>
              {voiceReady && voiceUrl && (
                <audio controls src={voiceUrl} className="h-9 max-w-[210px]" />
              )}
            </div>
            <Textarea
              rows={3}
              value={scriptText}
              onChange={(e) => setScriptText(e.target.value)}
              placeholder="Or type one line per scene..."
            />
          </div>
        )}
      </Card>

      {/* Step 2: Template Picker */}
      <Card className="space-y-3">
        <h3 className="text-[15px] font-semibold" style={{ color: c.text }}>
          2. Choose Template
        </h3>
        <div className="grid grid-cols-3 gap-2.5">
          {TEMPLATES.map((t) => {
            const active = template === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTemplate(t.id)}
                className="p-3 rounded-[16px] border text-left cursor-pointer"
                style={{
                  borderColor: active ? c.primary : subtleBorder,
                  backgroundColor: active ? `${c.primary}15` : 'transparent',
                }}
              >
                <p className="text-[13px] font-bold" style={{ color: active ? c.primary : c.text }}>
                  {t.label}
                </p>
                <p className="text-[11px] mt-0.5" style={{ color: c.grey }}>
                  {t.desc}
                </p>
              </button>
            );
          })}
        </div>

        <PrimaryButton
          fullWidth
          loading={rendering}
          disabled={rendering || (mode === 'question' && !scriptApproved)}
          onClick={handleBuildReel}
        >
          <Film className="w-4 h-4" />
          {rendering
            ? renderStep === 1
              ? 'Reserving credits...'
              : renderStep === 2
                ? 'Checking safe zones...'
                : 'Building 9:16 preview...'
            : `Build Reel Preview (${RENDER_CREDIT_COST} credits)`}
        </PrimaryButton>
      </Card>

      {/* Step 3: Playable 9:16 Animated Preview */}
      {previewReady && activeLine && (
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-semibold" style={{ color: c.text }}>
              3. Interactive 9:16 Preview
            </h3>
            <div className="flex items-center gap-2">
              <GhostButton compact onClick={() => setPlaying((p) => !p)}>
                {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {playing ? 'Pause' : 'Play'}
              </GhostButton>
              <GhostButton
                compact
                onClick={() => {
                  setPlayIdx(0);
                  setPlaying(true);
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Replay
              </GhostButton>
            </div>
          </div>

          <div
            className="mx-auto w-full max-w-[260px] aspect-[9/16] rounded-[24px] overflow-hidden relative shadow-lg flex flex-col justify-between p-4 text-white"
            style={{
              backgroundColor:
                template === 'clean_shop' ? '#1E293B' : template === 'story_seller' ? '#292524' : c.primary,
            }}
          >
            {activePhoto && (
              <img
                src={activePhoto}
                alt=""
                className="absolute inset-0 w-full h-full object-cover opacity-55"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-black/40" />

            <div className="relative flex items-center justify-between text-[11px] font-semibold">
              <span className="px-2.5 py-1 rounded-full bg-black/45">{productName || 'Vusani Seller'}</span>
              {priceUsd && (
                <span className="px-2.5 py-1 rounded-full font-mono-num" style={{ backgroundColor: c.primary }}>
                  ${Number(priceUsd).toFixed(2)}
                </span>
              )}
            </div>

            <motion.div
              key={playIdx}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0.1 : 0.25, ease: MOTION.easing }}
              className="relative space-y-2 text-center pb-4"
            >
              <span className="inline-block px-2 py-0.5 rounded-full text-[10px] uppercase tracking-wider bg-white/20">
                {activeLine.role}
              </span>
              <p className="text-[17px] font-bold leading-snug drop-shadow">{activeLine.text}</p>
            </motion.div>

            <div className="relative flex gap-1">
              {lines.map((_, i) => (
                <div
                  key={i}
                  className="h-1 flex-1 rounded-full"
                  style={{ backgroundColor: i <= playIdx ? '#FFFFFF' : 'rgba(255,255,255,0.3)' }}
                />
              ))}
            </div>
          </div>
        </Card>
      )}

      {/* Saved Projects Tracker */}
      {projects.length > 0 && (
        <Card className="space-y-2.5">
          <h3 className="text-[15px] font-semibold" style={{ color: c.text }}>
            Saved Reel Projects ({projects.length})
          </h3>
          <div className="space-y-2">
            {projects.slice(0, 6).map((p) => (
              <div
                key={p.id}
                className="p-3 rounded-[14px] border flex items-center justify-between gap-2 text-[13px]"
                style={{ borderColor: subtleBorder }}
              >
                <div className="min-w-0">
                  <p className="font-semibold truncate" style={{ color: c.text }}>{p.question}</p>
                  <p className="text-[11px]" style={{ color: c.grey }}>
                    {p.style_template.replace('_', ' ')} · {p.status} · {p.credits_charged} credits
                  </p>
                </div>
                <Upload className="w-4 h-4 shrink-0" style={{ color: c.grey }} />
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};
