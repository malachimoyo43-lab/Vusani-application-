export const DEFAULT_PLATFORM_SETTINGS = {
  subscriptions: {
    free: {
      name: 'Free',
      priceUsd: 0,
      aiLimit: 500,
      maxBusinesses: 1,
      features: [
        'Browse Marketplace + AI Partner + Idea Lab',
        '500 monthly AI credits',
        'Virtual Trading & 30-Lesson School',
      ],
    },
    professional: {
      name: 'Vusani Pro',
      priceUsd: 3,
      aiLimit: 2500,
      maxBusinesses: 3,
      features: [
        'Download 13-Section Business Plan PDF/DOCX',
        'Unlimited Invoices & Receipts',
        'Verified Seller Badge & Boost Listing',
      ],
    },
    business: {
      name: 'Business',
      priceUsd: 15,
      aiLimit: 10000,
      maxBusinesses: 15,
      features: [
        'Up to 15 Business profiles',
        'Team collaboration & priority consultancy',
        'All Document templates & analytics',
      ],
    },
  },
  marketplace_commission_pct: { rate: 5.0, featuredListingUsd: 15.0 },
  payment_gateways: { paynowConfigured: false, cardGatewayConfigured: false },
};

export const OFFLINE_ACADEMY_COURSES = [
  {
    id: 1,
    title: 'Zero-to-Launch Entrepreneurship in Africa',
    category: 'Entrepreneurship',
    instructor: 'Tendai Ncube · Vusani Youth Movement',
    durationMinutes: 60,
    level: 'Beginner',
    description:
      'Turn an informal hustle or student concept into a structured, cash-flowing enterprise built for Zimbabwean and regional markets.',
    lessons: [
      {
        id: 'e-1',
        title: 'Validating Real Local Demand Before Spending Capital',
        summary:
          'How to interview 15 target customers in Harare, Bulawayo, or online communities before buying stock.',
        keyTakeaways: [
          'Pre-sell prototypes on WhatsApp Catalog',
          'Measure willingness to pay in USD and ZiG',
          'Avoid inventory lock-up',
        ],
        videoDuration: '14 min',
      },
      {
        id: 'e-2',
        title: 'Unit Economics & Multi-Currency Pricing',
        summary:
          'Setting margins that protect purchasing power across cash, EcoCash, and bank transfers.',
        keyTakeaways: [
          'Calculate true landed cost',
          'Separate owner salary from business cash',
          'Price for 35%+ gross margin',
        ],
        videoDuration: '18 min',
      },
      {
        id: 'e-3',
        title: 'Formalization, PRAZ & ZIMRA Readiness',
        summary: 'Step-by-step roadmap from sole trader to Private Limited (PBC/Pvt Ltd) registration.',
        keyTakeaways: [
          'When to register a PBC vs Pvt Ltd',
          'Opening a business bank or merchant wallet',
          'Keeping clean monthly ledgers',
        ],
        videoDuration: '16 min',
      },
    ],
    quiz: [
      {
        question: 'What is the safest way to validate a new product before committing capital?',
        options: [
          'Pre-sell or test with a small batch of target buyers',
          'Rent a flagship retail shop immediately',
          'Order 1,000 units before speaking to customers',
        ],
        correctIndex: 0,
      },
      {
        question: 'Why should owners separate personal spending from business cashflow?',
        options: [
          'To satisfy social media trends',
          'To track true profitability and sustain working capital',
          'It is only needed for public companies',
        ],
        correctIndex: 1,
      },
    ],
  },
  {
    id: 2,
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
        keyTakeaways: [
          'Track Cash Conversion Cycle',
          'Use 30% upfront deposits for custom orders',
          'Maintain a 60-day operating reserve',
        ],
        videoDuration: '17 min',
      },
      {
        id: 'f-2',
        title: 'Building a 12-Month Rolling Forecast',
        summary: 'Separating actual historical transactions from forward projections.',
        keyTakeaways: [
          'Never mix AI estimates with verified ledger entries',
          'Review burn rate weekly',
        ],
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
    id: 3,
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
        keyTakeaways: [
          'Lead with one clear customer outcome',
          'Include transparent pricing and delivery zones',
        ],
        videoDuration: '15 min',
      },
      {
        id: 'm-2',
        title: 'AI Prompting for Daily Business Operations',
        summary: 'Drafting proposals, supplier emails, and customer follow-ups in seconds.',
        keyTakeaways: [
          'Always review AI drafts against local pricing and legal rules',
          'Keep brand voice authentic',
        ],
        videoDuration: '14 min',
      },
    ],
    quiz: [
      {
        question: 'What converts best in Zimbabwean WhatsApp Business catalogs?',
        options: [
          'Clear photos, USD pricing, and fast response templates',
          'Long text blocks with no pricing',
          'Unverified external links',
        ],
        correctIndex: 0,
      },
    ],
  },
];

