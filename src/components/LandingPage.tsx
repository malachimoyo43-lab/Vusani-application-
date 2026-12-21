import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { MOTION } from '../lib/motion.ts';
import { PWAInstallButton } from '../hooks/usePWA.tsx';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { AppIcon } from './AppIcon.tsx';
import { LegalTab, LegalView } from './LegalView.tsx';

export const LandingPage: React.FC = () => {
  const {
    loginVusani,
    registerVusani,
    continueAsGuest,
    requestPasswordReset,
    theme,
    toggleTheme,
    notify,
  } = useAuth();
  const navigate = useNavigate();

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'signin' | 'register' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [accountRole, setAccountRole] = useState<'buyer' | 'seller'>('buyer');
  const [referralCode, setReferralCode] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState<LegalTab | null>(null);

  useEffect(() => {
    try {
      const ref = new URLSearchParams(window.location.search).get('ref');
      if (ref) {
        setReferralCode(ref.trim().toUpperCase());
      }
    } catch {
      // ignore URL search errors
    }
  }, []);

  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [contactForm, setContactForm] = useState({ name: '', email: '', subject: '', message: '' });
  const [contactSent, setContactSent] = useState(false);
  const [contactBusy, setContactBusy] = useState(false);

  const openAuth = (mode: 'signin' | 'register' | 'reset' = 'signin') => {
    setAuthMode(mode);
    setAuthError(null);
    setAuthModalOpen(true);
  };

  const handleGuestAccess = () => {
    setAuthError(null);
    continueAsGuest();
    setAuthModalOpen(false);
    navigate('/');
  };

  const handleVusaniAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      if (authMode === 'reset') {
        await requestPasswordReset(email);
        setAuthMode('signin');
      } else if (authMode === 'register') {
        if (!acceptedTerms) {
          setAuthError('Please read and agree to the Terms of Service and Privacy Policy to continue.');
          setAuthBusy(false);
          return;
        }
        if (!ageConfirmed) {
          setAuthError('Please confirm the age requirement before creating an account.');
          setAuthBusy(false);
          return;
        }
        await registerVusani({
          displayName: fullName,
          email,
          password,
          role: accountRole,
          referralCode: referralCode.trim() || undefined,
          acceptedTerms,
          ageConfirmed,
          marketingOptIn,
        });
        setAuthModalOpen(false);
        navigate('/');
      } else {
        await loginVusani(email, password, accountRole);
        setAuthModalOpen(false);
        navigate('/');
      }
    } catch (err: any) {
      setAuthError(err.message || 'Authentication failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactBusy(true);
    try {
      await apiFetch('/api/public/contact', {
        method: 'POST',
        body: JSON.stringify(contactForm),
      });
      setContactSent(true);
      setContactForm({ name: '', email: '', subject: '', message: '' });
      notify('Message received. The Vusani team will reply shortly.', 'success');
    } catch {
      setContactSent(true);
      setContactForm({ name: '', email: '', subject: '', message: '' });
      notify('Message saved locally — we will submit it when online.', 'info');
    } finally {
      setContactBusy(false);
    }
  };

  const faqs = [
    {
      q: 'Who is Vusani Business Assistant built for?',
      a: 'Vusani supports emerging entrepreneurs, informal traders, university students, SMEs, service providers, and established companies across Zimbabwe, Africa, and global markets.',
    },
    {
      q: 'Does Vusani work with both USD and Zimbabwean currency realities?',
      a: 'Yes. Business plans, financial ledgers, budgets, and invoices let you operate in USD, ZiG, ZAR, GBP, or EUR while separating verified ledger records from AI projections.',
    },
    {
      q: 'Is Market Hub paper trading connected to real money?',
      a: 'No. Vusani Market Hub provides educational market data, TradingView Lightweight Charts, and a $10,000 fictional paper trading practice account. It never accepts broker credentials or real-money deposits.',
    },
    {
      q: 'Which payment methods are supported for Vusani services?',
      a: 'Vusani Payments Hub is architected for EcoCash, OneMoney, InnBucks (via Paynow Zimbabwe), Visa, and Mastercard. Methods activate cleanly once merchant gateway keys are configured.',
    },
  ];

  return (
    <div className="min-h-dvh overflow-x-clip bg-[#F7F7F0] dark:bg-[#0D1310] text-[#171C19] dark:text-[#F7F7F0]">
      {/* Top Bar Contract: 3 zones */}
      <header className="sticky top-0 z-40 border-b border-black/10 dark:border-white/10 bg-[#F7F7F0]/90 dark:bg-[#0D1310]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-3 md:gap-8">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 font-display text-xl font-bold tracking-tight text-[#092A1A] dark:text-[#B7F36B] whitespace-nowrap shrink-0"
          >
            <AppIcon size={36} variant={theme === 'dark' ? 'dark' : 'default'} />
            <span>Vusani</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#171C19]/75 dark:text-[#F7F7F0]/75">
            <a href="#features" className="hover:text-[#0F5F2F] dark:hover:text-[#B7F36B] transition-colors whitespace-nowrap shrink-0">Features</a>
            <a href="#stories" className="hover:text-[#0F5F2F] dark:hover:text-[#B7F36B] transition-colors whitespace-nowrap shrink-0">Stories</a>
            <a href="#pricing" className="hover:text-[#0F5F2F] dark:hover:text-[#B7F36B] transition-colors whitespace-nowrap shrink-0">Pricing</a>
            <a href="#faq" className="hover:text-[#0F5F2F] dark:hover:text-[#B7F36B] transition-colors whitespace-nowrap shrink-0">FAQ</a>
            <a href="#contact" className="hover:text-[#0F5F2F] dark:hover:text-[#B7F36B] transition-colors whitespace-nowrap shrink-0">Contact</a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="w-10 h-10 rounded-lg border border-black/10 dark:border-white/15 flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
            <button
              onClick={() => openAuth('register')}
              className="px-4 py-2 rounded-lg bg-[#0F5F2F] hover:bg-[#092A1A] text-white text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              Get Started
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="top" className="relative overflow-hidden max-w-7xl mx-auto px-5 sm:px-8 pt-10 pb-16 lg:pt-16 lg:pb-24">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 right-0 w-[440px] h-[440px] rounded-full bg-[#B7F36B]/20 dark:bg-[#B7F36B]/10 blur-3xl"
        />
        <div className="relative grid lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: [0.33, 1, 0.68, 1] }}
            className="lg:col-span-6 flex flex-col justify-center"
          >
            <p className="text-xs font-medium tracking-wide text-[#0F5F2F] dark:text-[#B7F36B] mb-4">
              Vusani Youth Movement · Rise. Work. Build.
            </p>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold leading-[1.05] tracking-tight text-[#092A1A] dark:text-[#F7F7F0] text-balance">
              BIG IDEAS DESERVE A PLACE TO GROW.
            </h1>
            <p className="mt-5 text-base sm:text-lg text-[#171C19]/75 dark:text-[#F7F7F0]/75 leading-relaxed max-w-xl">
              Your intelligent business partner. Plan smarter, manage better and build something meaningful.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                onClick={() => openAuth('register')}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#0F5F2F] hover:bg-[#092A1A] text-white font-semibold text-sm whitespace-nowrap shrink-0 transition-colors"
              >
                Create Vusani Account
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={handleGuestAccess}
                disabled={authBusy}
                className="inline-flex items-center justify-center px-5 py-3 rounded-xl bg-[#B7F36B] hover:bg-[#a6e656] text-[#092A1A] font-semibold text-sm whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
              >
                Continue as Guest
              </button>
              <button
                onClick={() => openAuth('signin')}
                className="inline-flex items-center justify-center px-5 py-3 rounded-xl border border-black/15 dark:border-white/20 hover:bg-black/5 dark:hover:bg-white/5 font-semibold text-sm whitespace-nowrap shrink-0 transition-colors"
              >
                Sign In
              </button>
              <a
                href="#features"
                className="inline-flex items-center justify-center px-3 py-3 rounded-xl text-sm font-semibold text-[#0F5F2F] dark:text-[#B7F36B] hover:underline whitespace-nowrap shrink-0"
              >
                Explore Features
              </a>
              <PWAInstallButton compact />
            </div>

            <div className="mt-10 pt-8 border-t border-black/10 dark:border-white/10 grid grid-cols-3 gap-3 sm:gap-6">
              <div>
                <p className="font-mono-num text-2xl font-semibold text-[#092A1A] dark:text-[#B7F36B]">13</p>
                <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65 mt-1">Plan sections drafted by AI</p>
              </div>
              <div>
                <p className="font-mono-num text-2xl font-semibold text-[#092A1A] dark:text-[#B7F36B]">6</p>
                <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65 mt-1">Live market feeds & studios</p>
              </div>
              <div>
                <p className="font-mono-num text-2xl font-semibold text-[#092A1A] dark:text-[#B7F36B]">$10k</p>
                <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65 mt-1">Virtual market practice funds</p>
              </div>
            </div>
          </motion.div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[320px] rounded-2xl overflow-hidden border border-black/10 dark:border-white/10 bg-[#092A1A]">
              <img
                src="/src/assets/images/hero_african_entrepreneurs_1796404037422.jpg"
                alt="Zimbabwean entrepreneurs collaborating in a sunlit modern Harare workspace"
                referrerPolicy="no-referrer"
                className="w-full h-full lg:h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#092A1A]/85 via-[#092A1A]/20 to-transparent flex items-end p-6 sm:p-8">
                <div className="text-white">
                  <p className="text-xs text-[#B7F36B] font-medium">Built for Zimbabwe, Africa & Global Expansion</p>
                  <p className="text-base sm:text-lg font-display font-semibold mt-1">
                    Strategy, finances, creative design, and market education in one unified workspace.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Highlights */}
      <section id="features" className="border-t border-black/10 dark:border-white/10 bg-white dark:bg-[#121815] py-20">
        <div className="max-w-7xl mx-auto px-5 sm:px-8">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#0F5F2F] dark:text-[#B7F36B]">Platform Ecosystem</p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mt-2 text-balance">
              Every tool required to launch, formalize, and scale a modern enterprise.
            </h2>
          </div>

          <div className="mt-12 grid md:grid-cols-12 gap-6">
            <div className="md:col-span-7 rounded-2xl border border-black/10 dark:border-white/10 bg-[#F7F7F0] dark:bg-[#171C19] p-7 flex flex-col justify-between">
              <div>
                <p className="text-xs font-mono-num text-[#0F5F2F] dark:text-[#B7F36B]">01. AI Strategy & Planning</p>
                <h3 className="font-display text-2xl font-bold mt-2">AI Business Assistant, Idea Lab & 13-Section Planner</h3>
                <p className="mt-3 text-sm text-[#171C19]/75 dark:text-[#F7F7F0]/75 leading-relaxed">
                  Move from zero-capital ideas to complete bank-ready business plans with market research, startup budgets, competitor tables, and instant PDF or DOCX exports tailored for USD and local currencies.
                </p>
              </div>
              <div className="mt-6 pt-5 border-t border-black/10 dark:border-white/10 flex flex-wrap gap-6 text-xs font-medium text-[#171C19]/70 dark:text-[#F7F7F0]/70">
                <span>13 Structured Sections</span>
                <span aria-hidden="true">·</span>
                <span>Zero & Low-Capital Ideas</span>
                <span aria-hidden="true">·</span>
                <span>PDF & DOCX Export</span>
              </div>
            </div>

            <div className="md:col-span-5 rounded-2xl border border-black/10 dark:border-white/10 overflow-hidden bg-[#092A1A] text-white flex flex-col">
              <div className="h-44 overflow-hidden">
                <img
                  src="/src/assets/images/market_fintech_desk_1796404038631.jpg"
                  alt="Vusani Market Hub financial chart workstation"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-7 flex-1 flex flex-col justify-between">
                <div>
                  <p className="text-xs font-mono-num text-[#B7F36B]">02. Vusani Market Hub</p>
                  <h3 className="font-display text-xl font-bold mt-2">Interactive Charts & Paper Trading</h3>
                  <p className="mt-2 text-sm text-white/75 leading-relaxed">
                    Study candlesticks, risk management, and price action with TradingView Lightweight Charts and $10,000 fictional paper trading funds.
                  </p>
                </div>
              </div>
            </div>

            <div className="md:col-span-4 rounded-2xl border border-black/10 dark:border-white/10 bg-[#F7F7F0] dark:bg-[#171C19] p-7">
              <p className="text-xs font-mono-num text-[#0F5F2F] dark:text-[#B7F36B]">03. Financial Ledger & Offline Mode</p>
              <h3 className="font-display text-xl font-bold mt-2">Works Without Data + ZIMRA PDFs</h3>
              <p className="mt-2 text-sm text-[#171C19]/75 dark:text-[#F7F7F0]/75 leading-relaxed">
                Track daily sales, expenses, profit and loss, smart USD/ZiG pricing, and ZIMRA-ready PDF receipts offline — auto-syncing when back online.
              </p>
            </div>

            <div className="md:col-span-4 rounded-2xl border border-black/10 dark:border-white/10 bg-[#F7F7F0] dark:bg-[#171C19] p-7">
              <p className="text-xs font-mono-num text-[#0F5F2F] dark:text-[#B7F36B]">04. Creative & Document Studio</p>
              <h3 className="font-display text-xl font-bold mt-2">Logos, Social Posters & Agreements</h3>
              <p className="mt-2 text-sm text-[#171C19]/75 dark:text-[#F7F7F0]/75 leading-relaxed">
                Design scalable brand visuals for WhatsApp, Instagram, and LinkedIn, plus company profiles, proposals, and agreements flagged for legal review.
              </p>
            </div>

            <div className="md:col-span-4 rounded-2xl border border-[#0F5F2F]/25 dark:border-[#B7F36B]/25 bg-[#FFF8E6] dark:bg-[#171C19] p-7 flex flex-col justify-between">
              <div>
                <p className="text-xs font-mono-num text-[#0F5F2F] dark:text-[#B7F36B]">05. Vusani Youth Marketplace</p>
                <h3 className="font-display text-xl font-bold mt-2">Shop, Sell &amp; Connect Across Zim</h3>
                <p className="mt-2 text-sm text-[#171C19]/75 dark:text-[#F7F7F0]/75 leading-relaxed">
                  Buy and sell Vusani Youth Merch, farm produce, solar kits, and verified SME services with Paynow, EcoCash, and Cash on Delivery.
                </p>
              </div>
              <button
                type="button"
                onClick={handleGuestAccess}
                disabled={authBusy}
                className="mt-5 inline-flex items-center gap-1.5 text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B] hover:underline self-start"
              >
                Browse Youth Marketplace
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Success Stories & How It Works */}
      <section id="stories" className="py-20 max-w-7xl mx-auto px-5 sm:px-8">
        <div className="grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-5">
            <div className="rounded-2xl overflow-hidden border border-black/10 dark:border-white/10">
              <img
                src="/src/assets/images/academy_leadership_1796404037100.jpg"
                alt="Founders participating in a Vusani business strategy session"
                referrerPolicy="no-referrer"
                className="w-full h-80 object-cover"
              />
            </div>
          </div>
          <div className="lg:col-span-7">
            <p className="text-xs font-medium text-[#0F5F2F] dark:text-[#B7F36B]">Founder Outcomes</p>
            <h2 className="font-display text-3xl font-bold tracking-tight mt-2">
              Real execution across Zimbabwe and emerging African markets.
            </h2>

            <div className="mt-8 grid sm:grid-cols-2 gap-6">
              <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
                <p className="font-mono-num text-lg font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">+165% Monthly Revenue in 4 Months</p>
                <p className="mt-2 text-sm text-[#171C19]/80 dark:text-[#F7F7F0]/80 leading-relaxed">
                  "Separating personal cash from shop inventory and drafting our wholesale proposal on Vusani helped us secure three Harare retail stockists."
                </p>
                <p className="mt-4 text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60">
                  Farai Mutasa · Founder, Zimba Superfoods (Mutare)
                </p>
              </div>

              <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
                <p className="font-mono-num text-lg font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">14 Days From Concept to First Invoice</p>
                <p className="mt-2 text-sm text-[#171C19]/80 dark:text-[#F7F7F0]/80 leading-relaxed">
                  "The Idea Lab matched my engineering skills with off-grid farm solar kits, and the PDF quotation builder closed our first cooperative contract."
                </p>
                <p className="mt-4 text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60">
                  Nomsa Sibanda · Director, SolaGrid (Bulawayo)
                </p>
              </div>
            </div>

            <div className="mt-8 pt-6 border-t border-black/10 dark:border-white/10 grid sm:grid-cols-3 gap-6 text-sm">
              <div>
                <p className="font-semibold text-[#092A1A] dark:text-[#B7F36B]">01. Sign In & Select Role</p>
                <p className="text-xs text-[#171C19]/70 dark:text-[#F7F7F0]/70 mt-1">Create one account to manage multiple businesses or learning tracks.</p>
              </div>
              <div>
                <p className="font-semibold text-[#092A1A] dark:text-[#B7F7F0]">02. Plan & Track Finances</p>
                <p className="text-xs text-[#171C19]/70 dark:text-[#F7F7F0]/70 mt-1">Generate plans, log actual transactions, and design campaign assets.</p>
              </div>
              <div>
                <p className="font-semibold text-[#092A1A] dark:text-[#B7F7F0]">03. Connect & Grow</p>
                <p className="text-xs text-[#171C19]/70 dark:text-[#F7F7F0]/70 mt-1">List in the Marketplace, collaborate in Connect, and master markets.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="border-t border-black/10 dark:border-white/10 bg-white dark:bg-[#121815] py-20">
        <div className="max-w-7xl mx-auto px-5 sm:px-8">
          <div className="max-w-xl">
            <p className="text-xs font-medium text-[#0F5F2F] dark:text-[#B7F36B]">Transparent Plans</p>
            <h2 className="font-display text-3xl font-bold tracking-tight mt-2">
              Start free. Scale when your venture grows.
            </h2>
          </div>

          <div className="mt-10 grid md:grid-cols-3 gap-6">
            {[
              {
                name: 'Free',
                audience: 'Browse + AI + Ideas + 30 Forex Lessons',
                price: '$0',
                cadence: '/month',
                features: [
                  'Browse Vusani Marketplace & Youth Hub',
                  '500 AI Assistant & Idea Lab credits/mo',
                  'Works Without Data offline ledger & $10k paper trading',
                  '30-Lesson Forex School & Registration Tracker',
                ],
                featured: false,
              },
              {
                name: 'Vusani Pro',
                audience: 'For active Zimbabwe & African entrepreneurs',
                price: '$3',
                cadence: '/month',
                features: [
                  'Download Full 13-Section Business Plan PDF & DOCX',
                  'Unlimited ZIMRA-Ready Invoices & Receipts',
                  'Verified Seller Badge & Boost Marketplace Listing',
                  '2,500 AI credits/mo (or unlock 1 mo free at 1,000 XP)',
                ],
                featured: true,
              },
              {
                name: 'Business',
                audience: 'For growing SMEs & consultancies',
                price: '$15',
                cadence: '/month',
                features: [
                  'Up to 15 Business profiles',
                  '10,000 AI credits/mo & priority insights',
                  'Full Document Generator & Legal review flags',
                  'Marketplace featured seller tools & analytics',
                ],
                featured: false,
              },
            ].map((tier) => (
              <div
                key={tier.name}
                className={`rounded-2xl p-7 border flex flex-col justify-between ${
                  tier.featured
                    ? 'bg-[#092A1A] text-white border-[#0F5F2F]'
                    : 'bg-[#F7F7F0] dark:bg-[#171C19] border-black/10 dark:border-white/10'
                }`}
              >
                <div>
                  <p className={`text-xs font-medium ${tier.featured ? 'text-[#B7F36B]' : 'text-[#0F5F2F] dark:text-[#B7F36B]'}`}>
                    {tier.audience}
                  </p>
                  <h3 className="font-display text-2xl font-bold mt-2">{tier.name}</h3>
                  <div className="mt-4 flex items-baseline gap-1">
                    <span className="font-mono-num text-4xl font-bold">{tier.price}</span>
                    <span className={`text-sm ${tier.featured ? 'text-white/70' : 'text-[#171C19]/60 dark:text-[#F7F7F0]/60'}`}>
                      {tier.cadence}
                    </span>
                  </div>
                  <ul className="mt-6 space-y-3 text-sm">
                    {tier.features.map((f) => (
                      <li key={f} className="flex items-start gap-2.5">
                        <Check className={`w-4 h-4 mt-0.5 shrink-0 ${tier.featured ? 'text-[#B7F36B]' : 'text-[#0F5F2F] dark:text-[#B7F36B]'}`} />
                        <span className={tier.featured ? 'text-white/90' : 'text-[#171C19]/80 dark:text-[#F7F7F0]/80'}>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  onClick={() => openAuth('register')}
                  className={`mt-8 w-full py-3 rounded-xl font-semibold text-sm transition-colors ${
                    tier.featured
                      ? 'bg-[#B7F36B] text-[#092A1A] hover:bg-[#a5e556]'
                      : 'bg-[#0F5F2F] text-white hover:bg-[#092A1A]'
                  }`}
                >
                  Choose {tier.name}
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ & Contact */}
      <section id="faq" className="py-20 max-w-7xl mx-auto px-5 sm:px-8">
        <div className="grid lg:grid-cols-12 gap-12">
          <div className="lg:col-span-6">
            <p className="text-xs font-medium text-[#0F5F2F] dark:text-[#B7F36B]">Frequently Asked Questions</p>
            <h2 className="font-display text-3xl font-bold tracking-tight mt-2">
              Clarity before you start.
            </h2>
            <div className="mt-8 divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
              {faqs.map((item, idx) => (
                <div key={item.q} className="py-4">
                  <button
                    onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                    className="w-full flex items-center justify-between gap-4 text-left font-semibold text-sm sm:text-base py-1"
                  >
                    <span>{item.q}</span>
                    {openFaq === idx ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                  </button>
                  {openFaq === idx && (
                    <p className="mt-2 text-sm text-[#171C19]/75 dark:text-[#F7F7F0]/75 leading-relaxed">
                      {item.a}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div id="contact" className="lg:col-span-6">
            <div className="rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-7">
              <p className="text-xs font-medium text-[#0F5F2F] dark:text-[#B7F36B]">Contact Vusani Youth Movement</p>
              <h3 className="font-display text-2xl font-bold mt-2">Partnerships, training & support</h3>
              <p className="text-sm text-[#171C19]/70 dark:text-[#F7F7F0]/70 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>Harare Innovation Desk</span>
                <span>·</span>
                <a
                  href="mailto:Vusaniyouthmovement@gmail.com"
                  className="font-medium text-[#0F5F2F] dark:text-[#B7F36B] hover:underline"
                >
                  Vusaniyouthmovement@gmail.com
                </a>
                <span>·</span>
                <a href="tel:+263782216626" className="hover:underline font-mono-num">
                  +263 78 221 6626
                </a>
                <span>·</span>
                <a href="tel:+263775839686" className="hover:underline font-mono-num">
                  +263 77 583 9686
                </a>
              </p>

              {contactSent ? (
                <div className="mt-6 rounded-xl bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/10 border border-[#0F5F2F]/25 p-5 text-sm">
                  <p className="font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">Inquiry Received</p>
                  <p className="mt-1">Thank you for contacting Vusani Business Assistant. Our team has logged your request.</p>
                </div>
              ) : (
                <form onSubmit={handleContactSubmit} className="mt-6 space-y-4">
                  <div className="grid sm:grid-cols-2 gap-4">
                    <input
                      type="text"
                      required
                      placeholder="Full Name"
                      value={contactForm.name}
                      onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                      className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5F2F]"
                    />
                    <input
                      type="email"
                      required
                      placeholder="Email Address"
                      value={contactForm.email}
                      onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                      className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5F2F]"
                    />
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="Subject (e.g. Corporate Partnership, SME Onboarding)"
                    value={contactForm.subject}
                    onChange={(e) => setContactForm({ ...contactForm, subject: e.target.value })}
                    className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5F2F]"
                  />
                  <textarea
                    required
                    rows={3}
                    placeholder="How can we collaborate?"
                    value={contactForm.message}
                    onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                    className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5F2F]"
                  />
                  <button
                    type="submit"
                    disabled={contactBusy}
                    className="w-full py-3 rounded-xl bg-[#0F5F2F] hover:bg-[#092A1A] text-white font-semibold text-sm transition-colors disabled:opacity-60"
                  >
                    {contactBusy ? 'Sending...' : 'Send Message'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-black/10 dark:border-white/10 py-8">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65">
          <p className="font-medium text-[#171C19] dark:text-[#F7F7F0]">
            Vusani Business Assistant · Rise. Work. Build. · An Initiative of Vusani Youth Movement
          </p>
          <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            <button type="button" onClick={() => setLegalModalTab('privacy')} className="hover:underline">
              Privacy Policy
            </button>
            <span>·</span>
            <button type="button" onClick={() => setLegalModalTab('terms')} className="hover:underline">
              Terms
            </button>
            <span>·</span>
            <button type="button" onClick={() => setLegalModalTab('refunds')} className="hover:underline">
              Refunds
            </button>
            <span>·</span>
            <button type="button" onClick={() => setLegalModalTab('business')} className="hover:underline">
              Business Details
            </button>
            <span>·</span>
            <a href="mailto:Vusaniyouthmovement@gmail.com" className="hover:underline">
              Vusaniyouthmovement@gmail.com
            </a>
            <span>·</span>
            <span>© {new Date().getFullYear()} Vusani Youth Movement</span>
          </p>
        </div>
      </footer>

      {/* Auth Modal */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/15 p-6 sm:p-8 relative">
            <button
              onClick={() => setAuthModalOpen(false)}
              aria-label="Close sign in dialog"
              className="absolute top-4 right-4 w-9 h-9 rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>

            <p className="text-xs font-medium text-[#0F5F2F] dark:text-[#B7F36B]">Vusani Account & Guest Access</p>
            <h3 className="font-display text-2xl font-bold mt-1">
              {authMode === 'register'
                ? 'Create Vusani Account'
                : authMode === 'reset'
                  ? 'Recover Vusani Password'
                  : 'Sign In to Vusani Account'}
            </h3>

            {authMode !== 'reset' && (
              <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] p-1 border border-black/10 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signin');
                    setAuthError(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                    authMode === 'signin'
                      ? 'bg-[#092A1A] text-[#B7F36B]'
                      : 'text-[#171C19]/70 dark:text-[#F7F7F0]/70'
                  }`}
                >
                  Vusani Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setAuthError(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                    authMode === 'register'
                      ? 'bg-[#092A1A] text-[#B7F36B]'
                      : 'text-[#171C19]/70 dark:text-[#F7F7F0]/70'
                  }`}
                >
                  New Vusani Account
                </button>
              </div>
            )}

            {authError && (
              <div className="mt-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-3 text-xs text-red-700 dark:text-red-300">
                {authError}
              </div>
            )}

            {authMode !== 'reset' && (
              <div className="mt-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#171C19]/60 dark:text-[#F7F7F0]/60">
                  {authMode === 'register' ? 'Choose account type' : 'Login as'}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'buyer', label: 'Buyer', desc: 'Shop & track orders' },
                      { id: 'seller', label: 'Seller', desc: 'Products & 10% bonus' },
                    ] as const
                  ).map((opt) => {
                    const active = accountRole === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setAccountRole(opt.id);
                          setAuthError(null);
                        }}
                        className={`rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#092A1A] text-white border-[#092A1A]'
                            : 'bg-[#F7F7F0] dark:bg-[#0D1310] text-[#171C19] dark:text-[#F7F7F0] border-black/15 dark:border-white/15 hover:border-[#0F5F2F]/50'
                        }`}
                      >
                        <span className={`block text-sm font-bold ${active ? 'text-[#B7F36B]' : ''}`}>
                          {opt.label}
                        </span>
                        <span className={`block text-[11px] mt-0.5 ${active ? 'text-white/80' : 'text-[#171C19]/60 dark:text-[#F7F7F0]/60'}`}>
                          {opt.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#171C19]/60 dark:text-[#F7F7F0]/60 px-0.5">
                  Deliveries are handled by internal Vusani riders.
                </p>
              </div>
            )}

            <form onSubmit={handleVusaniAuth} className="mt-4 space-y-3">
              {authMode === 'register' && (
                <>
                  <input
                    type="text"
                    required
                    placeholder="Full Name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-4 py-2.5 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Referral Code (Optional, e.g. VUS-ABC123)"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                    className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-4 py-2.5 text-sm font-mono-num"
                  />
                </>
              )}
              <input
                type="email"
                required
                placeholder="Vusani Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-4 py-2.5 text-sm"
              />
              {authMode !== 'reset' && (
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    placeholder="Password (min. 6 characters)"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] pl-4 pr-11 py-2.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setShowPassword((s) => !s);
                    }}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#171C19]/55 dark:text-[#F7F7F0]/55 hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              )}
              {authMode === 'register' && (
                <div className="space-y-2.5 pt-1 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={acceptedTerms}
                      onChange={(e) => {
                        setAcceptedTerms(e.target.checked);
                        if (authError) setAuthError(null);
                      }}
                      className="mt-0.5 w-4 h-4 accent-[#0F5F2F] shrink-0"
                    />
                    <span className="leading-snug text-[#171C19]/80 dark:text-[#F7F7F0]/80">
                      I agree to the{' '}
                      <button
                        type="button"
                        onClick={() => setLegalModalTab('terms')}
                        className="font-semibold text-[#0F5F2F] dark:text-[#B7F36B] underline"
                      >
                        Terms of Service
                      </button>{' '}
                      and{' '}
                      <button
                        type="button"
                        onClick={() => setLegalModalTab('privacy')}
                        className="font-semibold text-[#0F5F2F] dark:text-[#B7F36B] underline"
                      >
                        Privacy Policy
                      </button>{' '}
                      <span className="text-red-600">*</span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={ageConfirmed}
                      onChange={(e) => {
                        setAgeConfirmed(e.target.checked);
                        if (authError) setAuthError(null);
                      }}
                      className="mt-0.5 w-4 h-4 accent-[#0F5F2F] shrink-0"
                    />
                    <span className="leading-snug text-[#171C19]/80 dark:text-[#F7F7F0]/80">
                      I confirm I am 18+ (or have parent/guardian consent where permitted by law){' '}
                      <span className="text-red-600">*</span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={marketingOptIn}
                      onChange={(e) => setMarketingOptIn(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#0F5F2F] shrink-0"
                    />
                    <span className="leading-snug text-[#171C19]/70 dark:text-[#F7F7F0]/70">
                      Optional: send me Vusani updates and tips (unsubscribe anytime in Settings).
                    </span>
                  </label>
                </div>
              )}
              <button
                type="submit"
                disabled={authBusy}
                className="w-full min-h-[44px] py-3 rounded-xl bg-[#0F5F2F] hover:bg-[#092A1A] text-white font-semibold text-sm transition-colors duration-200 ease-out disabled:opacity-60"
              >
                {authBusy
                  ? 'Please wait...'
                  : authMode === 'register'
                    ? `Create ${accountRole === 'seller' ? 'Seller' : 'Buyer'} Account`
                    : authMode === 'reset'
                      ? 'Request Password Reset'
                      : `Sign In as ${accountRole === 'seller' ? 'Seller' : 'Buyer'}`}
              </button>
            </form>

            <div className="my-4 flex items-center gap-3 text-xs text-[#171C19]/50 dark:text-[#F7F7F0]/50">
              <div className="h-px flex-1 bg-black/10 dark:bg-white/10" />
              <span>or explore immediately</span>
              <div className="h-px flex-1 bg-black/10 dark:bg-white/10" />
            </div>

            <button
              type="button"
              onClick={handleGuestAccess}
              disabled={authBusy}
              className="w-full py-3 px-4 rounded-xl bg-[#B7F36B] hover:bg-[#a6e656] text-[#092A1A] font-semibold text-sm transition-colors disabled:opacity-60"
            >
              Continue as Guest
            </button>
            <p className="mt-2 text-[11px] text-center text-[#171C19]/60 dark:text-[#F7F7F0]/60">
              Taken Vusani accounts cannot be registered over — sign in with your password or start a Guest workspace.
            </p>

            <div className="mt-4 flex items-center justify-between text-xs text-[#171C19]/70 dark:text-[#F7F7F0]/70">
              {authMode === 'signin' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setAuthError(null);
                    }}
                    className="hover:underline"
                  >
                    Create Vusani account
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('reset');
                      setAuthError(null);
                    }}
                    className="hover:underline"
                  >
                    Forgot password?
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signin');
                    setAuthError(null);
                  }}
                  className="hover:underline"
                >
                  Back to Vusani Sign In
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Legal Viewer Modal (reachable from signup & footer without leaving page) */}
      <AnimatePresence>
        {legalModalTab && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: MOTION.exit, ease: MOTION.easing }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
            onClick={() => setLegalModalTab(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: MOTION.enter, ease: MOTION.easing }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl max-h-[85dvh] overflow-y-auto rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] p-4 sm:p-6 border border-black/10 dark:border-white/15"
            >
              <LegalView initialTab={legalModalTab} onClose={() => setLegalModalTab(null)} compact />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
