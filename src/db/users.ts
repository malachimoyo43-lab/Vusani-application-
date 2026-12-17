import { db } from './index.ts';
import {
  users,
  achievements,
  platformSettings,
  academyCourses,
  consultancyServices,
  marketplaceListings,
  connectPosts,
  tutorials,
  videoComments,
  videos,
} from './schema.ts';
import { eq, sql } from 'drizzle-orm';

export const INITIAL_ADMIN_EMAIL = 'malachimoyo43@gmail.com';

export async function touchUserLoginActivity(userId: number) {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!existing) return null;

    let nextStreak = existing.streakDays;
    if (existing.lastActiveDate && existing.lastActiveDate !== today) {
      const prev = new Date(existing.lastActiveDate);
      const curr = new Date(today);
      const diffDays = Math.round((curr.getTime() - prev.getTime()) / (1000 * 60 * 60 * 24));
      nextStreak = diffDays === 1 ? existing.streakDays + 1 : 1;
    }

    if (existing.lastActiveDate !== today) {
      const [updated] = await db
        .update(users)
        .set({
          lastActiveDate: today,
          streakDays: nextStreak,
        })
        .where(eq(users.id, existing.id))
        .returning();
      return updated;
    }
    return existing;
  } catch (error) {
    console.error('Database query failed in touchUserLoginActivity:', error);
    return null;
  }
}

export async function awardUserXp(
  userId: number,
  xpAmount: number,
  badge?: { key: string; title: string; description: string }
) {
  try {
    const [updatedUser] = await db
      .update(users)
      .set({ xp: sql`${users.xp} + ${xpAmount}` })
      .where(eq(users.id, userId))
      .returning();

    const existing = await db
      .select()
      .from(achievements)
      .where(eq(achievements.userId, userId));

    if (badge && !existing.some((a) => a.badgeKey === badge.key)) {
      await db.insert(achievements).values({
        userId,
        badgeKey: badge.key,
        title: badge.title,
        description: badge.description,
        xpAwarded: xpAmount,
      });
    }

    if (updatedUser) {
      // 500 XP = Verified Founder / Seller Badge
      if (updatedUser.xp >= 500 && !existing.some((a) => a.badgeKey === 'xp_verified_badge')) {
        await db.insert(achievements).values({
          userId,
          badgeKey: 'xp_verified_badge',
          title: 'VERIFIED VUSANI BADGE (500 XP)',
          description: 'Unlocked Verified Founder & Marketplace Seller Badge at 500 XP.',
          xpAwarded: 0,
        });
      }
      // 1,000 XP = 1 Month Vusani Pro Free
      if (updatedUser.xp >= 1000 && !existing.some((a) => a.badgeKey === 'xp_pro_month_free')) {
        await db.insert(achievements).values({
          userId,
          badgeKey: 'xp_pro_month_free',
          title: '1 MONTH VUSANI PRO FREE (1,000 XP)',
          description: 'Reached 1,000 XP and unlocked 1 Month of Vusani Pro ($3/mo value) free.',
          xpAwarded: 0,
        });
        if (updatedUser.subscriptionTier === 'free') {
          await db
            .update(users)
            .set({ subscriptionTier: 'professional' })
            .where(eq(users.id, userId));
        }
      }
    }
  } catch (error) {
    console.error('Failed to award XP:', error);
  }
}

let seedInitialized = false;