export const OFFLINE_CONSULTANCY_SERVICES = [
  {
    id: 1,
    providerName: 'Savanna Advisory Partners',
    title: 'Investor-Ready Business Plan & Financial Model',
    category: 'Business Plans',
    description:
      'Complete bank and microfinance-ready business plan with 3-year cashflow statements and sensitivity tables.',
    packageType: 'One-Time Project',
    priceUsd: 180,
    deliveryDays: 7,
  },
  {
    id: 2,
    providerName: 'ZimBrand Creative Collective',
    title: 'Complete SME Brand Identity & Packaging Kit',
    category: 'Branding',
    description:
      'Logo system, color palette, product labels, and social launch templates ready for print and WhatsApp.',
    packageType: 'One-Time Project',
    priceUsd: 140,
    deliveryDays: 5,
  },
  {
    id: 3,
    providerName: 'Harare Growth Digital',
    title: 'Monthly Social Media & Lead Generation Retainer',
    category: 'Social Media Management',
    description:
      '16 tailored posts/month, ad campaign management, and weekly lead conversion reporting.',
    packageType: 'Monthly Retainer',
    priceUsd: 220,
    deliveryDays: 30,
  },
  {
    id: 4,
    providerName: 'Vusani Legal & Compliance Desk',
    title: 'Corporate Profile, Proposals & Tender Readiness Pack',
    category: 'Company Proposals',
    description:
      'Professionally structured company profile, standard service agreements, and tender submission checklist.',
    packageType: 'One-Time Project',
    priceUsd: 120,
    deliveryDays: 4,
  },
];

