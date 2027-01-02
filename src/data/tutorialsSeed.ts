export type TutorialCategory =
  | 'Money'
  | 'Selling'
  | 'Phone Skills'
  | 'Farming'
  | 'Food'
  | 'Mukando'
  | 'AI';

export const TUTORIAL_CATEGORIES: Array<'All' | TutorialCategory> = [
  'All',
  'Money',
  'Selling',
  'Phone Skills',
  'Farming',
  'Food',
  'Mukando',
  'AI',
];

export interface TutorialQuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface RichTutorial {
  id: string;
  dbId?: number;
  title: string;
  category: TutorialCategory;
  type: 'free' | 'paid';
  priceUsd: number;
  level: 'Beginner' | 'Intermediate';
  duration: string;
  xpReward: number;
  instructor: string;
  summary: string;
  videoUrl?: string;
  /** Subtle themed header tone for crisp SVG thumbnail cards */
  accentHex: string;
  steps: string[];
  example: {
    heading: string;
    detail: string;
  };
  commonMistake: string;
  quiz: TutorialQuizQuestion[];
  /** Optional multi-module structure for Paid Full Courses ($5-$10) with Module 1 free preview */
  modules?: Array<{
    title: string;
    lesson: string;
    freePreview?: boolean;
    checklist: string[];
  }>;
  unlocked?: boolean;
}

const makeQuiz = (
  q1: TutorialQuizQuestion,
  q2: TutorialQuizQuestion,
  q3: TutorialQuizQuestion
): TutorialQuizQuestion[] => [q1, q2, q3];

/**
 * 24+ practical Zimbabwe-ready Free tutorials across EVERY category (zero empty categories)
 * plus Paid Full Courses ($5-$10) with first lesson free preview.
 */
