import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Building2,
  Cookie,
  FileText,
  Layers,
  RefreshCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { ENTER_TRANSITION, FAST_TRANSITION } from '../lib/motion.ts';
import { VusaniDigitalLogo } from './VusaniLogo.tsx';

export type LegalTab = 'privacy' | 'terms' | 'refunds' | 'cookies' | 'sdks' | 'business';

const TABS: Array<{ id: LegalTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'privacy', label: 'Privacy Policy', icon: ShieldCheck },
  { id: 'terms', label: 'Terms of Service', icon: FileText },
  { id: 'refunds', label: 'Refund Policy', icon: RefreshCcw },
  { id: 'cookies', label: 'Cookies & Storage', icon: Cookie },
  { id: 'sdks', label: 'Third-Party SDKs', icon: Layers },
  { id: 'business', label: 'Business Details', icon: Building2 },
];

interface LegalViewProps {
  initialTab?: LegalTab;
  onClose?: () => void;
  compact?: boolean;
}

export const LegalView: React.FC<LegalViewProps> = ({ initialTab, onClose, compact = false }) => {
  const { theme: c } = useTheme();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const paramTab = searchParams.get('tab') as LegalTab | null;
  const resolvedInitial: LegalTab =
    initialTab && TABS.some((t) => t.id === initialTab)
      ? initialTab
      : paramTab && TABS.some((t) => t.id === paramTab)
        ? paramTab
        : 'privacy';

  const [tab, setTab] = useState<LegalTab>(resolvedInitial);

  const handleBack = () => {
    if (onClose) {
      onClose();
      return;
    }
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={ENTER_TRANSITION}
      className={compact ? 'space-y-4' : 'max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-5 pb-28'}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {!onClose && (
            <button
              type="button"
              onClick={handleBack}
              aria-label="Go back"
              style={{ borderColor: c.line, color: c.text }}
              className="min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 shrink-0 transition-colors duration-200 ease-out"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold truncate" style={{ color: c.text }}>
              Legal, Privacy &amp; Trust
            </h1>
            <p className="text-xs sm:text-sm" style={{ color: c.grey }}>
              Plain-language policies for [BUSINESS NAME]
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal policy viewer"
            style={{ borderColor: c.line, color: c.text }}
            className="min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 shrink-0 transition-colors duration-200 ease-out"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Horizontal Tabs */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1" role="tablist" aria-label="Legal documents">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <motion.button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              whileTap={{ scale: 0.96 }}
              transition={FAST_TRANSITION}
              onClick={() => setTab(t.id)}
              style={{
                backgroundColor: active ? c.primary : c.card,
                color: active ? c.onPrimary : c.text,
                borderColor: active ? c.primary : c.line,
              }}
              className="min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-200 ease-out"
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{t.label}</span>
            </motion.button>
          );
        })}
      </div>

      {/* Policy Body */}
      <motion.div
        key={tab}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={FAST_TRANSITION}
        style={{ backgroundColor: c.card, borderColor: c.line, color: c.text }}
        className="rounded-2xl border p-5 sm:p-6 space-y-5 text-sm leading-relaxed"
      >
        {tab === 'privacy' && (
          <>
            <header className="space-y-1 border-b pb-3" style={{ borderColor: c.line }}>
              <h2 className="font-display text-lg font-bold">Privacy Policy</h2>
              <p className="text-xs" style={{ color: c.grey }}>
                Operator: [BUSINESS NAME] · Contact: [EMAIL] · Last updated: [DATE]
              </p>
            </header>

            <section className="space-y-1.5">
              <h3 className="font-bold">1. Data We Collect</h3>
              <p style={{ color: c.grey }}>
                We collect account details you provide at signup (display name, email, hashed password, chosen role as Buyer or Seller, and consent timestamps), business plans and ledger records you enter, marketplace listings and orders, uploaded tutorial reels and comments, and optional profile preferences (city, country, bio).
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">2. Location for Delivery</h3>
              <p style={{ color: c.grey }}>
                When delivery coordinates or addresses are used for an order, they are restricted strictly to fulfilling that order by internal [BUSINESS NAME] delivery staff. Sellers do not receive exact buyer GPS coordinates or live rider tracking positions.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">3. Camera, Photos &amp; Media Uploads</h3>
              <p style={{ color: c.grey }}>
                If you grant permission, you may upload product photos or short tutorial videos (reels). Uploaded files are validated server-side for genuine image or video file signatures. You must own the rights or have permission to upload any media you publish.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">4. Payments via Paynow &amp; EcoCash</h3>
              <p style={{ color: c.grey }}>
                Payments for orders and paid reels are processed through Paynow / EcoCash server-side verification. We never store raw EcoCash PINs or full card numbers inside the app. Payment references, status, and receipt codes are stored so we can confirm orders and support refunds or legal bookkeeping.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">5. AI Partner Chat Data</h3>
              <p style={{ color: c.grey }}>
                Messages sent to the AI Partner are sent to the server-side AI endpoint solely to generate business guidance and learning answers. The AI assistant cannot issue refunds, unlock paid reels, change prices, or access secret keys. Do not submit sensitive passwords, bank PINs, or national ID numbers in AI chat.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">6. Third Parties &amp; Data Rights</h3>
              <p style={{ color: c.grey }}>
                We share only the minimum necessary data with infrastructure providers required to operate the service (PostgreSQL hosting, optional Supabase authentication fallback, Paynow/EcoCash payment gateway, Google Maps Platform when map services are enabled, and the server-side AI provider). Under Settings &gt; Legal &amp; Privacy you can unsubscribe from marketing messages, export a JSON copy of your account data, or request account deletion. Certain order and payment records are retained only as required by applicable tax and financial law.
              </p>
            </section>
          </>
        )}

        {tab === 'terms' && (
          <>
            <header className="space-y-1 border-b pb-3" style={{ borderColor: c.line }}>
              <h2 className="font-display text-lg font-bold">Terms of Service</h2>
              <p className="text-xs" style={{ color: c.grey }}>
                Service operated by [BUSINESS NAME] · Enquiries: [EMAIL]
              </p>
            </header>

            <section className="space-y-1.5">
              <h3 className="font-bold">1. Accounts &amp; Roles</h3>
              <p style={{ color: c.grey }}>
                Users register as either a <strong>Buyer</strong> or a <strong>Seller</strong> and must confirm they meet the minimum age requirement (18+, or with parent/guardian consent where permitted by law). Accounts cannot self-assign admin or rider privileges. You are responsible for safeguarding your login credentials.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">2. Buyer Rules</h3>
              <p style={{ color: c.grey }}>
                Buyers must provide accurate delivery instructions and complete legitimate payments through official server-verified checkout flows. Prices, delivery fees, and total amounts are calculated by the server at checkout and disclosed upfront with no hidden charges.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">3. Seller Rules &amp; Content Ownership</h3>
              <p style={{ color: c.grey }}>
                Sellers must accurately describe products, maintain real stock counts, prepare paid orders promptly, and mark them <em>Ready for Vusani pickup</em> when packed. By uploading any product photo or tutorial reel, you confirm you own the content or have legal permission to publish and sell it.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">4. Vusani Delivery &amp; 10% Seller Delivery Bonus</h3>
              <p style={{ color: c.grey }}>
                Deliveries are fulfilled solely by internal [BUSINESS NAME] riders assigned via admin operations. Where a delivery fee applies, the seller receives the product amount plus a <strong>10% bonus of the delivery fee</strong>, while [BUSINESS NAME] retains the remaining 90% of the delivery fee to operate rider dispatch. Example: Product $10.00 + Delivery $2.00 = Customer pays $12.00; Seller gets $10.20 ($10.00 + $0.20 bonus); [BUSINESS NAME] keeps $1.80 delivery.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">5. Prohibited Items &amp; Content</h3>
              <p style={{ color: c.grey }}>
                Illegal goods, counterfeit products, weapons, controlled substances, stolen property, scam schemes, explicit abuse, copyright-infringing uploads, and attempts to exploit pricing, payments, or other users&apos; accounts are strictly prohibited.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">6. Suspension &amp; Enforcement</h3>
              <p style={{ color: c.grey }}>
                [BUSINESS NAME] may suspend or terminate accounts that violate these terms, engage in fraud, abuse staff or users, or repeatedly fail to fulfill paid orders. Disputed suspensions may be appealed via [EMAIL] during [SUPPORT HOURS].
              </p>
            </section>
          </>
        )}

        {tab === 'refunds' && (
          <>
            <header className="space-y-1 border-b pb-3" style={{ borderColor: c.line }}>
              <h2 className="font-display text-lg font-bold">Refund Policy</h2>
              <p className="text-xs" style={{ color: c.grey }}>
                Submit refund requests to [EMAIL] or [PHONE]
              </p>
            </header>

            <section className="space-y-1.5">
              <h3 className="font-bold">1. Eligible Marketplace Refunds</h3>
              <ul className="list-disc pl-5 space-y-1" style={{ color: c.grey }}>
                <li><strong>Undelivered order:</strong> Confirmed paid order that was never dispatched or delivered.</li>
                <li><strong>Wrong item delivered:</strong> Product delivered materially differs from the confirmed listing.</li>
                <li><strong>Damaged item on arrival:</strong> Product arrives broken or unusable before customer acceptance (report within 48 hours with photo evidence).</li>
              </ul>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">2. Paid Reels &amp; Digital Content</h3>
              <p style={{ color: c.grey }}>
                If a paid tutorial reel fails to unlock after server-confirmed payment or the media is corrupt/unavailable, [BUSINESS NAME] will either unlock the content promptly or issue a full refund of the reel price.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">3. Refund Method &amp; Timeframe</h3>
              <p style={{ color: c.grey }}>
                Approved refunds are returned via the original payment method (EcoCash / Paynow mobile money or bank transfer where applicable). Review typically completes within <strong>[3–5 business days]</strong>, and settlement depends on your payment provider.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">4. Review &amp; Final Decision</h3>
              <p style={{ color: c.grey }}>
                To protect both buyers and sellers, [BUSINESS NAME] reviews payment references, dispatch logs, delivery confirmation, and submitted evidence before approving or declining a refund. Final dispute decisions are communicated in writing via [EMAIL].
              </p>
            </section>
          </>
        )}

        {tab === 'cookies' && (
          <>
            <header className="space-y-1 border-b pb-3" style={{ borderColor: c.line }}>
              <h2 className="font-display text-lg font-bold">Cookie &amp; Local Storage Policy</h2>
              <p className="text-xs" style={{ color: c.grey }}>
                No hidden advertising trackers or cross-site ad pixels
              </p>
            </header>

            <section className="space-y-1.5">
              <h3 className="font-bold">1. Strictly Necessary Session Cookie</h3>
              <p style={{ color: c.grey }}>
                When signed in to the server, an HTTP-only session cookie is used solely to keep your session authenticated and protect against unauthorized access.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">2. Browser &amp; Mobile Local Storage</h3>
              <p style={{ color: c.grey }}>
                To support offline use on low-data connections, the app stores your theme preference, chosen app tabs, business ledger cache, and pending offline sync queue in local device storage. You can clear non-essential cache anytime under Settings.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className="font-bold">3. Marketing Preferences</h3>
              <p style={{ color: c.grey }}>
                Marketing communications are strictly opt-in (unticked at signup) and separate from essential transactional receipts and order updates. You can turn marketing opt-in off anytime in Settings &gt; Legal &amp; Privacy.
              </p>
            </section>
          </>
        )}

        {tab === 'sdks' && (
          <>
            <header className="space-y-1 border-b pb-3" style={{ borderColor: c.line }}>
              <h2 className="font-display text-lg font-bold">Third-Party SDKs &amp; Services</h2>
              <p className="text-xs" style={{ color: c.grey }}>
                Transparent inventory of external services used or integrated
              </p>
            </header>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b" style={{ borderColor: c.line, color: c.grey }}>
                    <th className="py-2 pr-3 font-semibold">Service / SDK</th>
                    <th className="py-2 pr-3 font-semibold">Purpose</th>
                    <th className="py-2 font-semibold">Secret / Key Handling</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: c.line }}>
                  <tr>
                    <td className="py-2.5 pr-3 font-semibold">PostgreSQL + Drizzle</td>
                    <td className="py-2.5 pr-3" style={{ color: c.grey }}>Primary user, listing, order, and reel database</td>
                    <td className="py-2.5" style={{ color: c.grey }}>Server-side only (`DATABASE_URL`)</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-semibold">Paynow / EcoCash</td>
                    <td className="py-2.5 pr-3" style={{ color: c.grey }}>Server-verified checkout and reel unlocks</td>
                    <td className="py-2.5" style={{ color: c.grey }}>Server-side only (never in app bundle)</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-semibold">Server-side AI Provider</td>
                    <td className="py-2.5 pr-3" style={{ color: c.grey }}>Business planning and learning Q&amp;A</td>
                    <td className="py-2.5" style={{ color: c.grey }}>Server-side proxy only</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-semibold">Supabase (Optional)</td>
                    <td className="py-2.5 pr-3" style={{ color: c.grey }}>Optional client auth fallback if configured</td>
                    <td className="py-2.5" style={{ color: c.grey }}>Public anon key only (`VITE_SUPABASE_ANON_KEY`)</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-semibold">Google Maps Platform</td>
                    <td className="py-2.5 pr-3" style={{ color: c.grey }}>Optional maps/location tooling (UI currently disabled)</td>
                    <td className="py-2.5" style={{ color: c.grey }}>Restricted client key if enabled</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-semibold">React, Vite, Motion, Lucide</td>
                    <td className="py-2.5 pr-3" style={{ color: c.grey }}>UI rendering, transitions, and icons</td>
                    <td className="py-2.5" style={{ color: c.grey }}>Open-source UI libraries (no tracking)</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'business' && (
          <>
            <header className="space-y-2.5 border-b pb-3.5" style={{ borderColor: c.line }}>
              <div data-keep-light="true" className="inline-flex items-center px-3 py-2 rounded-xl bg-white border border-[var(--border)]">
                <VusaniDigitalLogo height={34} />
              </div>
              <h2 className="font-display text-lg font-bold">Business Details &amp; Support Contact</h2>
              <p className="text-xs" style={{ color: c.grey }}>
                Replace the bracketed placeholders below with your verified registered details before public launch.
              </p>
            </header>

            <dl className="grid sm:grid-cols-2 gap-4 text-sm">
              <div className="p-3.5 rounded-xl border" style={{ borderColor: c.line }}>
                <dt className="text-xs font-semibold" style={{ color: c.grey }}>Registered Name</dt>
                <dd className="font-semibold mt-1">Vusani Youth Movement</dd>
              </div>
              <div className="p-3.5 rounded-xl border" style={{ borderColor: c.line }}>
                <dt className="text-xs font-semibold" style={{ color: c.grey }}>Location</dt>
                <dd className="font-semibold mt-1">Harare, Zimbabwe</dd>
              </div>
              <div className="p-3.5 rounded-xl border" style={{ borderColor: c.line }}>
                <dt className="text-xs font-semibold" style={{ color: c.grey }}>Support Email</dt>
                <dd className="font-semibold mt-1">
                  <a href="mailto:Vusaniyouthmovement@gmail.com" className="hover:underline">
                    Vusaniyouthmovement@gmail.com
                  </a>
                </dd>
              </div>
              <div className="p-3.5 rounded-xl border" style={{ borderColor: c.line }}>
                <dt className="text-xs font-semibold" style={{ color: c.grey }}>Support Phone</dt>
                <dd className="font-semibold mt-1 space-y-0.5 font-mono-num">
                  <div>
                    <a href="tel:+263782216626" className="hover:underline">+263 78 221 6626</a>
                  </div>
                  <div>
                    <a href="tel:+263775839686" className="hover:underline">+263 77 583 9686</a>
                  </div>
                </dd>
              </div>
              <div className="p-3.5 rounded-xl border sm:col-span-2" style={{ borderColor: c.line }}>
                <dt className="text-xs font-semibold" style={{ color: c.grey }}>Support Hours</dt>
                <dd className="font-semibold mt-1">Mon–Fri, 08:00–17:00 CAT</dd>
              </div>
            </dl>
          </>
        )}
      </motion.div>
    </motion.div>
  );
};

export default LegalView;