export const OFFLINE_MARKETPLACE_LISTINGS = [
  {
    id: 1,
    sellerUserId: 9001,
    businessName: 'Zimba Superfoods Pvt Ltd',
    title: 'Organic Baobab & Moringa Wholesale Starter Pack (20 Pouches)',
    listingType: 'product',
    category: 'Agribusiness & Food',
    location: 'Mutare, Zimbabwe',
    priceUsd: 95,
    description:
      'Export-grade sustainably harvested Zimbabwean baobab and moringa leaf powder in retail-ready 250g matte pouches.',
    imageUrl: '/src/assets/images/marketplace_agritech_1796404037418.jpg',
    sellerWhatsapp: '+263771000248',
    sellerEcocash: '0771000248',
    isVerifiedSeller: false,
    isBoosted: true,
    ratingAvg: 4.9,
    reviewCount: 18,
  },
  {
    id: 2,
    sellerUserId: 9001,
    businessName: 'SolaGrid Zimbabwe',
    title: 'Portable 300W Solar Hub + AgriSense Soil Probe Kit',
    listingType: 'product',
    category: 'Clean Energy & AgriTech',
    location: 'Harare, Zimbabwe',
    priceUsd: 340,
    description:
      'Reliable off-grid power for rural retail shops, clinics, and smart horticulture irrigation monitoring.',
    imageUrl: '/src/assets/images/marketplace_solar_1796404038562.jpg',
    sellerWhatsapp: '+263772340112',
    sellerEcocash: '0772340112',
    isVerifiedSeller: false,
    isBoosted: false,
    ratingAvg: 4.8,
    reviewCount: 12,
  },
  {
    id: 3,
    sellerUserId: 9001,
    businessName: 'Nyasha Strategy Studio',
    title: 'SME Market Entry & Export Readiness Audit',
    listingType: 'service',
    category: 'Business Strategy',
    location: 'Bulawayo, Zimbabwe',
    priceUsd: 150,
    description:
      'Two-week competitive landscape review, SADC export compliance checklist, and pricing roadmap.',
    imageUrl: '/src/assets/images/consultancy_strategy_1796404038725.jpg',
    sellerWhatsapp: '+263774908221',
    sellerEcocash: '0774908221',
    isVerifiedSeller: false,
    isBoosted: false,
    ratingAvg: 5.0,
    reviewCount: 9,
  },
  {
    id: 4,
    sellerUserId: 9001,
    businessName: 'Vusani Store',
    title: 'Vusani Black Tee (Official Youth Movement Merch)',
    listingType: 'product',
    category: 'Vusani Youth Merch',
    location: 'Harare, Zimbabwe',
    priceUsd: 10,
    description:
      'Premium 100% cotton Vusani Youth Movement black tee supporting youth mentorship & orphan outreach.',
    emoji: '👕',
    sellerWhatsapp: '+263782216626',
    sellerEcocash: '0782216626',
    isVerifiedSeller: false,
    isBoosted: true,
    ratingAvg: 5.0,
    reviewCount: 24,
  },
  {
    id: 5,
    sellerUserId: 9001,
    businessName: 'Vusani Store',
    title: 'Vusani Khaki Shirt',
    listingType: 'product',
    category: 'Vusani Youth Merch',
    location: 'Harare, Zimbabwe',
    priceUsd: 15,
    description:
      'Durable field & business khaki button shirt embroidered with the Rise. Work. Build. emblem.',
    emoji: '👔',
    sellerWhatsapp: '+263782216626',
    sellerEcocash: '0782216626',
    isVerifiedSeller: false,
    isBoosted: false,
    ratingAvg: 4.9,
    reviewCount: 15,
  },
  {
    id: 6,
    sellerUserId: 9001,
    businessName: 'Youth Seller',
    title: 'Vusani Cap',
    listingType: 'product',
    category: 'Vusani Youth Merch',
    location: 'Harare, Zimbabwe',
    priceUsd: 8,
    description:
      'Adjustable forest-green & cream Vusani Youth Movement cap crafted by youth tailors.',
    emoji: '🧢',
    sellerWhatsapp: '+263775839686',
    sellerEcocash: '0775839686',
    isVerifiedSeller: false,
    isBoosted: false,
    ratingAvg: 4.8,
    reviewCount: 19,
  },
  {
    id: 7,
    sellerUserId: 9001,
    businessName: 'Mbare Youth Farm',
    title: 'Fresh Tomatoes Box (Farm-to-Market)',
    listingType: 'product',
    category: 'Agribusiness & Food',
    location: 'Mbare, Harare',
    priceUsd: 5,
    description:
      'Firm farm-fresh Grade-A tomatoes packed for tuckshop resellers and family kitchens.',
    emoji: '🍅',
    sellerWhatsapp: '+263782216626',
    sellerEcocash: '0782216626',
    isVerifiedSeller: false,
    isBoosted: false,
    ratingAvg: 4.9,
    reviewCount: 31,
  },
  {
    id: 8,
    sellerUserId: 9001,
    businessName: 'Harare Youth',
    title: 'Handmade Bag',
    listingType: 'product',
    category: 'Crafts & Fashion',
    location: 'Harare, Zimbabwe',
    priceUsd: 12,
    description:
      'Hand-stitched canvas & leatherette everyday tote crafted by young artisans in Harare.',
    emoji: '👜',
    sellerWhatsapp: '+263775839686',
    sellerEcocash: '0775839686',
    isVerifiedSeller: false,
    isBoosted: false,
    ratingAvg: 4.9,
    reviewCount: 14,
  },
];