export async function ensureEcosystemCatalogSeeded() {
  if (seedInitialized) return;
  try {
    const existingSettings = await db.select().from(platformSettings).limit(1);
    if (existingSettings.length === 0) {
      await db
        .insert(platformSettings)
        .values([
          {
            key: 'subscriptions',
            value: {
              free: { name: 'Free', priceUsd: 0, aiLimit: 500, maxBusinesses: 1, features: ['Browse Marketplace + AI Partner + Idea Lab', '500 monthly AI credits', 'Virtual Trading & 30-Lesson School'] },
              professional: { name: 'Vusani Pro', priceUsd: 3, aiLimit: 2500, maxBusinesses: 3, features: ['Download 13-Section Business Plan PDF/DOCX', 'Unlimited Invoices & Receipts', 'Verified Seller Badge & Boost Listing'] },
              business: { name: 'Business', priceUsd: 15, aiLimit: 10000, maxBusinesses: 15, features: ['Up to 15 Business profiles', 'Team collaboration & priority consultancy', 'All Document templates & analytics'] },
            },
          },
          {
            key: 'marketplace_commission_pct',
            value: { rate: 5.0, featuredListingUsd: 15.0 },
          },
          {
            key: 'payment_gateways',
            value: {
              paynowConfigured: Boolean(process.env.PAYNOW_INTEGRATION_ID && process.env.PAYNOW_INTEGRATION_KEY),
              cardGatewayConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
            },
          },
        ])
        .onConflictDoNothing();
    }

    const existingCourses = await db.select().from(academyCourses).limit(1);
    if (existingCourses.length === 0) {
      await db.insert(academyCourses).values([
        {
          title: 'Zero-to-Launch Entrepreneurship in Africa',
          category: 'Entrepreneurship',
          instructor: 'Tendai Moyo · Vusani Youth Movement',
          durationMinutes: 60,
          level: 'Beginner',
          description:
            'Turn an informal hustle or student concept into a structured, cash-flowing enterprise built for Zimbabwean and regional markets.',
          lessons: [
            {
              id: 'e-1',
              title: 'Validating Real Local Demand Before Spending Capital',
              summary: 'How to interview 15 target customers in Harare, Bulawayo, or online communities before buying stock.',
              keyTakeaways: ['Pre-sell prototypes on WhatsApp Catalog', 'Measure willingness to pay in USD and ZiG', 'Avoid inventory lock-up'],
              videoDuration: '14 min',
            },
            {
              id: 'e-2',
              title: 'Unit Economics & Multi-Currency Pricing',
              summary: 'Setting margins that protect purchasing power across cash, EcoCash, and bank transfers.',
              keyTakeaways: ['Calculate true landed cost', 'Separate owner salary from business cash', 'Price for 35%+ gross margin'],
              videoDuration: '18 min',
            },
            {
              id: 'e-3',
              title: 'Formalization, PRAZ & ZIMRA Readiness',
              summary: 'Step-by-step roadmap from sole trader to Private Limited (PBC/Pvt Ltd) registration.',
              keyTakeaways: ['When to register a PBC vs Pvt Ltd', 'Opening a business bank or merchant wallet', 'Keeping clean monthly ledgers'],
              videoDuration: '16 min',
            },
          ],
          quiz: [
            {
              question: 'What is the safest way to validate a new product before committing capital?',
              options: ['Pre-sell or test with a small batch of target buyers', 'Rent a flagship retail shop immediately', 'Order 1,000 units before speaking to customers'],
              correctIndex: 0,
            },
            {
              question: 'Why should owners separate personal spending from business cashflow?',
              options: ['To satisfy social media trends', 'To track true profitability and sustain working capital', 'It is only needed for public companies'],
              correctIndex: 1,
            },
          ],
        },
        {
          title: 'Financial Literacy & SME Cashflow Mastery',
          category: 'Financial Literacy',
          instructor: 'Rumbidzai Chikwanda · Chartered SME Advisor',
          durationMinutes: 50,
          level: 'Intermediate',
          description:
            'Master Profit & Loss statements, working capital cycles, break-even pricing, and tax-ready record keeping.',
          lessons: [
            {
              id: 'f-1',
              title: 'Cashflow vs. Profit: Why Profitable Businesses Run Out of Cash',
              summary: 'Managing credit terms, receivables, and supplier deposits cleanly.',
              keyTakeaways: ['Track Cash Conversion Cycle', 'Use 30% upfront deposits for custom orders', 'Maintain a 60-day operating reserve'],
              videoDuration: '17 min',
            },
            {
              id: 'f-2',
              title: 'Building a 12-Month Rolling Forecast',
              summary: 'Separating actual historical transactions from forward projections.',
              keyTakeaways: ['Never mix AI estimates with verified ledger entries', 'Review burn rate weekly'],
              videoDuration: '15 min',
            },
          ],
          quiz: [
            {
              question: 'Which statement measures cash inflows and outflows over a period?',
              options: ['Cash Flow Statement', 'Brand Style Guide', 'Marketing Calendar'],
              correctIndex: 0,
            },
          ],
        },
        {
          title: 'Digital Marketing, WhatsApp Commerce & AI Workflows',
          category: 'Digital Marketing',
          instructor: 'Kudzai Ndlovu · Growth Strategist',
          durationMinutes: 45,
          level: 'Beginner',
          description:
            'Build high-converting WhatsApp Business funnels, Instagram visual campaigns, and AI-assisted content calendars.',
          lessons: [
            {
              id: 'm-1',
              title: 'Designing Trustworthy Visual Campaigns on a Startup Budget',
              summary: 'Using consistent typography, clear value propositions, and local proof.',
              keyTakeaways: ['Lead with one clear customer outcome', 'Include transparent pricing and delivery zones'],
              videoDuration: '15 min',
            },
            {
              id: 'm-2',
              title: 'AI Prompting for Daily Business Operations',
              summary: 'Drafting proposals, supplier emails, and customer follow-ups in seconds.',
              keyTakeaways: ['Always review AI drafts against local pricing and legal rules', 'Keep brand voice authentic'],
              videoDuration: '14 min',
            },
          ],
          quiz: [
            {
              question: 'What converts best in Zimbabwean WhatsApp Business catalogs?',
              options: ['Clear photos, USD pricing, and fast response templates', 'Long text blocks with no pricing', 'Unverified external links'],
              correctIndex: 0,
            },
          ],
        },
      ]);
    }

    const existingConsultancy = await db.select().from(consultancyServices).limit(1);
    if (existingConsultancy.length === 0) {
      await db.insert(consultancyServices).values([
        {
          providerName: 'Savanna Advisory Partners',
          title: 'Investor-Ready Business Plan & Financial Model',
          category: 'Business Plans',
          description: 'Complete bank and microfinance-ready business plan with 3-year cashflow statements and sensitivity tables.',
          packageType: 'One-Time Project',
          priceUsd: 180,
          deliveryDays: 7,
        },
        {
          providerName: 'ZimBrand Creative Collective',
          title: 'Complete SME Brand Identity & Packaging Kit',
          category: 'Branding',
          description: 'Logo system, color palette, product labels, and social launch templates ready for print and WhatsApp.',
          packageType: 'One-Time Project',
          priceUsd: 140,
          deliveryDays: 5,
        },
        {
          providerName: 'Harare Growth Digital',
          title: 'Monthly Social Media & Lead Generation Retainer',
          category: 'Social Media Management',
          description: '16 tailored posts/month, ad campaign management, and weekly lead conversion reporting.',
          packageType: 'Monthly Retainer',
          priceUsd: 220,
          deliveryDays: 30,
        },
        {
          providerName: 'Vusani Legal & Compliance Desk',
          title: 'Corporate Profile, Proposals & Tender Readiness Pack',
          category: 'Company Proposals',
          description: 'Professionally structured company profile, standard service agreements, and tender submission checklist.',
          packageType: 'One-Time Project',
          priceUsd: 120,
          deliveryDays: 4,
        },
      ]);
    }

    // Seed public showcase marketplace & connect posts only if there is an initial user or create a system showcase owner
    const existingUsers = await db.select().from(users).limit(1);
    let showcaseUserId = existingUsers[0]?.id;
    if (!showcaseUserId) {
      const insertedShowcase = await db
        .insert(users)
        .values({
          uid: 'vusani-curated-showcase',
          email: 'partners@vusani.org',
          displayName: 'Vusani Partner Network',
          role: 'service_provider',
          country: 'Zimbabwe',
          city: 'Harare',
          bio: 'Verified Vusani Youth Movement partner enterprises.',
          xp: 1200,
          streakDays: 14,
        })
        .onConflictDoNothing()
        .returning();
      showcaseUserId = insertedShowcase[0]?.id;
    }

    if (showcaseUserId) {
      const existingListings = await db.select().from(marketplaceListings).limit(1);
      if (existingListings.length === 0) {
        await db.insert(marketplaceListings).values([
          {
            sellerUserId: showcaseUserId,
            businessName: 'Zimba Superfoods Pvt Ltd',
            title: 'Organic Baobab & Moringa Wholesale Starter Pack (20 Pouches)',
            listingType: 'product',
            category: 'Agribusiness & Food',
            location: 'Mutare, Zimbabwe',
            priceUsd: 95,
            description: 'Export-grade sustainably harvested Zimbabwean baobab and moringa leaf powder in retail-ready 250g matte pouches.',
            imageUrl: '/src/assets/images/marketplace_agritech_1796404037418.jpg',
            ratingAvg: 4.9,
            reviewCount: 18,
          },
          {
            sellerUserId: showcaseUserId,
            businessName: 'SolaGrid Zimbabwe',
            title: 'Portable 300W Solar Hub + AgriSense Soil Probe Kit',
            listingType: 'product',
            category: 'Clean Energy & AgriTech',
            location: 'Harare, Zimbabwe',
            priceUsd: 340,
            description: 'Reliable off-grid power for rural retail shops, clinics, and smart horticulture irrigation monitoring.',
            imageUrl: '/src/assets/images/marketplace_solar_1796404038562.jpg',
            ratingAvg: 4.8,
            reviewCount: 12,
          },
          {
            sellerUserId: showcaseUserId,
            businessName: 'Nyasha Strategy Studio',
            title: 'SME Market Entry & Export Readiness Audit',
            listingType: 'service',
            category: 'Business Strategy',
            location: 'Bulawayo, Zimbabwe',
            priceUsd: 150,
            description: 'Two-week competitive landscape review, SADC export compliance checklist, and pricing roadmap.',
            imageUrl: '/src/assets/images/consultancy_strategy_1796404038725.jpg',
            ratingAvg: 5.0,
            reviewCount: 9,
          },
        ]);
      }

      const existingPosts = await db.select().from(connectPosts).limit(1);
      if (existingPosts.length === 0) {
        await db.insert(connectPosts).values([
          {
            userId: showcaseUserId,
            authorName: 'Tatenda Gonese',
            businessName: 'Mashonaland Fresh Logistics',
            postType: 'partnership',
            title: 'Seeking Cold-Chain & Packaging Partners for Harare-Lusaka Corridor',
            content: 'We run twice-weekly refrigerated vans between Harare and Lusaka and have 40% spare pallet capacity for verified horticulture and superfood producers.',
            location: 'Harare, Zimbabwe',
          },
          {
            userId: showcaseUserId,
            authorName: 'Chiedza Mapfumo',
            businessName: 'Kreativ Hub Bulawayo',
            postType: 'collaboration',
            title: 'Youth Founders Pitch & Supplier Showcase — Next Friday',
            content: 'Open call for youth-led hardware, fashion, and food brands looking for wholesale buyers and retail shelf trials in Bulawayo CBD.',
            location: 'Bulawayo, Zimbabwe',
          },
        ]);
      }

      const existingVideos = await db.select().from(videos).limit(5);
      const existingTitles = new Set(existingVideos.map((v) => v.title));
      const starterReels = [
        {
          sellerUserId: showcaseUserId,
          creatorName: 'Tawanda',
          creatorCity: 'Harare',
          title: 'How I started my tuckshop',
          category: 'Business',
          description: 'How I stocked my first shelves with $40 capital and tracked daily USD/ZiG cash.',
          videoUrl: '',
          priceUsd: 0,
          forSale: false,
          agreedToSell: false,
          status: 'free',
          views: 0,
          sales: 0,
        },
        {
          sellerUserId: showcaseUserId,
          creatorName: 'Chipo',
          creatorCity: 'Harare',
          title: 'My dance - Harare',
          category: 'Talent',
          description: 'Free community talent showcase from Harare — watch free and share with friends.',
          videoUrl: '',
          priceUsd: 0,
          forSale: false,
          agreedToSell: false,
          status: 'free',
          views: 0,
          sales: 0,
        },
        {
          sellerUserId: showcaseUserId,
          creatorName: 'Vusani Coach',
          creatorCity: 'Harare',
          title: 'Full Forex Strategy - 1 Hour',
          category: 'Trading',
          description: 'Complete 1-hour price action, risk management & position sizing breakdown. 90% creator / 10% orphans.',
          videoUrl: '',
          priceUsd: 5,
          forSale: true,
          agreedToSell: true,
          status: 'listed',
          views: 0,
          sales: 0,
        },
        {
          sellerUserId: showcaseUserId,
          creatorName: 'Mama Ncube',
          creatorCity: 'Bulawayo',
          title: 'How to bake for selling',
          category: 'Business',
          description: 'Exact scones & buns recipe costings, supplier checklist & daily shop orders.',
          videoUrl: '',
          priceUsd: 3,
          forSale: true,
          agreedToSell: true,
          status: 'listed',
          views: 0,
          sales: 0,
        },
      ].filter((r) => !existingTitles.has(r.title));

      if (starterReels.length > 0) {
        const insertedReels = await db.insert(videos).values(starterReels).returning();
        if (insertedReels[0]) {
          await db.insert(videoComments).values({
            videoId: insertedReels[0].id,
            userId: showcaseUserId,
            authorName: 'Tawanda',
            text: 'Welcome! Drop your questions or feedback in the comments below.',
          });
        }
      }

      const existingTutorials = await db.select().from(tutorials).limit(1);
      if (existingTutorials.length === 0) {
        await db.insert(tutorials).values([
          {
            sellerUserId: showcaseUserId,
            title: 'Intro: What is Business?',
            instructor: 'Vusani Youth Desk',
            type: 'free',
            priceUsd: 0,
            duration: '5 min',
            level: 'Beginner',
            summary: 'Understand how solving one everyday problem for customers turns small capital into steady weekly profit.',
            modules: [
              {
                title: '1. Find a Real Local Problem',
                lesson: 'Customers pay for convenience, trust, and reliable stock—start by asking 10 neighbours what they struggle to buy nearby.',
                checklist: ['List 3 problems people complain about daily', 'Check how much they already spend to solve them'],
              },
              {
                title: '2. Separate Business Money from Pocket Money',
                lesson: 'Never mix household food money with stock replenishment cash. Pay yourself a fixed weekly allowance from profit only.',
                checklist: ['Keep a small notebook or Vusani Ledger for every dollar in/out'],
              },
            ],
            sales: 0,
          },
          {
            sellerUserId: showcaseUserId,
            title: 'How to open EcoCash Merchant',
            instructor: 'Vusani Payments Desk',
            type: 'free',
            priceUsd: 0,
            duration: '8 min',
            level: 'Beginner',
            summary: 'Step-by-step guide to getting your EcoCash merchant code and accepting mobile payments smoothly.',
            modules: [
              {
                title: '1. Documents You Need',
                lesson: 'Prepare your Zimbabwe National ID, proof of residence, and active registered EcoCash line or shop lease/letter.',
                checklist: ['National ID copy', 'Proof of address or market stall confirmation'],
              },
              {
                title: '2. Pricing Fees Into Your Margin',
                lesson: 'Always price goods accounting for EcoCash transaction charges so your net profit stays intact.',
                checklist: ['Verify every confirmation SMS before handing over stock'],
              },
            ],
            sales: 0,
          },
          {
            sellerUserId: showcaseUserId,
            title: 'How to talk to customers',
            instructor: 'Chiedza Mapfumo',
            type: 'free',
            priceUsd: 0,
            duration: '10 min',
            level: 'Beginner',
            summary: 'Warm WhatsApp & face-to-face customer scripts that build repeat buyers without sounding pushy.',
            modules: [
              {
                title: '1. Clear Greeting + Price Upfront',
                lesson: 'Answer quickly with price, delivery zone, and exact pickup time so buyers trust you immediately.',
                checklist: ['Reply within 10 minutes on WhatsApp', 'Send clear daylight product photos'],
              },
            ],
            sales: 0,
          },
          {
            sellerUserId: showcaseUserId,
            title: 'Full Course: Start a Shop in 30 Days',
            instructor: 'Tawanda Moyo',
            type: 'paid',
            priceUsd: 10,
            duration: '2 hours',
            level: 'Full Course',
            summary: 'Complete 30-day blueprint: choosing location, sourcing Mbare/wholesale stock, USD/ZiG ledger templates, and daily profit targets.',
            modules: [
              {
                title: 'Week 1: Location, Suppliers & Fast-Moving Stock',
                lesson: 'Focus 70% of starting capital on daily consumables with fast turnover (bread, cooking oil, airtime, basics) rather than slow luxury items.',
                checklist: ['Compare 3 wholesalers before bulk buying', 'Track top 10 fastest-selling items'],
              },
              {
                title: 'Week 2–3: Shop Controls & Anti-Loss Rules',
                lesson: 'Daily evening stock count, strict zero-credit rule for unverified buyers, and weekly supplier restock schedule.',
                checklist: ['Close till count every night at 7pm', 'Lock 20% profit into growth float'],
              },
              {
                title: 'Week 4: Scaling & WhatsApp Pre-Orders',
                lesson: 'Turn walk-in neighbours into regular WhatsApp broadcast buyers for weekend specials.',
                checklist: ['Collect customer WhatsApp numbers on receipt/delivery'],
              },
            ],
            sales: 0,
          },
          {
            sellerUserId: showcaseUserId,
            title: 'Full Forex: From Zero to Trading',
            instructor: 'Vusani Coach',
            type: 'paid',
            priceUsd: 15,
            duration: '3 hours',
            level: 'Advanced',
            summary: 'Risk-first forex & gold fundamentals: market sessions, 1% risk rule, avoiding signal scams, and building a trading journal.',
            modules: [
              {
                title: 'Module 1: Protect Capital Before Chasing Gains',
                lesson: 'Never risk more than 1% of your account on a single trade and never pay WhatsApp "account flip" scammers.',
                checklist: ['Practice 30 trades in Vusani Markets Simulator first', 'Set fixed stop-loss before entering'],
              },
              {
                title: 'Module 2: London & New York Overlap Playbook',
                lesson: 'Trade high-liquidity pairs (EUR/USD, XAU/USD) only during active market structure breaks with clean 1:2 risk-reward.',
                checklist: ['Log entry reason and lesson on every trade'],
              },
            ],
            sales: 0,
          },
          {
            sellerUserId: showcaseUserId,
            title: 'How to Sell on Vusani & Make Real Money',
            instructor: 'Vusani Youth Movement',
            type: 'paid',
            priceUsd: 7,
            duration: '1 hour',
            level: 'Intermediate',
            summary: 'How to package your skills, products, and paid video courses on Vusani Marketplace so real buyers find and pay you via Paynow.',
            modules: [
              {
                title: 'Module 1: Crafting High-Trust Listings',
                lesson: 'Use honest pricing, clear problem-solution descriptions, and preview clips that show real results before asking buyers to unlock.',
                checklist: ['Post 1 free value clip before pitching a paid video', 'Respond cleanly to buyer comments'],
              },
              {
                title: 'Module 2: Fulfilling Orders & Withdrawing Earnings',
                lesson: 'Understand the 90% creator / 10% Vusani Orphans split, delivery verification, and withdrawing real USD earnings to EcoCash.',
                checklist: ['Verify your EcoCash number in Wallet before requesting payout'],
              },
            ],
            sales: 0,
          },
        ]);
      }
    }

    seedInitialized = true;
  } catch (error) {
    console.error('Seed initialization warning:', error);
  }
}
