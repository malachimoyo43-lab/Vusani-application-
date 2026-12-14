import { db } from './index.ts';
import {
  users,
  achievements,
  platformSettings,
  academyCourses,
  consultancyServices,
  marketplaceListings,
  connectPosts,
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
    }

    seedInitialized = true;
  } catch (error) {
    console.error('Seed initialization warning:', error);
  }
}