export const OFFLINE_CONNECT_POSTS = [
  {
    id: 1,
    userId: 9001,
    authorName: 'Tatenda Gonese',
    businessName: 'Mashonaland Fresh Logistics',
    postType: 'partnership',
    title: 'Seeking Cold-Chain & Packaging Partners for Harare-Lusaka Corridor',
    content:
      'We run twice-weekly refrigerated vans between Harare and Lusaka and have 40% spare pallet capacity for verified horticulture and superfood producers.',
    location: 'Harare, Zimbabwe',
  },
  {
    id: 2,
    userId: 9001,
    authorName: 'Chiedza Mapfumo',
    businessName: 'Kreativ Hub Bulawayo',
    postType: 'collaboration',
    title: 'Youth Founders Pitch & Supplier Showcase — Next Friday',
    content:
      'Open call for youth-led hardware, fashion, and food brands looking for wholesale buyers and retail shelf trials in Bulawayo CBD.',
    location: 'Bulawayo, Zimbabwe',
  },
  {
    id: 3,
    userId: 9001,
    authorName: 'Rudo Mupandawana',
    businessName: 'Chitungwiza Solar & Crafts',
    postType: 'youth_story',
    title: 'From 12 Solar Lamps on WhatsApp to 3 Suburb Stockists',
    content:
      'Tracking daily EcoCash sales inside Vusani Finance even without mobile bundles showed me which lamp size had the fastest margin. I reinvested every $35 profit into batch 2.',
    location: 'Chitungwiza, Zimbabwe',
  },
];

export const OFFLINE_LEADERBOARD = [
  { id: 9001, displayName: 'Farai Mutasa', city: 'Mutare', country: 'Zimbabwe', virtualBalance: 14820, xp: 1450, streakDays: 21 },
  { id: 9002, displayName: 'Nomsa Sibanda', city: 'Bulawayo', country: 'Zimbabwe', virtualBalance: 13410, xp: 1210, streakDays: 16 },
  { id: 9003, displayName: 'Tatenda Gonese', city: 'Harare', country: 'Zimbabwe', virtualBalance: 12650, xp: 980, streakDays: 12 },
  { id: 9004, displayName: 'Kudzai Ndlovu', city: 'Gweru', country: 'Zimbabwe', virtualBalance: 11890, xp: 840, streakDays: 9 },
  { id: 9005, displayName: 'Chiedza Mapfumo', city: 'Masvingo', country: 'Zimbabwe', virtualBalance: 11240, xp: 690, streakDays: 7 },
];

export interface OfflineQuoteSeed {
  symbol: string;
  label: string;
  category: string;
  basePrice: number;
  change24hPct: number;
  decimals: number;
}

export const OFFLINE_MARKET_UNIVERSE: OfflineQuoteSeed[] = [
  { symbol: 'BTCUSD', label: 'BTC / USD', category: 'Digital Assets', basePrice: 87420.5, change24hPct: 1.84, decimals: 2 },
  { symbol: 'ETHUSD', label: 'ETH / USD', category: 'Digital Assets', basePrice: 3185.2, change24hPct: 1.12, decimals: 2 },
  { symbol: 'XAUUSD', label: 'Gold / USD', category: 'Bullion', basePrice: 2664.8, change24hPct: 0.68, decimals: 2 },
  { symbol: 'EURUSD', label: 'EUR / USD', category: 'Major FX', basePrice: 1.0842, change24hPct: -0.14, decimals: 4 },
  { symbol: 'GBPUSD', label: 'GBP / USD', category: 'Major FX', basePrice: 1.2735, change24hPct: 0.22, decimals: 4 },
  { symbol: 'USDZAR', label: 'USD / ZAR', category: 'African FX', basePrice: 18.425, change24hPct: 0.34, decimals: 4 },
];
