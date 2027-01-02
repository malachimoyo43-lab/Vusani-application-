import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').default(''),
  passwordHash: text('password_hash'),
  isGuest: boolean('is_guest').notNull().default(false),
  emailVerified: boolean('email_verified').notNull().default(false),
  role: text('role').notNull().default('entrepreneur'), // entrepreneur | business_owner | service_provider | customer | student | admin
  country: text('country').notNull().default('Zimbabwe'),
  city: text('city').notNull().default('Harare'),
  bio: text('bio').default(''),
  xp: integer('xp').notNull().default(50),
  streakDays: integer('streak_days').notNull().default(1),
  lastActiveDate: text('last_active_date').default(''),
  subscriptionTier: text('subscription_tier').notNull().default('free'), // free | professional | business
  aiQueriesUsed: integer('ai_queries_used').notNull().default(0),
  virtualBalance: real('virtual_balance').notNull().default(10000),
  realBalanceUsd: real('real_balance_usd').notNull().default(0),
  dashboardLayout: jsonb('dashboard_layout').$type<string[]>().default([
    'overview',
    'cashflow',
    'transactions',
    'ai_insights',
    'challenges',
    'quick_tools',
  ]),
  referralCode: text('referral_code').default(''),
  referredByUserId: integer('referred_by_user_id'),
  referralProWeeksGranted: integer('referral_pro_weeks_granted').notNull().default(0),
  registrationSteps: jsonb('registration_steps').$type<Record<string, boolean>>().default({
    nameSearch: false,
    pbc: false,
    zimra: false,
    bank: false,
  }),
  wishlistListingIds: jsonb('wishlist_listing_ids').$type<number[]>().default([]),
  shopfrontStyle: text('shopfront_style').notNull().default('grid'),
  aiCredits: integer('ai_credits').notNull().default(1500),
  sessionVersion: integer('session_version').notNull().default(0),
  isSuspended: boolean('is_suspended').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const businesses = pgTable('businesses', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  industry: text('industry').notNull(),
  location: text('location').notNull().default('Harare, Zimbabwe'),
  currency: text('currency').notNull().default('USD'),
  stage: text('stage').notNull().default('Startup'),
  description: text('description').default(''),
  targetMarket: text('target_market').default(''),
  isPrimary: boolean('is_primary').notNull().default(false),
  isVerified: boolean('is_verified').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiConversations = pgTable('ai_conversations', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  businessId: integer('business_id').references(() => businesses.id, {
    onDelete: 'set null',
  }),
  title: text('title').notNull(),
  mode: text('mode').notNull().default('business'), // business | market_educator
  isSaved: boolean('is_saved').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiMessages = pgTable('ai_messages', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id')
    .references(() => aiConversations.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(), // user | assistant
  content: text('content').notNull(),
  attachmentName: text('attachment_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export interface BusinessPlanSections {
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

export const businessPlans = pgTable('business_plans', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  businessId: integer('business_id').references(() => businesses.id, {
    onDelete: 'set null',
  }),
  businessName: text('business_name').notNull(),
  industry: text('industry').notNull(),
  location: text('location').notNull(),
  currency: text('currency').notNull().default('USD'),
  availableCapital: text('available_capital').notNull(),
  targetMarket: text('target_market').notNull(),
  objectives: text('objectives').notNull(),
  sections: jsonb('sections').$type<BusinessPlanSections>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const businessIdeas = pgTable('business_ideas', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  capitalTier: text('capital_tier').notNull().default('low'), // zero | low | growth
  industry: text('industry').notNull(),
  location: text('location').notNull(),
  estimatedCost: text('estimated_cost').notNull(),
  targetMarket: text('target_market').notNull(),
  revenueModel: text('revenue_model').notNull(),
  monetisation: text('monetisation').notNull(),
  description: text('description').notNull(),
  isSaved: boolean('is_saved').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const financialTransactions = pgTable('financial_transactions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  businessId: integer('business_id').references(() => businesses.id, {
    onDelete: 'set null',
  }),
  type: text('type').notNull(), // income | expense | sale
  category: text('category').notNull(),
  amount: real('amount').notNull(),
  currency: text('currency').notNull().default('USD'),
  description: text('description').notNull(),
  recordSource: text('record_source').notNull().default('actual'), // actual | ai_estimate
  txDate: text('tx_date').notNull(),
  receiptRef: text('receipt_ref').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const financialBudgets = pgTable('financial_budgets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  businessId: integer('business_id').references(() => businesses.id, {
    onDelete: 'set null',
  }),
  category: text('category').notNull(),
  limitAmount: real('limit_amount').notNull(),
  period: text('period').notNull().default('Monthly'),
  currency: text('currency').notNull().default('USD'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export interface InvoiceItem {
  description: string;
  quantity: number;
  unitPrice: number;
}

export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  businessId: integer('business_id').references(() => businesses.id, {
    onDelete: 'set null',
  }),
  invoiceNumber: text('invoice_number').notNull(),
  clientName: text('client_name').notNull(),
  clientEmail: text('client_email').default(''),
  items: jsonb('items').$type<InvoiceItem[]>().notNull(),
  totalAmount: real('total_amount').notNull(),
  currency: text('currency').notNull().default('USD'),
  status: text('status').notNull().default('draft'), // draft | sent | paid
  dueDate: text('due_date').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const creativeAssets = pgTable('creative_assets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  businessId: integer('business_id').references(() => businesses.id, {
    onDelete: 'set null',
  }),
  assetType: text('asset_type').notNull(), // logo | poster | social_graphic | ad | flyer | calendar | brand_kit
  platform: text('platform').notNull().default('instagram'),
  title: text('title').notNull(),
  slogan: text('slogan').default(''),
  caption: text('caption').default(''),
  svgMarkup: text('svg_markup').notNull(),
  palette: jsonb('palette').$type<string[]>().default(['#0F5F2F', '#B7F36B', '#F7F7F0']),
  calendarItems: jsonb('calendar_items').$type<Array<{ day: string; topic: string; format: string }>>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const generatedDocuments = pgTable('generated_documents', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  businessId: integer('business_id').references(() => businesses.id, {
    onDelete: 'set null',
  }),
  docType: text('doc_type').notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  requiresLegalReview: boolean('requires_legal_review').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const consultancyServices = pgTable('consultancy_services', {
  id: serial('id').primaryKey(),
  providerUserId: integer('provider_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  providerName: text('provider_name').notNull(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  description: text('description').notNull(),
  packageType: text('package_type').notNull().default('One-Time Project'), // One-Time Project | Monthly Retainer
  priceUsd: real('price_usd').notNull(),
  deliveryDays: integer('delivery_days').notNull().default(7),
  isVerified: boolean('is_verified').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const consultancyRequests = pgTable('consultancy_requests', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  serviceId: integer('service_id')
    .references(() => consultancyServices.id, { onDelete: 'cascade' })
    .notNull(),
  projectTitle: text('project_title').notNull(),
  brief: text('brief').notNull(),
  budgetUsd: real('budget_usd').notNull(),
  status: text('status').notNull().default('submitted'), // submitted | quoted | active | completed
  providerReply: text('provider_reply').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const marketplaceListings = pgTable('marketplace_listings', {
  id: serial('id').primaryKey(),
  sellerUserId: integer('seller_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  businessName: text('business_name').notNull(),
  title: text('title').notNull(),
  listingType: text('listing_type').notNull().default('product'), // product | service
  category: text('category').notNull(),
  location: text('location').notNull().default('Harare, Zimbabwe'),
  city: text('city').notNull().default('Harare'),
  priceUsd: real('price_usd').notNull(),
  stock: integer('stock').notNull().default(1),
  lat: real('lat'),
  lng: real('lng'),
  description: text('description').notNull(),
  imageUrl: text('image_url').default(''),
  backImageUrl: text('back_image_url').default(''),
  variantsJson: jsonb('variants_json').$type<Array<{ size?: string; colour?: string; colorHex?: string; stock: number }>>().default([]),
  costUsd: real('cost_usd').default(0),
  views: integer('views').notNull().default(0),
  isPaused: boolean('is_paused').notNull().default(false),
  isBundle: boolean('is_bundle').notNull().default(false),
  bundleItemsJson: jsonb('bundle_items_json').$type<Array<{ listingId: number; qty: number; title?: string; imageUrl?: string; unitPrice?: number }>>().default([]),
  bundleDiscountPct: real('bundle_discount_pct').default(0),
  backgroundClean: boolean('background_clean').notNull().default(false),
  sellerWhatsapp: text('seller_whatsapp').default(''),
  sellerEcocash: text('seller_ecocash').default(''),
  isBoosted: boolean('is_boosted').notNull().default(false),
  isVerifiedSeller: boolean('is_verified_seller').notNull().default(true),
  moderationStatus: text('moderation_status').notNull().default('approved'), // approved | flagged | hidden
  ratingAvg: real('rating_avg').notNull().default(4.8),
  reviewCount: integer('review_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const marketplaceOrders = pgTable(
  'marketplace_orders',
  {
    id: serial('id').primaryKey(),
    buyerUserId: integer('buyer_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    sellerUserId: integer('seller_user_id'),
    listingId: integer('listing_id')
      .references(() => marketplaceListings.id, { onDelete: 'cascade' })
      .notNull(),
    orderType: text('order_type').notNull().default('order'), // enquiry | order
    quantity: integer('quantity').notNull().default(1),
    amountUsd: real('amount_usd').notNull().default(0),
    deliveryFeeUsd: real('delivery_fee_usd').notNull().default(2),
    sellerDeliveryBonusUsd: real('seller_delivery_bonus_usd').notNull().default(0.2),
    vusaniDeliveryKeepUsd: real('vusani_delivery_keep_usd').notNull().default(1.8),
    totalUsd: real('total_usd').notNull(),
    currency: text('currency').notNull().default('USD'),
    buyerLat: real('buyer_lat'),
    buyerLng: real('buyer_lng'),
    deliveryAddress: text('delivery_address').default(''),
    note: text('note').default(''),
    status: text('status').notNull().default('paid'), // awaiting_payment | paid | preparing | ready_for_pickup | picked_up | on_the_way | delivered | cancelled | expired | refund_flagged
    paymentMethod: text('payment_method').default(''),
    paymentRef: text('payment_ref').default(''),
    proofOfPaymentUrl: text('proof_of_payment_url').default(''),
    pollUrl: text('poll_url').default(''),
    providerReference: text('provider_reference'),
    expiresAt: timestamp('expires_at'),
    paidAt: timestamp('paid_at'),
    payoutFrozen: boolean('payout_frozen').notNull().default(false),
    freezeReason: text('freeze_reason').default(''),
    needsStaffReview: boolean('needs_staff_review').notNull().default(false),
    refundFlaggedAt: timestamp('refund_flagged_at'),
    idempotencyKey: text('idempotency_key'),
    selectedSize: text('selected_size').default(''),
    selectedColour: text('selected_colour').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('idx_orders_provider_ref_unique')
      .on(t.providerReference)
      .where(sql`${t.providerReference} IS NOT NULL`),
    uniqueIndex('idx_orders_payment_ref_unique')
      .on(t.paymentRef)
      .where(sql`${t.paymentRef} IS NOT NULL AND ${t.paymentRef} <> ''`),
  ]
);

export const deliveryTracking = pgTable('delivery_tracking', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => marketplaceOrders.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  lat: real('lat').notNull(),
  lng: real('lng').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const marketplaceReviews = pgTable('marketplace_reviews', {
  id: serial('id').primaryKey(),
  listingId: integer('listing_id')
    .references(() => marketplaceListings.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  authorName: text('author_name').notNull(),
  rating: integer('rating').notNull(),
  comment: text('comment').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const connectPosts = pgTable('connect_posts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  authorName: text('author_name').notNull(),
  businessName: text('business_name').notNull(),
  postType: text('post_type').notNull().default('collaboration'), // announcement | collaboration | partnership
  title: text('title').notNull(),
  content: text('content').notNull(),
  location: text('location').default('Harare, Zimbabwe'),
  isVerified: boolean('is_verified').notNull().default(true),
  isFlagged: boolean('is_flagged').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const connectMessages = pgTable('connect_messages', {
  id: serial('id').primaryKey(),
  senderUserId: integer('sender_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  senderName: text('sender_name').notNull(),
  recipientBusiness: text('recipient_business').notNull(),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  voiceDataUrl: text('voice_data_url').default(''),
  voiceDurationSec: integer('voice_duration_sec').default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const moderationReports = pgTable('moderation_reports', {
  id: serial('id').primaryKey(),
  reporterUserId: integer('reporter_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  targetType: text('target_type').notNull(), // listing | post | user
  targetId: integer('target_id').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('open'), // open | resolved | dismissed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const academyCourses = pgTable('academy_courses', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  instructor: text('instructor').notNull(),
  durationMinutes: integer('duration_minutes').notNull().default(45),
  level: text('level').notNull().default('Beginner'),
  description: text('description').notNull(),
  lessons: jsonb('lessons')
    .$type<Array<{ id: string; title: string; summary: string; keyTakeaways: string[]; videoDuration: string }>>()
    .notNull(),
  quiz: jsonb('quiz')
    .$type<Array<{ question: string; options: string[]; correctIndex: number }>>()
    .notNull(),
  isPublished: boolean('is_published').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const academyEnrollments = pgTable('academy_enrollments', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  courseId: integer('course_id')
    .references(() => academyCourses.id, { onDelete: 'cascade' })
    .notNull(),
  completedLessonIds: jsonb('completed_lesson_ids').$type<string[]>().notNull().default([]),
  quizScore: integer('quiz_score'),
  certificateCode: text('certificate_code'),
  completedAt: timestamp('completed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const virtualTrades = pgTable('virtual_trades', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  symbol: text('symbol').notNull(),
  direction: text('direction').notNull(), // BUY | SELL
  units: real('units').notNull(),
  entryPrice: real('entry_price').notNull(),
  exitPrice: real('exit_price'),
  pnl: real('pnl').default(0),
  status: text('status').notNull().default('open'), // open | closed
  notes: text('notes').default(''),
  journalReason: text('journal_reason').default(''),
  journalLesson: text('journal_lesson').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  closedAt: timestamp('closed_at'),
});

export const paymentOrders = pgTable('payment_orders', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  reference: text('reference').notNull().unique(),
  serviceType: text('service_type').notNull(),
  description: text('description').notNull(),
  amountUsd: real('amount_usd').notNull(),
  currency: text('currency').notNull().default('USD'),
  method: text('method').notNull(), // ecocash | onemoney | innbucks | visa | mastercard | paynow_zim
  status: text('status').notNull().default('pending_gateway_setup'), // pending_gateway_setup | awaiting_verification | verified | failed | refunded
  gatewayNotice: text('gateway_notice').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const achievements = pgTable(
  'achievements',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    badgeKey: text('badge_key').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    xpAwarded: integer('xp_awarded').notNull().default(100),
    unlockedAt: timestamp('unlocked_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('achievements_user_badge_idx').on(table.userId, table.badgeKey)]
);

export const contactInquiries = pgTable('contact_inquiries', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const platformSettings = pgTable('platform_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const videos = pgTable(
  'videos',
  {
    id: serial('id').primaryKey(),
    sellerUserId: integer('seller_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    creatorName: text('creator_name').notNull(),
    creatorCity: text('creator_city').notNull().default('Harare'),
    title: text('title').notNull(),
    category: text('category').notNull().default('Business Tips'),
    description: text('description').default(''),
    videoUrl: text('video_url').notNull(),
    priceUsd: real('price_usd').notNull().default(0),
    forSale: boolean('for_sale').notNull().default(false),
    agreedToSell: boolean('agreed_to_sell').notNull().default(false),
    status: text('status').notNull().default('listed'), // listed | free | hidden
    views: integer('views').notNull().default(0),
    sales: integer('sales').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('videos_unique_media_url_idx')
      .on(table.videoUrl)
      .where(sql`${table.videoUrl} IS NOT NULL AND ${table.videoUrl} <> ''`),
  ]
);

export const videoSales = pgTable('video_sales', {
  id: serial('id').primaryKey(),
  videoId: integer('video_id')
    .references(() => videos.id, { onDelete: 'cascade' })
    .notNull(),
  buyerUserId: integer('buyer_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  sellerUserId: integer('seller_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  reference: text('reference').notNull().unique(),
  method: text('method').notNull().default('paynow'), // paynow | ecocash | onemoney | innbucks
  phone: text('phone').default(''),
  amountUsd: real('amount_usd').notNull(),
  sellerEarningsUsd: real('seller_earnings_usd').notNull(),
  orphanShareUsd: real('orphan_share_usd').notNull(),
  pollUrl: text('poll_url').default(''),
  status: text('status').notNull().default('pending'), // pending | paid | failed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const videoLikes = pgTable(
  'video_likes',
  {
    id: serial('id').primaryKey(),
    videoId: integer('video_id')
      .references(() => videos.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('video_likes_video_user_idx').on(table.videoId, table.userId)]
);

export const videoComments = pgTable('video_comments', {
  id: serial('id').primaryKey(),
  videoId: integer('video_id')
    .references(() => videos.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  authorName: text('author_name').notNull(),
  text: text('text').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const withdrawals = pgTable('withdrawals', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  amountUsd: real('amount_usd').notNull(),
  grossAmountUsd: real('gross_amount_usd').notNull().default(0),
  feeUsd: real('fee_usd').notNull().default(0),
  netAmountUsd: real('net_amount_usd').notNull().default(0),
  currency: text('currency').notNull().default('USD'),
  phone: text('phone').notNull(),
  method: text('method').notNull().default('EcoCash'), // EcoCash | OneMoney | InnBucks
  status: text('status').notNull().default('pending'), // pending | approved | paid | sent | rejected
  reference: text('reference').notNull().unique(),
  providerReference: text('provider_reference'),
  evidenceNote: text('evidence_note').default(''),
  rejectionReason: text('rejection_reason').default(''),
  preparedByUserId: integer('prepared_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
  approvedByUserId: integer('approved_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
  confirmedByUserId: integer('confirmed_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
  preparedAt: timestamp('prepared_at'),
  approvedAt: timestamp('approved_at'),
  paidAt: timestamp('paid_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export interface TutorialModule {
  title: string;
  lesson: string;
  checklist: string[];
}

export const tutorials = pgTable('tutorials', {
  id: serial('id').primaryKey(),
  sellerUserId: integer('seller_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  instructor: text('instructor').notNull().default('Vusani Coach'),
  type: text('type').notNull().default('free'), // free | paid
  priceUsd: real('price_usd').notNull().default(0),
  duration: text('duration').notNull().default('10 min'),
  level: text('level').notNull().default('Beginner'),
  summary: text('summary').notNull().default(''),
  modules: jsonb('modules').$type<TutorialModule[]>().notNull().default([]),
  status: text('status').notNull().default('published'), // review_pending | published | rejected
  sales: integer('sales').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const tutorialSales = pgTable('tutorial_sales', {
  id: serial('id').primaryKey(),
  tutorialId: integer('tutorial_id')
    .references(() => tutorials.id, { onDelete: 'cascade' })
    .notNull(),
  buyerUserId: integer('buyer_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  sellerUserId: integer('seller_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  reference: text('reference').notNull().unique(),
  method: text('method').notNull().default('paynow'),
  phone: text('phone').default(''),
  amountUsd: real('amount_usd').notNull(),
  sellerEarningsUsd: real('seller_earnings_usd').notNull(),
  orphanShareUsd: real('orphan_share_usd').notNull(),
  pollUrl: text('poll_url').default(''),
  status: text('status').notNull().default('pending'), // pending | paid | failed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const creditEvents = pgTable('credit_events', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  eventKey: text('event_key').notNull().unique(),
  delta: integer('delta').notNull(),
  reason: text('reason').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const idempotencyKeys = pgTable('idempotency_keys', {
  key: text('key').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  action: text('action').notNull(),
  responseJson: jsonb('response_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mukandoGroups = pgTable('mukando_groups', {
  id: serial('id').primaryKey(),
  ownerUserId: integer('owner_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  contributionUsd: real('contribution_usd').notNull(),
  cycle: text('cycle').notNull(),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mukandoGroupMembers = pgTable(
  'mukando_group_members',
  {
    id: serial('id').primaryKey(),
    groupId: integer('group_id')
      .references(() => mukandoGroups.id, { onDelete: 'cascade' })
      .notNull(),
    memberUserId: integer('member_user_id').references(() => users.id, { onDelete: 'set null' }),
    memberRef: text('member_ref').notNull(),
    role: text('role').notNull().default('member'),
    membershipStatus: text('membership_status').notNull().default('active'), // active | pending_leave | removed
    missedCount: integer('missed_count').notNull().default(0),
    pendingRemovalReview: boolean('pending_removal_review').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('mukando_group_member_ref_idx').on(t.groupId, t.memberRef)]
);

export const walletLedger = pgTable(
  'wallet_ledger',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    groupId: text('group_id'),
    cycleNumber: integer('cycle_number'),
    type: text('type').notNull(), // CONTRIBUTION | PAYOUT | FEE | REFUND | REVERSAL
    direction: text('direction').notNull(), // CREDIT | DEBIT
    amountUsd: real('amount_usd').notNull(),
    currency: text('currency').notNull().default('USD'),
    reference: text('reference').notNull(),
    metadataJson: jsonb('metadata_json').notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('wallet_ledger_ref_type_idx').on(t.reference, t.type)]
);

export const mukandoContributions = pgTable(
  'mukando_contributions',
  {
    id: serial('id').primaryKey(),
    groupId: text('group_id').notNull(),
    cycleNumber: integer('cycle_number').notNull(),
    memberUserId: integer('member_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    amountUsd: real('amount_usd').notNull(),
    currency: text('currency').notNull().default('USD'),
    receivedAmountUsd: real('received_amount_usd'),
    providerCurrency: text('provider_currency').default('USD'),
    providerReference: text('provider_reference').default(''),
    mismatchReason: text('mismatch_reason').default(''),
    isLate: boolean('is_late').notNull().default(false),
    reviewRequired: boolean('review_required').notNull().default(false),
    reversedAt: timestamp('reversed_at'),
    reference: text('reference').unique(),
    status: text('status').notNull().default('PENDING'), // PENDING | PAID | FAILED | AMOUNT_MISMATCH | REVERSED | MISSED
    method: text('method').notNull().default('ecocash'),
    phone: text('phone').default(''),
    pollUrl: text('poll_url').default(''),
    paidAt: timestamp('paid_at'),
    idempotencyKey: text('idempotency_key').unique(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('mukando_contrib_unique_idx').on(t.groupId, t.cycleNumber, t.memberUserId)]
);

export const mukandoPayouts = pgTable(
  'mukando_payouts',
  {
    id: serial('id').primaryKey(),
    groupId: text('group_id').notNull(),
    cycleNumber: integer('cycle_number').notNull(),
    recipientUserId: integer('recipient_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    amountUsd: real('amount_usd').notNull(),
    grossAmountUsd: real('gross_amount_usd').notNull().default(0),
    feeUsd: real('fee_usd').notNull().default(0), // Vusani cut (always 0 in v1)
    transferFeeUsd: real('transfer_fee_usd').notNull().default(0), // IMT/network fee borne by recipient
    netAmountUsd: real('net_amount_usd').notNull().default(0),
    currency: text('currency').notNull().default('USD'),
    payoutType: text('payout_type').notNull().default('round'), // round | late_batch
    lateBatchId: integer('late_batch_id'),
    shortfallApplied: boolean('shortfall_applied').notNull().default(false),
    isFrozen: boolean('is_frozen').notNull().default(false),
    freezeReason: text('freeze_reason').default(''),
    destinationMethod: text('destination_method').default('ecocash'),
    destinationPhoneMasked: text('destination_phone_masked').default(''),
    evidenceNote: text('evidence_note').default(''),
    rejectionReason: text('rejection_reason').default(''),
    failureReason: text('failure_reason').default(''),
    preparedByUserId: integer('prepared_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
    approvedByUserId: integer('approved_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
    confirmedByUserId: integer('confirmed_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
    preparedAt: timestamp('prepared_at'),
    approvedAt: timestamp('approved_at'),
    dueWindowAt: timestamp('due_window_at'),
    paidAt: timestamp('paid_at'),
    reference: text('reference').unique(),
    receiverPhone: text('receiver_phone').default(''),
    providerReference: text('provider_reference').default(''),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error').default(''),
    status: text('status').notNull().default('QUEUED'), // QUEUED | PENDING_APPROVAL | APPROVED | PAID | SENDING | SENT | FAILED | REJECTED | FROZEN | RECONCILIATION_REQUIRED
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('mukando_round_payout_unique_idx')
      .on(t.groupId, t.cycleNumber)
      .where(sql`${t.payoutType} = 'round'`),
    uniqueIndex('mukando_payout_late_batch_unique_idx')
      .on(t.lateBatchId)
      .where(sql`${t.lateBatchId} IS NOT NULL`),
  ]
);

export const payoutAccounts = pgTable('payout_accounts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  currency: text('currency').notNull().default('USD'),
  method: text('method').notNull().default('ecocash'), // ecocash | onemoney | innbucks
  phone: text('phone').notNull(),
  phoneMasked: text('phone_masked').notNull(),
  status: text('status').notNull().default('pending_verification'), // pending_verification | verified | pending_change | rejected
  pendingMethod: text('pending_method'),
  pendingPhone: text('pending_phone'),
  pendingPhoneMasked: text('pending_phone_masked'),
  pendingNote: text('pending_note').default(''),
  requestedAt: timestamp('requested_at').defaultNow().notNull(),
  reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  reviewedAt: timestamp('reviewed_at'),
  reviewNote: text('review_note').default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const walletTransactions = pgTable(
  'wallet_transactions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    currency: text('currency').notNull().default('USD'),
    entryType: text('entry_type').notNull(), // seller_sale_net | platform_fee_5pct | delivery_earning | video_sale_net | legacy_opening_balance | legacy_video_sale | legacy_tutorial_sale | refund_debit | video_refund_debit | withdrawal_pending | withdrawal_paid | withdrawal_released | mukando_in | mukando_out | purchase | employer_job_fee | correction_offset
    direction: text('direction').notNull(), // CREDIT | DEBIT | INFO
    amountUsd: real('amount_usd').notNull(),
    grossAmountUsd: real('gross_amount_usd').notNull().default(0),
    feeAmountUsd: real('fee_amount_usd').notNull().default(0),
    netAmountUsd: real('net_amount_usd').notNull().default(0),
    status: text('status').notNull().default('available'), // available | pending | paid_out | rejected | reversed | info
    source: text('source').notNull(),
    reference: text('reference').notNull(),
    originalEntryId: integer('original_entry_id'),
    reason: text('reason').default(''),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    isLegacy: boolean('is_legacy').notNull().default(false),
    metadataJson: jsonb('metadata_json').notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('wallet_tx_ref_type_idx').on(t.reference, t.entryType),
    index('wallet_tx_user_created_idx').on(t.userId, t.createdAt),
  ]
);

export const dailyReconciliationSignoffs = pgTable('daily_reconciliation_signoffs', {
  id: serial('id').primaryKey(),
  reconciliationDate: text('reconciliation_date').notNull().unique(), // YYYY-MM-DD
  currency: text('currency').notNull().default('USD'),
  totalAvailableUsd: real('total_available_usd').notNull().default(0),
  totalPendingUsd: real('total_pending_usd').notNull().default(0),
  totalPaidOutUsd: real('total_paid_out_usd').notNull().default(0),
  totalDebtUsd: real('total_debt_usd').notNull().default(0),
  legacyVarianceUsd: real('legacy_variance_usd').notNull().default(0),
  status: text('status').notNull().default('signed_off'), // signed_off | flagged
  note: text('note').default(''),
  signedOffByUserId: integer('signed_off_by_user_id')
    .references(() => users.id, { onDelete: 'restrict' })
    .notNull(),
  signedOffAt: timestamp('signed_off_at').defaultNow().notNull(),
});

export interface MukandoRoundMemberSnapshot {
  memberId: number;
  memberUserId: number | null;
  memberRef: string;
  role: string;
  position: number;
}

export const mukandoRounds = pgTable(
  'mukando_rounds',
  {
    id: serial('id').primaryKey(),
    groupId: text('group_id').notNull(),
    cycleNumber: integer('cycle_number').notNull(),
    currency: text('currency').notNull().default('USD'),
    amountUsd: real('amount_usd').notNull(),
    membersSnapshotJson: jsonb('members_snapshot_json')
      .$type<MukandoRoundMemberSnapshot[]>()
      .notNull()
      .default([]),
    recipientUserId: integer('recipient_user_id').references(() => users.id, { onDelete: 'set null' }),
    recipientRef: text('recipient_ref').notNull().default(''),
    deadlineAt: timestamp('deadline_at').notNull(),
    status: text('status').notNull().default('open'), // open | complete | shortfall | closed | frozen
    expectedCount: integer('expected_count').notNull().default(0),
    paidCount: integer('paid_count').notNull().default(0),
    collectedUsd: real('collected_usd').notNull().default(0),
    shortfallUsd: real('shortfall_usd').notNull().default(0),
    missedMemberIdsJson: jsonb('missed_member_ids_json').$type<number[]>().notNull().default([]),
    isFrozen: boolean('is_frozen').notNull().default(false),
    freezeReason: text('freeze_reason').default(''),
    closedAt: timestamp('closed_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('mukando_round_group_cycle_idx').on(t.groupId, t.cycleNumber)]
);

export const mukandoLateBatches = pgTable(
  'mukando_late_batches',
  {
    id: serial('id').primaryKey(),
    groupId: text('group_id').notNull(),
    originalCycleNumber: integer('original_cycle_number').notNull(),
    recipientUserId: integer('recipient_user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    recipientRef: text('recipient_ref').notNull().default(''),
    currency: text('currency').notNull().default('USD'),
    contributionIdsJson: jsonb('contribution_ids_json').$type<number[]>().notNull().default([]),
    grossAmountUsd: real('gross_amount_usd').notNull().default(0),
    feeUsd: real('fee_usd').notNull().default(0),
    netAmountUsd: real('net_amount_usd').notNull().default(0),
    oldestPaidAt: timestamp('oldest_paid_at').notNull(),
    dueWindowAt: timestamp('due_window_at').notNull(),
    status: text('status').notNull().default('ACCUMULATING'), // ACCUMULATING | READY_NEXT_WINDOW | QUEUED_PAYOUT | PAID | FROZEN
    linkedPayoutId: integer('linked_payout_id'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('mukando_late_batch_lookup_idx').on(t.groupId, t.originalCycleNumber, t.recipientUserId),
  ]
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorRole: text('actor_role').notNull().default('system'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    reference: text('reference').default(''),
    currency: text('currency').notNull().default('USD'),
    detailsJson: jsonb('details_json').notNull().default({}),
    prevHash: text('prev_hash').notNull(),
    eventHash: text('event_hash').notNull().unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('idx_audit_events_entity').on(t.entityType, t.entityId),
    index('idx_audit_events_created').on(t.createdAt),
  ]
);

export const blockedUsers = pgTable(
  'blocked_users',
  {
    id: serial('id').primaryKey(),
    blockerUserId: integer('blocker_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    blockedUserId: integer('blocked_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('blocked_users_pair_idx').on(t.blockerUserId, t.blockedUserId)]
);

export const productAlerts = pgTable(
  'product_alerts',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    listingId: integer('listing_id')
      .references(() => marketplaceListings.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('product_alerts_pair_idx').on(t.userId, t.listingId)]
);

export const reelFactoryProjects = pgTable('reel_factory_projects', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  listingId: integer('listing_id').references(() => marketplaceListings.id, { onDelete: 'set null' }),
  question: text('question').notNull().default(''),
  scriptLines: jsonb('script_lines').notNull().default([]),
  styleTemplate: text('style_template').notNull().default('market_hype'),
  status: text('status').notNull().default('draft'),
  creditsCharged: integer('credits_charged').notNull().default(0),
  views: integer('views').notNull().default(0),
  clicks: integer('clicks').notNull().default(0),
  ordersCount: integer('orders_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  category: text('category').notNull().default('account'), // account | withdrawal | mukando | order | moderation
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  channel: text('channel').notNull().default('in_app'), // in_app | email
  deliveryStatus: text('delivery_status').notNull().default('delivered'), // queued | delivered | failed
  isRead: boolean('is_read').notNull().default(false),
  metadataJson: jsonb('metadata_json').notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminAuditLogs = pgTable('admin_audit_logs', {
  id: serial('id').primaryKey(),
  adminUserId: integer('admin_user_id')
    .references(() => users.id, { onDelete: 'restrict' })
    .notNull(),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  detailsJson: jsonb('details_json').notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const jobs = pgTable('jobs', {
  id: serial('id').primaryKey(),
  employerUserId: integer('employer_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  companyName: text('company_name').notNull(),
  companyVerified: boolean('company_verified').notNull().default(false),
  city: text('city').notNull().default('Harare'),
  areaAddress: text('area_address').notNull(),
  jobType: text('job_type').notNull().default('Full-time'),
  salaryUsd: real('salary_usd').notNull().default(0),
  salaryPeriod: text('salary_period').notNull().default('month'), // month | week | day | task
  description: text('description').notNull(),
  requirements: text('requirements').notNull().default(''),
  whatsappPhone: text('whatsapp_phone').notNull().default(''),
  email: text('email').notNull().default(''),
  status: text('status').notNull().default('open'), // open | filled | flagged | removed
  scamFlagsCount: integer('scam_flags_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const jobApplications = pgTable(
  'job_applications',
  {
    id: serial('id').primaryKey(),
    jobId: integer('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    applicantUserId: integer('applicant_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    applicantName: text('applicant_name').notNull(),
    applicantPhone: text('applicant_phone').notNull(),
    applicantCity: text('applicant_city').notNull().default('Harare'),
    note: text('note').notNull().default(''),
    status: text('status').notNull().default('Applied'), // Applied | Viewed | Shortlisted | Rejected
    appliedAt: timestamp('applied_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('job_applications_job_user_idx').on(table.jobId, table.applicantUserId)]
);

export const authActionTokens = pgTable(
  'auth_action_tokens',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    purpose: text('purpose').notNull(), // verify_email | reset_password
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    consumedAt: timestamp('consumed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_auth_action_tokens_user_purpose').on(table.userId, table.purpose),
    index('idx_auth_action_tokens_expiry').on(table.expiresAt),
  ]
);

export const financialLedger = pgTable(
  'financial_ledger',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    reference: text('reference').notNull(),
    entryType: text('entry_type').notNull(),
    direction: text('direction').$type<'credit' | 'debit'>().notNull(),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    description: text('description').notNull().default(''),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('financial_ledger_reference_type_idx').on(table.reference, table.entryType),
    index('financial_ledger_user_created_idx').on(table.userId, table.createdAt),
  ]
);

export const marketplacePaymentAttempts = pgTable(
  'marketplace_payment_attempts',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id').references(() => marketplaceOrders.id, { onDelete: 'set null' }),
    buyerUserId: integer('buyer_user_id').references(() => users.id, { onDelete: 'set null' }),
    reference: text('reference').notNull().unique(),
    providerReference: text('provider_reference'),
    method: text('method').notNull(),
    phoneMasked: text('phone_masked').default(''),
    expectedAmountUsd: real('expected_amount_usd').notNull().default(0),
    receivedAmountUsd: real('received_amount_usd'),
    currency: text('currency').notNull().default('USD'),
    status: text('status').notNull(), // pending | paid | failed | delayed | unmatched | amount_mismatch | reversed
    pollUrl: text('poll_url').default(''),
    instructions: text('instructions').default(''),
    reason: text('reason').default(''),
    rawStatus: text('raw_status').default(''),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('idx_payment_attempts_provider_ref_unique')
      .on(t.providerReference)
      .where(sql`${t.providerReference} IS NOT NULL AND ${t.providerReference} <> ''`),
  ]
);

export const manualPaymentClaims = pgTable('manual_payment_claims', {
  id: serial('id').primaryKey(),
  reference: text('reference').notNull().unique(),
  orderId: integer('order_id')
    .references(() => marketplaceOrders.id, { onDelete: 'cascade' })
    .notNull(),
  providerReference: text('provider_reference').notNull().unique(),
  amountUsd: real('amount_usd').notNull(),
  currency: text('currency').notNull().default('USD'),
  evidenceNote: text('evidence_note').notNull(),
  preparedByUserId: integer('prepared_by_user_id')
    .references(() => users.id, { onDelete: 'restrict' })
    .notNull(),
  approvedByUserId: integer('approved_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
  status: text('status').notNull().default('pending_approval'), // pending_approval | approved | rejected
  rejectionReason: text('rejection_reason').default(''),
  preparedAt: timestamp('prepared_at').notNull().defaultNow(),
  decidedAt: timestamp('decided_at'),
});

export const escrowHolds = pgTable('escrow_holds', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => marketplaceOrders.id, { onDelete: 'restrict' })
    .notNull()
    .unique(),
  buyerUserId: integer('buyer_user_id')
    .references(() => users.id, { onDelete: 'restrict' })
    .notNull(),
  sellerUserId: integer('seller_user_id')
    .references(() => users.id, { onDelete: 'restrict' })
    .notNull(),
  reference: text('reference').notNull().unique(),
  currency: text('currency').notNull().default('USD'),
  amountUsd: real('amount_usd').notNull(),
  deliveryFeeUsd: real('delivery_fee_usd').notNull().default(0),
  sellerDeliveryBonusUsd: real('seller_delivery_bonus_usd').notNull().default(0),
  vusaniDeliveryKeepUsd: real('vusani_delivery_keep_usd').notNull().default(0),
  totalUsd: real('total_usd').notNull(),
  status: text('status').notNull().default('held'), // held | released | frozen | refund_pending | refunded
  pickupVerifiedAt: timestamp('pickup_verified_at'),
  pickupVerifiedByUserId: integer('pickup_verified_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  deliveryVerifiedAt: timestamp('delivery_verified_at'),
  deliveryVerifiedByUserId: integer('delivery_verified_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  buyerConfirmedAt: timestamp('buyer_confirmed_at'),
  inspectionEndsAt: timestamp('inspection_ends_at'),
  releasedAt: timestamp('released_at'),
  releaseReference: text('release_reference').unique(),
  frozenReason: text('frozen_reason').default(''),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const orderHandoverCodes = pgTable(
  'order_handover_codes',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => marketplaceOrders.id, { onDelete: 'cascade' })
      .notNull(),
    escrowHoldId: integer('escrow_hold_id')
      .references(() => escrowHolds.id, { onDelete: 'cascade' })
      .notNull(),
    codeType: text('code_type').notNull(), // pickup | delivery
    holderUserId: integer('holder_user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    codeSalt: text('code_salt').notNull(),
    codeHash: text('code_hash').notNull(),
    codeCiphertext: text('code_ciphertext').default(''),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    expiresAt: timestamp('expires_at').notNull(),
    lockedAt: timestamp('locked_at'),
    consumedAt: timestamp('consumed_at'),
    verifiedByUserId: integer('verified_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    invalidatedAt: timestamp('invalidated_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('idx_handover_codes_active_unique')
      .on(t.orderId, t.codeType)
      .where(sql`${t.consumedAt} IS NULL AND ${t.invalidatedAt} IS NULL`),
  ]
);

export const marketplaceDisputes = pgTable(
  'marketplace_disputes',
  {
    id: serial('id').primaryKey(),
    reference: text('reference').notNull().unique(),
    orderId: integer('order_id')
      .references(() => marketplaceOrders.id, { onDelete: 'restrict' })
      .notNull(),
    escrowHoldId: integer('escrow_hold_id')
      .references(() => escrowHolds.id, { onDelete: 'restrict' })
      .notNull(),
    openedByUserId: integer('opened_by_user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    reason: text('reason').notNull(),
    evidenceNote: text('evidence_note').default(''),
    status: text('status').notNull().default('open'), // open | resolved_release | resolved_refund | dismissed
    resolvedByUserId: integer('resolved_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
    resolutionNote: text('resolution_note').default(''),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at'),
  },
  (t) => [
    uniqueIndex('idx_disputes_one_open_per_order')
      .on(t.orderId)
      .where(sql`${t.status} = 'open'`),
  ]
);

export const sellerPayouts = pgTable(
  'seller_payouts',
  {
    id: serial('id').primaryKey(),
    reference: text('reference').notNull().unique(),
    escrowHoldId: integer('escrow_hold_id')
      .references(() => escrowHolds.id, { onDelete: 'restrict' })
      .notNull(),
    orderId: integer('order_id')
      .references(() => marketplaceOrders.id, { onDelete: 'restrict' })
      .notNull(),
    sellerUserId: integer('seller_user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    amountUsd: real('amount_usd').notNull(),
    currency: text('currency').notNull().default('USD'),
    method: text('method').notNull(), // ecocash | onemoney | innbucks | bank
    destinationPhoneMasked: text('destination_phone_masked').default(''),
    destinationAccountNote: text('destination_account_note').default(''),
    providerReference: text('provider_reference'),
    evidenceNote: text('evidence_note').default(''),
    status: text('status').notNull().default('pending_approval'), // pending_approval | approved | paid | rejected
    preparedByUserId: integer('prepared_by_user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    approvedByUserId: integer('approved_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
    confirmedByUserId: integer('confirmed_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
    rejectionReason: text('rejection_reason').default(''),
    preparedAt: timestamp('prepared_at').notNull().defaultNow(),
    approvedAt: timestamp('approved_at'),
    paidAt: timestamp('paid_at'),
  },
  (t) => [
    uniqueIndex('idx_seller_payouts_active_escrow_unique')
      .on(t.escrowHoldId)
      .where(sql`${t.status} IN ('pending_approval', 'approved', 'paid')`),
    uniqueIndex('idx_seller_payouts_provider_ref_unique')
      .on(t.providerReference)
      .where(sql`${t.providerReference} IS NOT NULL AND ${t.providerReference} <> ''`),
  ]
);

export const marketplaceRefunds = pgTable(
  'marketplace_refunds',
  {
    id: serial('id').primaryKey(),
    reference: text('reference').notNull().unique(),
    orderId: integer('order_id')
      .references(() => marketplaceOrders.id, { onDelete: 'restrict' })
      .notNull(),
    escrowHoldId: integer('escrow_hold_id').references(() => escrowHolds.id, { onDelete: 'restrict' }),
    buyerUserId: integer('buyer_user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    amountUsd: real('amount_usd').notNull(),
    currency: text('currency').notNull().default('USD'),
    reason: text('reason').notNull(),
    refundSource: text('refund_source').notNull().default('escrow'), // escrow | late_payment | dispute | cancellation
    method: text('method').notNull(), // ecocash | onemoney | innbucks | bank | paynow_manual
    destinationPhoneMasked: text('destination_phone_masked').default(''),
    providerReference: text('provider_reference'),
    evidenceNote: text('evidence_note').default(''),
    status: text('status').notNull().default('pending_approval'), // pending_approval | approved | paid | rejected
    preparedByUserId: integer('prepared_by_user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    approvedByUserId: integer('approved_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
    confirmedByUserId: integer('confirmed_by_user_id').references(() => users.id, { onDelete: 'restrict' }),
    rejectionReason: text('rejection_reason').default(''),
    preparedAt: timestamp('prepared_at').notNull().defaultNow(),
    approvedAt: timestamp('approved_at'),
    paidAt: timestamp('paid_at'),
  },
  (t) => [
    uniqueIndex('idx_marketplace_refunds_active_order_unique')
      .on(t.orderId)
      .where(sql`${t.status} IN ('pending_approval', 'approved', 'paid')`),
    uniqueIndex('idx_marketplace_refunds_provider_ref_unique')
      .on(t.providerReference)
      .where(sql`${t.providerReference} IS NOT NULL AND ${t.providerReference} <> ''`),
  ]
);

export const reconciliationRuns = pgTable('reconciliation_runs', {
  id: serial('id').primaryKey(),
  reference: text('reference').notNull().unique(),
  runType: text('run_type').notNull(), // scheduled | manual | statement_import
  status: text('status').notNull(), // HEALTHY | REVIEW_REQUIRED | DISCREPANCIES_FOUND
  currency: text('currency').notNull().default('USD'),
  discrepancyCount: integer('discrepancy_count').notNull().default(0),
  highSeverityCount: integer('high_severity_count').notNull().default(0),
  summaryJson: jsonb('summary_json').notNull().default({}),
  triggeredByUserId: integer('triggered_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const reconciliationExceptions = pgTable(
  'reconciliation_exceptions',
  {
    id: serial('id').primaryKey(),
    reference: text('reference').notNull().unique(),
    runId: integer('run_id').references(() => reconciliationRuns.id, { onDelete: 'set null' }),
    exceptionCode: text('exception_code').notNull(),
    severity: text('severity').notNull(), // high | medium | low
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    orderReference: text('order_reference').default(''),
    providerReference: text('provider_reference').default(''),
    expectedUsd: real('expected_usd'),
    actualUsd: real('actual_usd'),
    currency: text('currency').notNull().default('USD'),
    detail: text('detail').notNull(),
    status: text('status').notNull().default('open'), // open | resolved
    resolvedByUserId: integer('resolved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    resolutionNote: text('resolution_note').default(''),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at'),
  },
  (t) => [
    uniqueIndex('idx_recon_exceptions_open_dedup')
      .on(t.exceptionCode, t.entityType, t.entityId, sql`COALESCE(${t.providerReference}, '')`)
      .where(sql`${t.status} = 'open'`),
  ]
);

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  businesses: many(businesses),
  businessPlans: many(businessPlans),
  businessIdeas: many(businessIdeas),
  transactions: many(financialTransactions),
  achievements: many(achievements),
}));

export const businessesRelations = relations(businesses, ({ one }) => ({
  owner: one(users, {
    fields: [businesses.userId],
    references: [users.id],
  }),
}));

export const aiConversationsRelations = relations(aiConversations, ({ many }) => ({
  messages: many(aiMessages),
}));

export const aiMessagesRelations = relations(aiMessages, ({ one }) => ({
  conversation: one(aiConversations, {
    fields: [aiMessages.conversationId],
    references: [aiConversations.id],
  }),
}));