export const SEED_TUTORIALS: RichTutorial[] = [
  // ===================== MONEY (6) =====================
  {
    id: 'money-ecocash-merchant',
    title: 'Open EcoCash Merchant',
    category: 'Money',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '4 min',
    xpReward: 30,
    instructor: 'Vusani Coach',
    summary: 'Register a dedicated merchant code so customers pay your business safely.',
    accentHex: '#0A3D2C',
    steps: [
      'Prepare your national ID copy, proof of residence, and shop photo.',
      'Choose a clear shop name customers already recognize.',
      'Visit an Econet shop or apply via the EcoCash Merchant onboarding desk.',
      'Request both USD and ZiG merchant wallets for clean tracking.',
      'Print or write your merchant code boldly at your counter.',
      'Test a $1 payment and confirm the SMS receipt arrives.',
    ],
    example: {
      heading: 'Shop counter split (USD & ZiG)',
      detail: 'A customer buys groceries for $10.00 (≈ ZiG 270 at ZiG 27/$1). Paying via merchant code sends one clear SMS record straight to your business wallet.',
    },
    commonMistake: 'Using a personal line for all shop sales — it mixes family airtime with stock money.',
    quiz: makeQuiz(
      { question: 'Why open a dedicated merchant code?', options: ['Separates shop receipts from personal money', 'Hides sales records', 'Avoids customer receipts'], correctIndex: 0, explanation: 'Dedicated merchant receipts keep business cash easy to track.' },
      { question: 'What should you do right after activation?', options: ['Delete the SMS', 'Run a $1 test payment', 'Change your phone'], correctIndex: 1, explanation: 'A small test confirms customers can pay without issues.' },
      { question: 'Which wallets should you activate?', options: ['USD and ZiG', 'USD only always', 'None'], correctIndex: 0, explanation: 'Both currencies match how Zimbabwean buyers pay daily.' }
    ),
  },
  {
    id: 'money-ecocash-fees',
    title: 'EcoCash fees explained',
    category: 'Money',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 25,
    instructor: 'Vusani Coach',
    summary: 'Stop losing profit to hidden cash-out and transfer charges.',
    accentHex: '#0A3D2C',
    steps: [
      'Check the current EcoCash tariff sheet before setting prices.',
      'Compare send-money fees vs merchant payment fees.',
      'Add typical cash-out charges into your cost calculator.',
      'Batch supplier payments once instead of 5 small transfers.',
      'Show buyers the total amount clearly before they confirm.',
    ],
    example: {
      heading: 'Small transfer vs batched',
      detail: 'Paying $20 cash-out fee on $100 costs $2 (≈ ZiG 54). Five tiny cash-outs eat more fees and waste transport.',
    },
    commonMistake: 'Forgetting cash-out charges when selling low-margin items like airtime or bread.',
    quiz: makeQuiz(
      { question: 'What saves on transfer fees?', options: ['Many tiny sends', 'Batching supplier payments', 'Ignoring tariffs'], correctIndex: 1, explanation: 'Fewer larger payments reduce repeated flat fees.' },
      { question: 'Where should cash-out fees go?', options: ['In your costing math', 'Nowhere', 'Only at year end'], correctIndex: 0, explanation: 'Including fees in cost protects your real profit.' },
      { question: 'Low-margin goods are hurt most by…', options: ['Extra fees', 'Neat shelves', 'Good lighting'], correctIndex: 0, explanation: 'Thin profits vanish fast if fees are not priced in.' }
    ),
  },
  {
    id: 'money-separate-business',
    title: 'Separate business money',
    category: 'Money',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 30,
    instructor: 'Vusani Coach',
    summary: 'Keep rent, groceries, and stock restocking money completely apart.',
    accentHex: '#0A3D2C',
    steps: [
      'Create two pockets: Business Cash and Personal Cash.',
      'Pay yourself one fixed weekly wage — even if small.',
      'Never dip into stock money for lunch or family emergencies.',
      'Put restock cash in a labeled envelope or EcoCash pocket.',
      'Count remaining business money every Sunday evening.',
    ],
    example: {
      heading: 'Weekly split on $100 sales',
      detail: 'Sales $100 (≈ ZiG 2,700): set aside $65 stock restock, $15 bills/transport, $10 savings, $10 personal wage (≈ ZiG 270).',
    },
    commonMistake: 'Spending the whole day’s till cash because it looks like "extra money".',
    quiz: makeQuiz(
      { question: 'When should you pay yourself?', options: ['Every time a sale comes in', 'A fixed planned wage', 'Never'], correctIndex: 1, explanation: 'Fixed wages keep stock capital alive.' },
      { question: 'First money protected from $100 sales is…', options: ['Restock capital', 'Snacks', 'New shoes'], correctIndex: 0, explanation: 'Without restock cash, your shop stops.' },
      { question: 'Good habit every Sunday:', options: ['Guess your cash', 'Count business cash separately', 'Mix wallets'], correctIndex: 1, explanation: 'Weekly checks catch leaks early.' }
    ),
  },
  {
    id: 'money-record-book',
    title: 'Record book daily',
    category: 'Money',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 25,
    instructor: 'Vusani Coach',
    summary: 'A 3-minute daily cashbook that tells you if you actually made money.',
    accentHex: '#0A3D2C',
    steps: [
      'Draw 4 columns: Item, Cash In, Cash Out, Currency (USD/ZiG).',
      'Write every sale right after receiving payment.',
      'Write transport, bundles, and packaging as Cash Out.',
      'Separate USD and ZiG totals at the bottom of the page.',
      'Close the page at end of day and count actual cash to match.',
    ],
    example: {
      heading: 'Daily closing line',
      detail: 'Day Sales: $32.00 + ZiG 270. Costs: $18.00 stock + $2.00 kombi. Net Cash Added: $12.00 + ZiG 270.',
    },
    commonMistake: 'Waiting until the end of the month to write down sales from memory.',
    quiz: makeQuiz(
      { question: 'How often should you record sales?', options: ['Every month', 'Right after each sale', 'Only big sales'], correctIndex: 1, explanation: 'Small unrecorded cash leaks add up fast.' },
      { question: 'Should USD and ZiG share one total?', options: ['No, keep separate columns', 'Yes, add raw numbers', 'Skip ZiG'], correctIndex: 0, explanation: 'Mixing currencies hides true profit.' },
      { question: 'What proves your book matches reality?', options: ['Counting physical cash daily', 'Hoping it matches', 'Deleting errors'], correctIndex: 0, explanation: 'Daily reconciliation reveals missing cash immediately.' }
    ),
  },
  {
    id: 'money-price-profit',
    title: 'Price with profit',
    category: 'Money',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '4 min',
    xpReward: 35,
    instructor: 'Vusani Coach',
    summary: 'Simple formula so every unit sold covers hidden costs AND profit.',
    accentHex: '#0A3D2C',
    steps: [
      'List unit purchase cost (stock price divided by pack size).',
      'Add transport per item (kombi fare divided by items carried).',
      'Add packaging, plastic bags, gas, or data costs.',
      'Add your target profit margin (usually 25%–40%).',
      'Check local Zimbabwe competitor prices to stay realistic.',
      'Round clearly for easy change in USD and ZiG.',
    ],
    example: {
      heading: 'T-shirt pricing example',
      detail: 'Shirt $6.00 + kombi $0.50 + bag $0.20 = $6.70 total cost (≈ ZiG 181). Add $3.30 profit → Sell at $10.00 (≈ ZiG 270).',
    },
    commonMistake: 'Only multiplying supplier price without adding transport and packaging.',
    quiz: makeQuiz(
      { question: 'Hidden costs include…', options: ['Kombi fare & bags', 'Only supplier invoice', 'Customer smile'], correctIndex: 0, explanation: 'Transport and packaging eat margin fast.' },
      { question: 'If total cost is $6.70 and you sell at $7.00…', options: ['Healthy margin', 'Tiny $0.30 profit at high risk', 'Double profit'], correctIndex: 1, explanation: 'A single discount or return erases a $0.30 margin.' },
      { question: 'Smart rounding helps with…', options: ['Faster change', 'More confusion', 'Higher tax'], correctIndex: 0, explanation: 'Clean prices speed up sales and reduce mistakes.' }
    ),
  },
  {
    id: 'money-give-change',
    title: 'Give change safely',
    category: 'Money',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '2 min',
    xpReward: 20,
    instructor: 'Vusani Coach',
    summary: 'Avoid short-change scams, fake notes, and rush-hour cash losses.',
    accentHex: '#0A3D2C',
    steps: [
      'Always lay the customer’s note flat beside your cash box until change is counted.',
      'Check watermarks, texture, and ink on large USD bills.',
      'State the note value out loud ("From your $20 bill…").',
      'Count change back slowly from item price up to the note value.',
      'Store large bills out of sight — keep only small float handy.',
    ],
    example: {
      heading: 'Counting up method',
      detail: 'Item is $3.50, customer pays $10.00 (≈ ZiG 270). Hand $0.50 → "$4", $1 → "$5", $5 bill → "$10".',
    },
    commonMistake: 'Putting the customer’s bill inside the box immediately before agreeing what they paid.',
    quiz: makeQuiz(
      { question: 'Keep the customer’s bill…', options: ['Visible until change is done', 'Hidden in your pocket', 'Under the counter'], correctIndex: 0, explanation: 'Prevents "I gave you a $20, not a $10" disputes.' },
      { question: 'Safe rule for large bills:', options: ['Stack on the counter', 'Keep tucked safely away', 'Show everyone'], correctIndex: 1, explanation: 'Reduces theft risk during busy hours.' },
      { question: 'Counting change out loud helps…', options: ['Both parties avoid errors', 'Waste time', 'Confuse buyers'], correctIndex: 0, explanation: 'Clear verbal checks build trust and accuracy.' }
    ),
  },

  // ===================== SELLING (6) =====================
  {
    id: 'selling-whatsapp-catalogue',
    title: 'WhatsApp catalogue',
    category: 'Selling',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '4 min',
    xpReward: 30,
    instructor: 'Vusani Coach',
    summary: 'Turn WhatsApp Business into a tidy 24/7 shop customers can browse.',
    accentHex: '#C2410C',
    steps: [
      'Switch to the free WhatsApp Business app using your shop number.',
      'Open Tools → Catalogue → Add new item.',
      'Upload 2 clean photos (front and back or detail shot).',
      'Write exact price in USD (plus ZiG note if accepted) — never "DM for price".',
      'Add available sizes, flavours, or pickup area in the description.',
      'Share your catalogue link on your Status and Vusani profile.',
    ],
    example: {
      heading: 'Clear listing text',
      detail: 'Fleece Hoodie — $12.00 (ZiG 324) | Sizes M, L, XL | Black & Forest | Same-day Harare CBD pickup.',
    },
    commonMistake: 'Posting 10 blurry photos with no prices — buyers scroll away without messaging.',
    quiz: makeQuiz(
      { question: 'What boosts buyer replies most?', options: ['Writing "DM for price"', 'Showing exact price clearly', 'Posting no description'], correctIndex: 1, explanation: 'Buyers trust upfront pricing and reply ready to buy.' },
      { question: 'How many photos work best?', options: ['2–3 clear angles', '1 dark blur', '15 duplicates'], correctIndex: 0, explanation: 'Clear front and detail photos answer questions fast.' },
      { question: 'Where should you share the catalogue link?', options: ['Keep secret', 'WhatsApp Status & groups', 'Delete it'], correctIndex: 1, explanation: 'Easy access turns views into quick orders.' }
    ),
  },
  {
    id: 'selling-photo-product',
    title: 'Photo product with phone',
    category: 'Selling',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 25,
    instructor: 'Vusani Coach',
    summary: 'Clean, bright product photos using only daylight and a plain wall.',
    accentHex: '#C2410C',
    steps: [
      'Wipe your phone camera lens with a soft cloth first.',
      'Stand beside a window or outdoors in shade (avoid harsh midday sun).',
      'Use a plain white bedsheet, cardboard, or clean wall as background.',
      'Keep the product centered with space around it (great for Rail view!).',
      'Tap the product on screen to lock sharp focus before snapping.',
      'Take 1 front shot, 1 back shot, and 1 close-up of quality.',
    ],
    example: {
      heading: 'Clean vs messy photo',
      detail: 'A $15 dress hung on a clean plain wall converts far better — and unlocks Vusani Rail hanger display without ugly cutouts.',
    },
    commonMistake: 'Shooting indoors at night under one yellow bulb on top of a messy bed.',
    quiz: makeQuiz(
      { question: 'Best free lighting is…', options: ['Natural daylight near a window', 'Single yellow bulb', 'Pitch dark + flash'], correctIndex: 0, explanation: 'Soft daylight reveals true colour and quality.' },
      { question: 'First thing to do before shooting:', options: ['Wipe the camera lens', 'Turn on heavy filters', 'Zoom in 5x'], correctIndex: 0, explanation: 'Smudged lenses cause blurry haze.' },
      { question: 'Why use a plain background?', options: ['Product stands out cleanly', 'Looks busier', 'Hides the item'], correctIndex: 0, explanation: 'Plain backdrops look trustworthy and enable Rail cutouts.' }
    ),
  },
  {
    id: 'selling-talk-customer',
    title: 'Talk to customer',
    category: 'Selling',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 25,
    instructor: 'Vusani Coach',
    summary: 'Warm greetings and simple questions that turn browsers into loyal buyers.',
    accentHex: '#C2410C',
    steps: [
      'Greet politely within 30 seconds (or 5 min on WhatsApp).',
      'Ask one helpful question ("Who is it for / which size do you need?").',
      'Recommend the best match — don’t dump every item at once.',
      'Confirm price, payment method, and pickup/delivery time clearly.',
      'Thank the buyer warmly and invite them back.',
    ],
    example: {
      heading: 'Helpful WhatsApp reply',
      detail: 'Hie! Yes, Size L is in stock at $12 (ZiG 324). Should I keep one aside for pickup in town or delivery today?',
    },
    commonMistake: 'Replying with just "Yes" or "Available" and killing the conversation.',
    quiz: makeQuiz(
      { question: 'Which reply keeps the sale moving?', options: ['"Available"', '"Yes, in stock at $12 — pickup or delivery?"', 'Ignoring the chat'], correctIndex: 1, explanation: 'Clear next steps make buying effortless.' },
      { question: 'How fast should you reply on WhatsApp?', options: ['Within 5–15 minutes', 'Next week', 'Never'], correctIndex: 0, explanation: 'Fast replies win customers before they move on.' },
      { question: 'A warm thank-you creates…', options: ['Repeat buyers & referrals', 'Nothing', 'Lost stock'], correctIndex: 0, explanation: 'Friendly service builds your reputation.' }
    ),
  },
  {
    id: 'selling-too-expensive',
    title: 'Handle "too expensive"',
    category: 'Selling',
    type: 'free',
    priceUsd: 0,
    level: 'Intermediate',
    duration: '4 min',
    xpReward: 35,
    instructor: 'Vusani Coach',
    summary: 'Calm, confident responses that protect your margin without losing respect.',
    accentHex: '#C2410C',
    steps: [
      'Stay calm — never get defensive or argue.',
      'Agree that budgets matter ("I understand, cash is tight right now").',
      'Highlight what makes your item last longer or save them money.',
      'Offer a smaller pack/size option instead of cutting your profit.',
      'Use a bundle discount only when buying 2 or more items.',
    ],
    example: {
      heading: 'Offer smaller pack instead',
      detail: 'Instead of dropping a $10 jar (ZiG 270) to $7, offer a $5 half-jar or a 2-for-$18 bundle.',
    },
    commonMistake: 'Slashing your price immediately whenever someone asks for a discount.',
    quiz: makeQuiz(
      { question: 'Better than cutting profit on 1 item:', options: ['Offering a smaller pack', 'Selling at a loss', 'Getting angry'], correctIndex: 0, explanation: 'Smaller packs fit their budget while keeping your margin.' },
      { question: 'When does a discount make sense?', options: ['Every single buyer', 'Multi-item bundles', 'When already below cost'], correctIndex: 1, explanation: 'Bundles grow total sales value.' },
      { question: 'Best tone for objections:', options: ['Calm & respectful', 'Defensive', 'Rude'], correctIndex: 0, explanation: 'Respect keeps the door open for future orders.' }
    ),
  },
  {
    id: 'selling-deliver-harare',
    title: 'Deliver in Harare',
    category: 'Selling',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 25,
    instructor: 'Vusani Coach',
    summary: 'Pack safely, agree meeting points, and cut wasted delivery trips.',
    accentHex: '#C2410C',
    steps: [
      'Confirm landmark, suburb, and buyer phone number before dispatching.',
      'Pack fragile or food items sealed inside clean bags.',
      'Write buyer name, address, and amount clearly on the parcel.',
      'Agree the delivery fee upfront ($2.00 Vusani standard / agreed rate).',
      'Send a quick "Rider leaving now — ETA 30 min" message.',
    ],
    example: {
      heading: 'Delivery fee split example',
      detail: 'Product $10.00 + Delivery $2.00 = $12.00 (≈ ZiG 324). On Vusani Market, sellers also receive $0.20 (10%) delivery bonus.',
    },
    commonMistake: 'Sending stock across town without confirming the buyer is actually home.',
    quiz: makeQuiz(
      { question: 'Always confirm before dispatch:', options: ['Buyer is available & landmark', 'Nothing', 'Random street'], correctIndex: 0, explanation: 'Avoids expensive failed return trips.' },
      { question: 'Delivery fee should be agreed…', options: ['Upfront before sending', 'After arguments', 'Never'], correctIndex: 0, explanation: 'No surprises means happier buyers.' },
      { question: 'Labeling parcels helps…', options: ['Zero mix-ups', 'Slower dispatch', 'Lost bags'], correctIndex: 0, explanation: 'Clear labels protect multi-order deliveries.' }
    ),
  },
  {
    id: 'selling-vusani-marketplace',
    title: 'Sell on Vusani Marketplace',
    category: 'Selling',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '4 min',
    xpReward: 35,
    instructor: 'Vusani Coach',
    summary: 'List products, set stock/variants, pick Grid or Rail, and earn bonuses.',
    accentHex: '#C2410C',
    steps: [
      'Open Marketplace → My Products → Add Product.',
      'Upload clean photos (add Back photo for clothing items).',
      'Add sizes and colours with exact stock counts to avoid overselling.',
      'Fashion sellers: switch Shopfront Style to Rail in My Shop settings.',
      'Create a 2–5 item Bundle to increase average order value.',
      'Mark orders Ready for Pickup promptly to keep buyers happy.',
    ],
    example: {
      heading: 'Seller payout snapshot',
      detail: 'Sell 5 hoodies at $12 each = $60.00 (≈ ZiG 1,620) + $1.00 total delivery bonus (5 × $0.20).',
    },
    commonMistake: 'Leaving out-of-stock sizes enabled or forgetting to update stock counts.',
    quiz: makeQuiz(
      { question: 'Who should pick the Rail shopfront?', options: ['Clothing & fashion sellers', 'Bulk firewood', 'Plumbers'], correctIndex: 0, explanation: 'Rail displays hanging garments beautifully; Grid stays default for others.' },
      { question: 'Why set exact variant stock?', options: ['Blocks double-selling', 'Looks messy', 'Slows orders'], correctIndex: 0, explanation: 'Atomic variant stock prevents selling a sold-out size.' },
      { question: 'Seller delivery bonus on $2 fee:', options: ['$0.20 (10%)', '$0.00', '$5.00'], correctIndex: 0, explanation: 'Vusani rewards sellers with 10% of the delivery fee.' }
    ),
  },

  // ===================== FOOD (4) =====================
  {
    id: 'food-scones-costing',
    title: 'Scones costing',
    category: 'Food',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '4 min',
    xpReward: 30,
    instructor: 'Vusani Coach',
    summary: 'Know your exact cost per scone before baking a single tray.',
    accentHex: '#B45309',
    steps: [
      'Weigh and price flour, sugar, baking powder, oil/margarine, and milk.',
      'Add electricity, gas, or firewood share per batch.',
      'Count how many even-sized scones one batch yields (e.g. 24).',
      'Divide total batch cost by number of scones.',
      'Add packaging bags and target profit margin.',
    ],
    example: {
      heading: '24-scone batch costing',
      detail: 'Ingredients $3.20 + energy/bags $0.80 = $4.00 total (≈ ZiG 108). Cost per scone = $0.17. Sell 2 for $0.50 or 4 for $1.00 → $6.00 sales ($2.00 profit).',
    },
    commonMistake: 'Making uneven giant scones so you lose 4–6 pieces per tray.',
    quiz: makeQuiz(
      { question: 'If batch cost is $4.00 for 24 scones, cost each is…', options: ['~$0.17', '$1.00', '$0.50'], correctIndex: 0, explanation: '$4.00 ÷ 24 ≈ $0.167 per scone.' },
      { question: 'What protects batch yield?', options: ['Even measuring & cuts', 'Guessing scoop sizes', 'Skipping cost math'], correctIndex: 0, explanation: 'Consistent sizes keep profit predictable.' },
      { question: 'Don’t forget to add…', options: ['Gas/electricity & bags', 'Nothing', 'Yesterday’s mood'], correctIndex: 0, explanation: 'Energy and packaging are real cash costs.' }
    ),
  },
  {
    id: 'food-sadza-costing',
    title: 'Sadza plate costing',
    category: 'Food',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '4 min',
    xpReward: 30,
    instructor: 'Vusani Coach',
    summary: 'Price sadza + relish plates profitably without shrinking portions unfairly.',
    accentHex: '#B45309',
    steps: [
      'Calculate mealie-meal cost per serving scoop.',
      'Weigh protein (chicken/beef/kapenta) per plate consistently.',
      'Add veggies, tomatoes, onions, cooking oil, and spices per plate.',
      'Include takeaway foam/foil container and serviette cost.',
      'Set clear standard plate price vs extra relish add-on price.',
    ],
    example: {
      heading: 'Quarter chicken sadza plate',
      detail: 'Chicken $1.10 + sadza/veg $0.45 + gas/oil $0.25 + pack $0.20 = $2.00 cost (≈ ZiG 54). Sell at $3.00 (≈ ZiG 81) → $1.00 profit/plate.',
    },
    commonMistake: 'Serving huge free extras to friends — 3 freebies wipe out 6 plates of profit.',
    quiz: makeQuiz(
      { question: 'How do you keep food margin steady?', options: ['Standard scoop/portion size', 'Random servings', 'No container cost'], correctIndex: 0, explanation: 'Consistent portions guarantee profit per plate.' },
      { question: 'Takeaway container cost is…', options: ['Part of cost per plate', 'Free forever', 'Only for VIPs'], correctIndex: 0, explanation: 'At $0.20 per box, 50 plates cost $10 in packaging.' },
      { question: 'Cost $2.00, sell $3.00 — profit on 20 plates:', options: ['$20.00', '$2.00', '$60.00'], correctIndex: 0, explanation: '20 × $1.00 = $20.00 profit.' }
    ),
  },
  {
    id: 'food-hygiene-selling',
    title: 'Hygiene for selling',
    category: 'Food',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 25,
    instructor: 'Vusani Coach',
    summary: 'Simple daily kitchen hygiene habits that earn instant customer trust.',
    accentHex: '#B45309',
    steps: [
      'Wash hands with soap before handling food and after touching cash.',
      'Keep raw meat separate from cooked food and vegetables.',
      'Cover cooked trays cleanly to keep dust and flies off.',
      'Use clean tongs or gloves when packing scones or snacks.',
      'Wipe prep surfaces and coolers at the start and end of every shift.',
    ],
    example: {
      heading: 'Cash & food separation',
      detail: 'One spoon/tongs handles food; the other hand collects $1 notes and EcoCash phones. Customers notice clean service right away.',
    },
    commonMistake: 'Touching dirty bills and immediately picking up unwrapped bread or scones.',
    quiz: makeQuiz(
      { question: 'Smartest rule when taking cash?', options: ['Wash/sanitize or use tongs for food', 'Use same bare hand', 'Skip soap'], correctIndex: 0, explanation: 'Money carries heavy bacteria.' },
      { question: 'Raw meat should be stored…', options: ['Separate from ready food', 'On top of salad', 'In warm sun'], correctIndex: 0, explanation: 'Prevents dangerous cross-contamination.' },
      { question: 'Covered trays show customers…', options: ['Care & quality', 'Nothing', 'Higher risk'], correctIndex: 0, explanation: 'Visible cleanliness wins repeat food buyers.' }
    ),
  },
  {
    id: 'food-stock-expiry',
    title: 'Stock expiry',
    category: 'Food',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 25,
    instructor: 'Vusani Coach',
    summary: 'Use First-In, First-Out so food never rots on your shelves.',
    accentHex: '#B45309',
    steps: [
      'Write the purchase/prep date on every crate, bag, or tub.',
      'Place newer stock behind older stock (First-In, First-Out).',
      'Check expiry dates every morning before opening.',
      'Run a small discount bundle on items within 3 days of expiry.',
      'Track thrown-away items weekly to lower next week’s order.',
    ],
    example: {
      heading: 'Saving expiring milk/bread',
      detail: 'Better to sell 4 loaves at $0.75 ($3.00 / ZiG 81) than throw them out tomorrow for $0.00.',
    },
    commonMistake: 'Stacking fresh stock in front so old stock expires hidden at the back.',
    quiz: makeQuiz(
      { question: 'What does FIFO stand for?', options: ['First-In, First-Out', 'Fast-In, Free-Out', 'Find-It, Forget-Out'], correctIndex: 0, explanation: 'Sell older items before fresh arrivals.' },
      { question: 'Item expiring in 2 days:', options: ['Bundle or discount slightly', 'Ignore it', 'Hide the date'], correctIndex: 0, explanation: 'Recovering cash beats total spoilage loss.' },
      { question: 'Best time to check dates:', options: ['Every morning', 'Once a year', 'Never'], correctIndex: 0, explanation: 'Daily checks keep stock fresh and safe.' }
    ),
  },

  // ===================== FARMING (4) =====================
  {
    id: 'farming-broilers-50',
    title: 'Broilers $50 start',
    category: 'Farming',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '5 min',
    xpReward: 40,
    instructor: 'Vusani Coach',
    summary: 'Realistic budget and 6-week plan for starting a small broiler batch with $50.',
    accentHex: '#15803D',
    steps: [
      'Start small: 15–20 day-old chicks fit cleanly inside a $50 starter budget.',
      'Budget feed FIRST (starter + grower + finisher) — feed is ~65% of cost.',
      'Clean, disinfect, and pre-warm your brooding corner before chicks arrive.',
      'Keep clean water + stress pack ready on day 1.',
      'Track mortality and feed bags used each week.',
      'Pre-sell birds on WhatsApp in week 4 so all sell fast in week 6.',
    ],
    example: {
      heading: '$50 starter batch breakdown',
      detail: '20 chicks ($16) + Starter/Finisher feed ($26) + vaccine/bedding/charcoal ($8) = $50 (≈ ZiG 1,350). Sell 18 healthy birds × $6.00 = $108 sales ($58 gross surplus before next cycle).',
    },
    commonMistake: 'Spending all $50 on chicks with zero cash left for feed and heat.',
    quiz: makeQuiz(
      { question: 'Biggest cost in broilers is usually…', options: ['Feed (~65%)', 'Water', 'Facebook ads'], correctIndex: 0, explanation: 'Always budget full feed before buying chicks.' },
      { question: 'When should you start finding buyers?', options: ['Week 4 (before week 6)', 'After birds get old', 'Never'], correctIndex: 0, explanation: 'Pre-selling avoids feeding ready birds extra days.' },
      { question: 'Prepare before chicks arrive:', options: ['Clean warm brooder & water', 'Wait till they arrive', 'Cold wet floor'], correctIndex: 0, explanation: 'Day-1 warmth prevents early chick losses.' }
    ),
  },
  {
    id: 'farming-layers-feed',
    title: 'Layers feed costing',
    category: 'Farming',
    type: 'free',
    priceUsd: 0,
    level: 'Intermediate',
    duration: '4 min',
    xpReward: 35,
    instructor: 'Vusani Coach',
    summary: 'Match daily egg crates to feed bag spend so your flock pays for itself.',
    accentHex: '#15803D',
    steps: [
      'Measure daily feed weight per hen (~110–120g/day).',
      'Count eggs collected every morning and record broken eggs.',
      'Divide weekly feed spend by total trays collected.',
      'Compare cost per tray against local wholesale & retail prices.',
      'Cull non-laying hens cleanly after tracking production drops.',
    ],
    example: {
      heading: 'Weekly tray math',
      detail: '100 hens eating ~$85 feed/week producing 20 trays: feed cost/tray = $4.25. Wait — selling wholesale at $4.00 loses money! Retail at $5.00–$5.50 (≈ ZiG 135–149) protects profit.',
    },
    commonMistake: 'Feeding hens without tracking how many trays each bag actually produces.',
    quiz: makeQuiz(
      { question: 'Average daily feed per layer hen:', options: ['~110–120g', '2 kg', '10g'], correctIndex: 0, explanation: 'Measuring rations stops overfeeding waste.' },
      { question: 'If feed cost/tray is $4.25, selling at $4.00 means…', options: ['Losing $0.25 per tray', 'Great profit', 'Breaking even'], correctIndex: 0, explanation: 'Check feed-to-egg math every week.' },
      { question: 'Record daily:', options: ['Eggs collected & broken', 'Nothing', 'Guesses'], correctIndex: 0, explanation: 'Tracks flock health and true cost.' }
    ),
  },
  {
    id: 'farming-tomatoes-season',
    title: 'Tomatoes season',
    category: 'Farming',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '4 min',
    xpReward: 30,
    instructor: 'Vusani Coach',
    summary: 'Time your planting windows around Mbare price highs and frost risk.',
    accentHex: '#15803D',
    steps: [
      'Check Zimbabwe planting windows (avoid heavy frost in June–July valleys).',
      'Prepare raised beds and compost 2 weeks before transplanting.',
      'Stake and tie plants early so fruit stays clean off wet soil.',
      'Scout undersides of leaves twice weekly for blight and pests.',
      'Harvest at firm-pink stage for longer transport shelf life.',
    ],
    example: {
      heading: 'Timing beats volume',
      detail: 'In glut months, crates drop to $3–$5 (ZiG 81–135). Early/off-peak crates can fetch $10–$15 (ZiG 270–405) with the same labour.',
    },
    commonMistake: 'Planting at the exact same week as every neighbor without planning market buyers.',
    quiz: makeQuiz(
      { question: 'Why plant off-peak when safe?', options: ['Higher crate prices', 'Lower prices', 'More rot'], correctIndex: 0, explanation: 'Supply drops lift market prices.' },
      { question: 'Best harvest stage for transport:', options: ['Firm-pink', 'Overripe squishy', 'Tiny green'], correctIndex: 0, explanation: 'Firm-pink survives crates without bruising.' },
      { question: 'Staking tomatoes helps…', options: ['Cleaner fruit & less disease', 'More mud', 'Broken stems'], correctIndex: 0, explanation: 'Airflow cuts fungal rot.' }
    ),
  },
  {
    id: 'farming-goat-basics',
    title: 'Goat basics',
    category: 'Farming',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '4 min',
    xpReward: 30,
    instructor: 'Vusani Coach',
    summary: 'Dry housing, dipping, dosing, and breeding basics for healthy goats.',
    accentHex: '#15803D',
    steps: [
      'Build a raised, dry, draft-free kraal — goats hate mud and damp floors.',
      'Start with healthy local breeds suited to your area’s grazing.',
      'Follow a simple dipping and deworming schedule before rains.',
      'Provide clean drinking water and salt lick daily.',
      'Keep vaccination and kidding dates written in a notebook.',
    ],
    example: {
      heading: 'Starter trio value',
      detail: '2 does + 1 buck well kept can double herd size inside 12–18 months while building a $120+ emergency asset base.',
    },
    commonMistake: 'Letting goats sleep in wet mud during rainy season — causes foot rot fast.',
    quiz: makeQuiz(
      { question: 'Goats suffer most from…', options: ['Wet muddy sleeping floors', 'Dry raised floors', 'Clean water'], correctIndex: 0, explanation: 'Damp pens cause pneumonia and foot rot.' },
      { question: 'Smart routine before rainy season:', options: ['Deworming & dipping plan', 'Stop checking hooves', 'Skip shelter'], correctIndex: 0, explanation: 'Parasites spike fast in wet months.' },
      { question: 'Best starter breed choice:', options: ['Healthy local adapted breeds', 'Sick cheap bargains', 'Unknown imports'], correctIndex: 0, explanation: 'Local breeds handle heat and feed better.' }
    ),
  },

  // ===================== MUKANDO (3) =====================
  {
    id: 'mukando-rules',
    title: 'Start mukando rules',
    category: 'Mukando',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 30,
    instructor: 'Vusani Coach',
    summary: 'Write clear group rules upfront so your savings circle stays peaceful.',
    accentHex: '#0F766E',
    steps: [
      'Choose 5–10 trusted members who earn steady income.',
      'Fix the contribution amount (e.g. $20/week or $50/month).',
      'Set exact payment day, cutoff time, and EcoCash/cash receiver.',
      'Agree in writing how late payments and emergencies are handled.',
      'Log every round inside Vusani Mukando so everyone sees real receipts.',
    ],
    example: {
      heading: '8-member weekly pool',
      detail: '8 members × $25/week = $200 USD gross pool. With no Vusani fee ($0.00), pool payout = $200.00 (recipient bears any network transfer fee).',
    },
    commonMistake: 'Starting a group with verbal promises only and no written deadline rules.',
    quiz: makeQuiz(
      { question: 'Best first step in starting Mukando:', options: ['Written rules agreed by all', 'Secret payout dates', 'No deadline'], correctIndex: 0, explanation: 'Written rules prevent misunderstandings.' },
      { question: 'Ideal group size to start:', options: ['5–10 trusted people', '100 strangers', '2 people'], correctIndex: 0, explanation: 'Smaller trusted groups stay accountable.' },
      { question: 'Logging payments inside Vusani gives…', options: ['Transparent receipts for all', 'Confusion', 'Hidden balances'], correctIndex: 0, explanation: 'Everyone verifies contributions live.' }
    ),
  },
  {
    id: 'mukando-payout-order',
    title: 'Payout order',
    category: 'Mukando',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 25,
    instructor: 'Vusani Coach',
    summary: 'Fair ways to pick who gets paid first without arguments.',
    accentHex: '#0F766E',
    steps: [
      'Hold a transparent live draw (names in a bowl or digital shuffle).',
      'Allow urgent-need swaps only if both members agree publicly.',
      'Put newer or less-known members in middle/later slots first cycle.',
      'Post the full payout calendar inside your group chat.',
      'Confirm receipt with a signed tick after every payout.',
    ],
    example: {
      heading: 'Transparent slot table',
      detail: 'Cycle 1: Rudo · Cycle 2: Tinashe · Cycle 3: Chipo · Cycle 4: Farai — posted before Day 1 so nobody feels bypassed.',
    },
    commonMistake: 'Letting the group chair silently rearrange payout turns mid-cycle.',
    quiz: makeQuiz(
      { question: 'Fairest way to assign turns:', options: ['Open live draw agreed by all', 'Chair picks friends', 'Change weekly'], correctIndex: 0, explanation: 'Transparency keeps trust strong.' },
      { question: 'Where should new members sit in cycle 1?', options: ['Later slots until trusted', 'Always #1', 'No tracking'], correctIndex: 0, explanation: 'Reduces flight risk after early payout.' },
      { question: 'After every payout, always…', options: ['Record confirmation receipt', 'Forget who got paid', 'Delete messages'], correctIndex: 0, explanation: 'Clear receipts protect both sides.' }
    ),
  },
  {
    id: 'mukando-late-payer',
    title: 'Late payer plan',
    category: 'Mukando',
    type: 'free',
    priceUsd: 0,
    level: 'Intermediate',
    duration: '3 min',
    xpReward: 30,
    instructor: 'Vusani Coach',
    summary: 'Handle missed or late contributions calmly without wrecking the whole pool.',
    accentHex: '#0F766E',
    steps: [
      'Set a 24-hour grace window before any penalty applies.',
      'Add a small fair late fee (agreed upfront) that boosts the emergency pot.',
      'Ask members to notify the group 2 days early if facing a crisis.',
      'Pause their future payout slot until arrears are cleared.',
      'Replace repeat defaulters only at the end of a completed cycle.',
    ],
    example: {
      heading: 'Fair grace rule',
      detail: 'Due Friday 5pm · Grace until Saturday 5pm · $2 late fee (≈ ZiG 54) goes into group buffer fund.',
    },
    commonMistake: 'Publicly shaming someone first before checking if it’s an emergency or EcoCash delay.',
    quiz: makeQuiz(
      { question: 'Smart first protection for late payments:', options: ['24-hour grace & upfront fee rule', 'Instant fight', 'No rule at all'], correctIndex: 0, explanation: 'Pre-agreed steps remove personal drama.' },
      { question: 'If someone paid early then stops contributing:', options: ['Hold agreed guarantee / pause next cycle', 'Give them another payout', 'Ignore'], correctIndex: 0, explanation: 'Protects members still waiting for payouts.' },
      { question: 'Where should small late fees go?', options: ['Group buffer/emergency pot', 'One person’s airtime', 'Nowhere'], correctIndex: 0, explanation: 'Benefits the whole circle fairly.' }
    ),
  },

  // ===================== AI & PHONE SKILLS (3+) =====================
  {
    id: 'ai-ask-vusani',
    title: 'Ask Vusani AI',
    category: 'AI',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 30,
    instructor: 'Vusani Coach',
    summary: 'Ask sharper prompts so Vusani AI gives exact Zimbabwe pricing & action plans.',
    accentHex: '#6D28D9',
    steps: [
      'Open the AI tab (green orb in bottom navigation).',
      'Include your business type, city, and budget in your question.',
      'Ask for a concrete checklist or USD/ZiG table — not vague tips.',
      'Switch between Friend mode (simple Shona/English mix) and Professional.',
      'Use Voice Partner when your hands are busy packing orders.',
    ],
    example: {
      heading: 'Weak vs sharp prompt',
      detail: 'Weak: "How do I sell?" → Sharp: "I bake scones in Warren Park with $20 (ZiG 540). Give me a price list and 3 WhatsApp promos."',
    },
    commonMistake: 'Asking 3-word vague prompts and expecting tailored local numbers.',
    quiz: makeQuiz(
      { question: 'What makes an AI prompt much better?', options: ['City, budget & business type', 'Just writing "Help"', 'Typing in all caps'], correctIndex: 0, explanation: 'Context gives you tailored practical answers.' },
      { question: 'Best mode when hands are busy:', options: ['Voice Partner', 'Closing the app', 'Typing slowly'], correctIndex: 0, explanation: 'Talk hands-free while running your stall.' },
      { question: 'Switch AI tone with…', options: ['Friend / Professional toggle', 'Reinstalling app', 'Deleting chats'], correctIndex: 0, explanation: 'Match casual coaching or formal proposals.' }
    ),
  },
  {
    id: 'phone-make-poster',
    title: 'Make poster',
    category: 'Phone Skills',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 25,
    instructor: 'Vusani Coach',
    summary: 'Create crisp WhatsApp promo posters in 2 minutes using your phone.',
    accentHex: '#0369A1',
    steps: [
      'Start with ONE clean product photo (good daylight, plain wall).',
      'Write a short 4-word headline (e.g. "FRESH SCONES DAILY").',
      'Show the price big and bold in USD (plus ZiG if accepted).',
      'Add only your WhatsApp number or pickup suburb — avoid clutter.',
      'Save in high contrast so it reads clearly on small Android screens.',
    ],
    example: {
      heading: 'Clean poster layout',
      detail: 'Photo top 60% · Bold title · "$1 = 4 SCONES (ZiG 27)" · "Call/App 077… Glen View". Done in 2 minutes!',
    },
    commonMistake: 'Packing 10 fonts, 8 emojis, and tiny unreadable paragraphs onto one poster.',
    quiz: makeQuiz(
      { question: 'Most important text on a sales poster:', options: ['Product + bold price + contact', 'Your life story', 'Tiny footnotes'], correctIndex: 0, explanation: 'Buyers scan Status posters in 2 seconds.' },
      { question: 'How many main fonts should you use?', options: ['1–2 clean fonts', '8 mixed fonts', 'All cursive'], correctIndex: 0, explanation: 'Simple contrast reads effortlessly.' },
      { question: 'Too much clutter makes buyers…', options: ['Skip right past', 'Buy twice as much', 'Zoom for 5 min'], correctIndex: 0, explanation: 'Clean space draws the eye to your product.' }
    ),
  },
  {
    id: 'phone-spot-scam',
    title: 'Spot scam message',
    category: 'Phone Skills',
    type: 'free',
    priceUsd: 0,
    level: 'Beginner',
    duration: '3 min',
    xpReward: 35,
    instructor: 'Vusani Coach',
    summary: 'Protect your EcoCash PIN, OTP codes, and shop stock from common Zimbabwe scams.',
    accentHex: '#0369A1',
    steps: [
      'Never share your EcoCash PIN or 6-digit OTP code with ANY caller.',
      'Verify EcoCash payments by checking YOUR wallet balance — not forwarded SMS.',
      'Beware "urgent double your money" or fake prize links.',
      'Double-check spelling on lookalike sender names.',
      'Block & report suspicious accounts inside Vusani immediately.',
    ],
    example: {
      heading: 'Fake payment SMS trick',
      detail: 'A scammer sends a fake text saying "$45 sent". Always dial *151# or check your real EcoCash app balance BEFORE handing over goods.',
    },
    commonMistake: 'Releasing goods after glancing at the buyer’s phone screen instead of your own balance.',
    quiz: makeQuiz(
      { question: 'Safe proof that EcoCash money arrived:', options: ['Your own real wallet balance', 'Buyer’s screenshot', 'Forwarded SMS'], correctIndex: 0, explanation: 'Screenshots and SMS texts can be forged easily.' },
      { question: 'Who should ever know your PIN / OTP?', options: ['Nobody — never share it', 'Helpful callers', 'Delivery stranger'], correctIndex: 0, explanation: 'Real support staff never ask for your PIN.' },
      { question: 'What to do with scam accounts:', options: ['Block & report immediately', 'Send test money', 'Click their link'], correctIndex: 0, explanation: 'Protects you and other Vusani users.' }
    ),
  },

  // ===================== PAID FULL COURSES ($5-$10, FIRST LESSON FREE PREVIEW) =====================
  {
    id: 'course-poultry-masterclass',
    title: 'Full Poultry Business Course (0 to Profit)',
    category: 'Farming',
    type: 'paid',
    priceUsd: 8,
    level: 'Intermediate',
    duration: '35 min',
    xpReward: 120,
    instructor: 'Vusani Agro Team',
    summary: '5 complete modules covering brooding, feed math, disease prevention, and direct wholesale buyers.',
    accentHex: '#15803D',
    steps: [
      'Module 1 (Free Preview): Site setup & $50 starter budget',
      'Module 2: Biosecurity, vaccination & brooding heat chart',
      'Module 3: Feed conversion tracking (FCR) in USD & ZiG',
      'Module 4: Finding steady restaurant & butcher buyers',
      'Module 5: Reinvesting profits to scale from 20 to 200 birds',
    ],
    example: {
      heading: 'Full 200-bird cycle target',
      detail: 'Scaling smartly spreads heating & transport overhead, targeting lower cost/bird and consistent 6-week cycles.',
    },
    commonMistake: 'Scaling from 20 to 200 birds before locking in repeat buyers.',
    quiz: makeQuiz(
      { question: 'Best time to scale up flock size:', options: ['After locking repeat buyers', 'Day 1 with zero customers', 'Without record books'], correctIndex: 0, explanation: 'Sales certainty funds expansion safely.' },
      { question: 'What is included in Module 1?', options: ['Free preview lesson', 'Nothing', 'Hidden fee'], correctIndex: 0, explanation: 'First lesson is always free to preview.' },
      { question: 'Creator revenue split on Vusani courses:', options: ['90% creator / 10% orphans', '50 / 50', '10 / 90'], correctIndex: 0, explanation: 'Creators keep 90% and 10% supports orphans.' }
    ),
    modules: [
      {
        title: 'Lesson 1 — Site Setup & $50 Budget (Free Preview)',
        lesson: 'Clean, disinfect, and warm your brooder 24 hours before chicks arrive. Keep drinker height at chick back level and record every dollar spent on Day 1.',
        freePreview: true,
        checklist: ['Disinfect pen and dry completely', 'Lay clean wood shavings 5cm deep', 'Prepare clean sugar/stress-pack water'],
      },
      {
        title: 'Lesson 2 — Vaccination & Biosecurity Chart',
        lesson: 'Simple footbath at the door, separate slippers for the pen, and exact Newcastle/Gumboro reminder dates.',
        checklist: ['Place disinfectant footbath', 'Save vaccine dates in Planner'],
      },
      {
        title: 'Lesson 3 — Feed Tracking & Buyers',
        lesson: 'Log kg fed vs live weight every week. Lock WhatsApp pre-orders from Week 4.',
        checklist: ['Weigh 5 sample birds weekly', 'Message 15 repeat buyers in Week 4'],
      },
    ],
  },
  {
    id: 'course-retail-pricing',
    title: 'Small Shop Profit & Cashflow System',
    category: 'Money',
    type: 'paid',
    priceUsd: 6,
    level: 'Intermediate',
    duration: '28 min',
    xpReward: 100,
    instructor: 'Vusani Finance Coaches',
    summary: 'Complete USD/ZiG pricing sheets, stock reorder rules, and EcoCash reconciliation.',
    accentHex: '#0A3D2C',
    steps: [
      'Module 1 (Free Preview): Dual-currency cashbox setup',
      'Module 2: Supplier comparison & bulk buying math',
      'Module 3: Monthly profit & loss in 10 minutes',
      'Module 4: Moving slow stock with smart bundles',
    ],
    example: {
      heading: 'Smart bundle lift',
      detail: 'Turning $10 single sales into $14 bundles adds ~$400/month in turnover with no extra kombi trips.',
    },
    commonMistake: 'Restocking slow items just because a supplier offered a "deal".',
    quiz: makeQuiz(
      { question: 'What speeds up cashflow most?', options: ['Moving fast stock & bundles', 'Buying slow unsold items', 'Skipping counts'], correctIndex: 0, explanation: 'Fast inventory keeps cash working.' },
      { question: 'Free preview covers…', options: ['Lesson 1 before paying', 'Nothing', 'Only checkout'], correctIndex: 0, explanation: 'Try Lesson 1 free before unlocking the full course.' },
      { question: 'Monthly P&L checks…', options: ['True profit after all costs', 'Total likes', 'Phone battery'], correctIndex: 0, explanation: 'Shows what cash you actually kept.' }
    ),
    modules: [
      {
        title: 'Lesson 1 — Dual-Currency Cashbox (Free Preview)',
        lesson: 'Keep separate USD and ZiG slots, log daily exchange rate at morning opening, and balance cash every evening before leaving the shop.',
        freePreview: true,
        checklist: ['Label USD and ZiG trays', 'Record opening rate daily', 'Balance cash every evening'],
      },
      {
        title: 'Lesson 2 — Supplier Bulk Math',
        lesson: 'Compare landed cost including kombi fare and delivery time across at least 2 suppliers.',
        checklist: ['Call 2 suppliers before restocking', 'Compare unit landed cost'],
      },
    ],
  },
];
