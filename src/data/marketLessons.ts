export type LessonLevel = 'beginner' | 'intermediate' | 'advanced';
export type LessonType =
  | 'Foundation'
  | 'Technical'
  | 'Advanced'
  | 'Psychology'
  | 'Zimbabwe'
  | 'Quiz'
  | 'Exam';

export interface MarketLessonItem {
  id: string;
  order: number;
  number: string;
  level: LessonLevel;
  type: LessonType;
  durationMinutes: number;
  xpReward: number;
  virtualBonus: number;
  title: string;
  summary: string;
  takeaways: string[];
  chartPreset: {
    symbol: string;
    timeframe: string;
    indicators: boolean;
    chartType: 'candlestick' | 'line';
  };
  quiz: {
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  };
}

export const MARKET_LESSONS_30: MarketLessonItem[] = [
  // LEVEL 1: BEGINNER — "Start Here" (Lessons 1-10)
  {
    id: 'lesson-1',
    order: 1,
    number: '01',
    level: 'beginner',
    type: 'Foundation',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'What is Forex? What is Trading? (English + ChiShona)',
    summary:
      'Forex (Foreign Exchange) means exchanging one country’s money for another — just like changing USD to South African Rand (ZAR) or ZiG at a bureau de change in Harare. MuChiShona: Kutengesa mari kana zvinhu pakuchinja kwemitengo (buying low, selling high) uchishandisa ruzivo, kwete kubheja.',
    takeaways: [
      'Forex simply compares the strength of one currency against another (e.g., EUR vs USD).',
      'Trading is buying an asset when undervalued or selling when overpriced — it is a skill, not lottery gambling.',
      'Chidzidzo (Shona): Usambopinda mutrade usina plan kana stop loss.',
    ],
    chartPreset: { symbol: 'EURUSD', timeframe: '1h', indicators: false, chartType: 'candlestick' },
    quiz: {
      question: 'In simple terms, what are you doing when trading Forex?',
      options: [
        'Exchanging one currency for another based on relative value changes',
        'Spinning a lucky wheel for instant money',
        'Sending cash to an Instagram stranger to double it',
      ],
      correctIndex: 0,
      explanation: 'Forex trading compares how strong one currency is relative to another.',
    },
  },
  {
    id: 'lesson-2',
    order: 2,
    number: '02',
    level: 'beginner',
    type: 'Foundation',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'What is Money? USD, ZiG, Gold & BTC — Why Prices Move',
    summary:
      'Prices move because of Supply and Demand. When global investors feel uncertain or inflation rises, demand shifts into Gold (XAU/USD) or strong currencies like USD. In Zimbabwe, businesses track USD, ZiG, Rand, and Gold together to protect purchasing power.',
    takeaways: [
      'Higher demand + limited supply pushes prices UP; heavy selling pushes prices DOWN.',
      'Central bank interest rates, inflation reports, and mining output shift global capital daily.',
      'Gold has preserved real purchasing power for centuries during currency turbulence.',
    ],
    chartPreset: { symbol: 'XAUUSD', timeframe: '1d', indicators: false, chartType: 'candlestick' },
    quiz: {
      question: 'What is the fundamental force that causes Gold, BTC, or USD/ZAR prices to move?',
      options: ['Fixed government posters', 'Shifting Supply and Demand from buyers and sellers', 'Random phone battery levels'],
      correctIndex: 1,
      explanation: 'Every tick reflects buyers (demand) and sellers (supply) agreeing on a live market price.',
    },
  },
  {
    id: 'lesson-3',
    order: 3,
    number: '03',
    level: 'beginner',
    type: 'Foundation',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Currency Pairs: EUR/USD, GBP/USD & USD/ZAR Explained',
    summary:
      'Every Forex quote has two currencies: the Base (first) and Quote (second). In EUR/USD = 1.0850, 1 Euro costs 1.0850 US Dollars. In USD/ZAR = 18.20, 1 US Dollar buys 18.20 South African Rand — vital for Zim cross-border traders.',
    takeaways: [
      'Buying EUR/USD means you expect the Euro (first) to rise against the US Dollar (second).',
      'If USD/ZAR goes from 18.00 to 18.70, the US Dollar strengthened against the Rand.',
      'Always check which currency comes first before hitting BUY or SELL.',
    ],
    chartPreset: { symbol: 'USDZAR', timeframe: '1d', indicators: false, chartType: 'line' },
    quiz: {
      question: 'In the pair EUR/USD, which currency is the Base currency (the 1 unit being priced)?',
      options: ['EUR (Euro)', 'USD (US Dollar)', 'ZAR (Rand)'],
      correctIndex: 0,
      explanation: 'The first currency listed in any pair is always the Base currency.',
    },
  },
  {
    id: 'lesson-4',
    order: 4,
    number: '04',
    level: 'beginner',
    type: 'Zimbabwe',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Pips, Lots & Leverage — With Real $10 Zim Examples',
    summary:
      'A Pip is the smallest standard price step (0.0001 on EUR/USD). A Lot measures trade size: 1.00 Standard Lot, 0.10 Mini Lot, or 0.01 Micro Lot. With a $10–$50 small account, beginners ONLY ever use 0.01 Micro Lots (~$0.10 per pip) and avoid excessive leverage.',
    takeaways: [
      'Micro lot (0.01) keeps risk tiny so a 20-pip stop-loss loses only ~$2 instead of wiping a $10 account.',
      'High leverage magnifies BOTH gains and losses — treat leverage with extreme caution.',
      'Calculate dollar risk BEFORE choosing your lot/unit size.',
    ],
    chartPreset: { symbol: 'EURUSD', timeframe: '15m', indicators: false, chartType: 'candlestick' },
    quiz: {
      question: 'Why should a small beginner account ($10–$50) only use 0.01 Micro Lots?',
      options: [
        'Because 0.01 lots keep each pip movement small and protect the account from fast blow-ups',
        'Because micro lots guarantee every trade wins',
        'Because 1.00 standard lots are only for Sundays',
      ],
      correctIndex: 0,
      explanation: 'Tiny position sizing protects small accounts so you can survive normal market swings.',
    },
  },
  {
    id: 'lesson-5',
    order: 5,
    number: '05',
    level: 'beginner',
    type: 'Technical',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'How to Read a Chart — Green Candles vs Red Candles',
    summary:
      'Candlesticks show four facts per time period: Open, High, Low, Close. A green (lime) candle closes ABOVE where it opened (buyers won that bar). A red candle closes BELOW where it opened (sellers won). Volume bars below show how much activity backed that move.',
    takeaways: [
      'Candle Body = distance between Open and Close price.',
      'Upper/Lower Wicks = extreme highs and lows rejected before the candle closed.',
      'High volume + strong green body indicates convinced buyer demand.',
    ],
    chartPreset: { symbol: 'BTCUSD', timeframe: '15m', indicators: false, chartType: 'candlestick' },
    quiz: {
      question: 'What does a solid green/lime candle tell you about that time period?',
      options: [
        'The closing price finished higher than the opening price',
        'The market was closed all day',
        'No buyers participated',
      ],
      correctIndex: 0,
      explanation: 'Green/bullish candles print whenever Close > Open.',
    },
  },
  {
    id: 'lesson-6',
    order: 6,
    number: '06',
    level: 'beginner',
    type: 'Foundation',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Buy vs Sell — When to Buy Gold, When to Sell',
    summary:
      'In modern markets you can profit in two directions: BUY (Go Long) when you expect price to climb, or SELL (Go Short) when you expect price to drop. Wait for price to bounce off support before Buying, or reject heavy resistance before Selling.',
    takeaways: [
      'BUY / LONG profits when Exit Price > Entry Price.',
      'SELL / SHORT profits when Exit Price < Entry Price.',
      'Never buy blindly right after a huge vertical spike — wait for structure.',
    ],
    chartPreset: { symbol: 'XAUUSD', timeframe: '15m', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'If you SELL (Short) Gold at $2,650 and close the trade at $2,620, what happens?',
      options: ['You make a profit on the $30 drop', 'You lose money because price fell', 'The trade cancels automatically'],
      correctIndex: 0,
      explanation: 'Short selling earns profit when the asset drops below your entry price.',
    },
  },
  {
    id: 'lesson-7',
    order: 7,
    number: '07',
    level: 'beginner',
    type: 'Zimbabwe',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'What is a Broker? Demo vs Real — Never Pay a Stranger',
    summary:
      'A regulated broker gives you software access to market feeds. Always learn on a free Demo/Virtual account first (like Vusani’s $10,000 paper trading account). Warning for Zim youth: NEVER send EcoCash or USD to someone claiming "I trade for you and double your money in 48 hours".',
    takeaways: [
      'Verify broker regulation (FSCA, FCA, ASIC) before ever considering real funds.',
      'Real trading has no guaranteed weekly percentages — anyone promising fixed returns is running a scam.',
      'Use Vusani Virtual Practice until you understand risk completely.',
    ],
    chartPreset: { symbol: 'BTCUSD', timeframe: '1h', indicators: false, chartType: 'candlestick' },
    quiz: {
      question: 'Someone on WhatsApp promises to turn $50 into $400 by Friday if you EcoCash them. What should you do?',
      options: [
        'Block and avoid them immediately — guaranteed profit schemes are scams',
        'Send half your savings to test it',
        'Share your bank PIN with them',
      ],
      correctIndex: 0,
      explanation: 'Legitimate markets never guarantee doubled money in days.',
    },
  },
  {
    id: 'lesson-8',
    order: 8,
    number: '08',
    level: 'beginner',
    type: 'Foundation',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'How to Open Your First Virtual Trade in Vusani',
    summary:
      'Look at the Practice Order Ticket below the chart: pick an asset (Gold, BTC, or EUR/USD), use the 1% or 2% Equity button to size safely, set your Stop-Loss, write one line in your Trade Journal explaining WHY you are entering, and tap BUY or SELL.',
    takeaways: [
      'Load live quotes on BTCUSD, XAUUSD, or EURUSD directly inside this terminal.',
      'Use 1% Eq or 2% Eq buttons so position sizes stay disciplined.',
      'Write your hypothesis in the Trade Journal BEFORE clicking execute.',
    ],
    chartPreset: { symbol: 'XAUUSD', timeframe: '15m', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'Which habit turns virtual practice into real trading education?',
      options: [
        'Writing your trade reason in the Trade Journal and sizing with 1%-2% risk',
        'Clicking BUY with 100% of balance blindly',
        'Never looking at the Stop-Loss field',
      ],
      correctIndex: 0,
      explanation: 'Documented setup reasons plus controlled sizing build repeatable skill.',
    },
  },
  {
    id: 'lesson-9',
    order: 9,
    number: '09',
    level: 'beginner',
    type: 'Foundation',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Stop Loss & Take Profit — Protecting Capital',
    summary:
      'A Stop-Loss (SL) automatically exits a wrong trade so a small dip doesn’t become an account wipeout. A Take-Profit (TP) locks in gains automatically at your target. Always set your TP at least 2x farther from entry than your SL (2:1 Reward-to-Risk).',
    takeaways: [
      'No Stop-Loss = unlimited downside risk.',
      'With a 2:1 Reward-to-Risk ratio, even winning 4 out of 10 trades keeps you profitable.',
      'Never drag your Stop-Loss further away out of hope when a trade goes red.',
    ],
    chartPreset: { symbol: 'BTCUSD', timeframe: '15m', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'If your Stop-Loss risks $20, what should a healthy 2:1 Take-Profit target aim for?',
      options: ['$10', '$20', '$40 or more'],
      correctIndex: 2,
      explanation: 'A 2:1 ratio targets at least double the profit ($40) compared to the planned risk ($20).',
    },
  },
  {
    id: 'lesson-10',
    order: 10,
    number: '10',
    level: 'beginner',
    type: 'Quiz',
    durationMinutes: 7,
    xpReward: 100,
    virtualBonus: 600,
    title: 'Quiz 1: Beginner Graduation Test (+100 XP & +$500 Bonus)',
    summary:
      'Congratulations on reaching Lesson 10! Pass this Beginner Check to unlock Level 2: Intermediate ("Read The Market"), earn +100 XP, and receive a +$500 Level 1 Virtual Capital Bonus on top of your +$100 lesson reward.',
    takeaways: [
      'You understand Forex pairs, Gold/USD/ZiG drivers, pips, micro lots, and candles.',
      'You know why regulated demo practice beats signal scams.',
      'Passing unlocks Lesson 11 (Support & Resistance) and Level 2 skills.',
    ],
    chartPreset: { symbol: 'EURUSD', timeframe: '15m', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'Which statement combines ALL core rules of a safe beginner trader?',
      options: [
        'Practice on demo first, use small lot sizing (1%-2% risk), always place a Stop-Loss, and journal every trade',
        'Borrow money to trade max leverage without a Stop-Loss',
        'Pay a stranger on Telegram for guaranteed daily signals',
      ],
      correctIndex: 0,
      explanation: 'Capital preservation, small sizing, Stop-Loss discipline, and journaling are the true Level 1 foundation.',
    },
  },

  // LEVEL 2: INTERMEDIATE — "Read The Market" (Lessons 11-20)
  {
    id: 'lesson-11',
    order: 11,
    number: '11',
    level: 'intermediate',
    type: 'Technical',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Support & Resistance — Where Price Stops and Turns',
    summary:
      'Support is a floor where buyers repeatedly defend price; Resistance is a ceiling where sellers step in. Markets have memory: old resistance levels that break upward often flip into strong new support on a retest.',
    takeaways: [
      'Draw horizontal zones around swing highs and swing lows, not razor-thin single lines.',
      'Wait for a candle to close cleanly above resistance before calling a breakout.',
      'Retests of broken resistance give cleaner risk-to-reward than chasing the first spike.',
    ],
    chartPreset: { symbol: 'BTCUSD', timeframe: '1h', indicators: false, chartType: 'candlestick' },
    quiz: {
      question: 'When price cleanly breaks above a strong Resistance ceiling and pulls back to touch it, what can that ceiling become?',
      options: ['New Support floor', 'Invisible to buyers', 'Automatically frozen'],
      correctIndex: 0,
      explanation: 'Support-Resistance flip occurs when prior sellers cover and buyers defend the former ceiling.',
    },
  },
  {
    id: 'lesson-12',
    order: 12,
    number: '12',
    level: 'intermediate',
    type: 'Technical',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Trendlines — Uptrend, Downtrend or Sideways Range?',
    summary:
      'The trend is your tailwind. Uptrends print Higher Highs and Higher Lows. Downtrends print Lower Highs and Lower Lows. Sideways ranges bounce flat between ceiling and floor—where trend strategies get chopped up.',
    takeaways: [
      'Connect at least two clear swing lows to map an uptrend support line.',
      'Trade with the dominant trend rather than stepping in front of a runaway train.',
      'In sideways ranges, stay patient or buy near the range floor / sell near the ceiling.',
    ],
    chartPreset: { symbol: 'ETHUSD', timeframe: '1h', indicators: false, chartType: 'candlestick' },
    quiz: {
      question: 'How do you identify a textbook Uptrend on a price chart?',
      options: [
        'Lower Highs and Lower Lows',
        'Higher Highs and Higher Lows',
        'Completely flat horizontal dots',
      ],
      correctIndex: 1,
      explanation: 'Ascending peaks and ascending pullbacks show buyers absorbing supply at higher levels.',
    },
  },
  {
    id: 'lesson-13',
    order: 13,
    number: '13',
    level: 'intermediate',
    type: 'Technical',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Moving Averages — EMA-9 & SMA-20 Direction Lines',
    summary:
      'Toggle "EMA9/SMA20" on the live Vusani chart above! The lime EMA-9 reacts fast to recent price candles, while the cream SMA-20 smooths medium-term trend direction. When EMA-9 crosses above SMA-20, bullish momentum is strengthening.',
    takeaways: [
      'Price holding above both EMA-9 and SMA-20 confirms buyers control the trend.',
      'Pullbacks into EMA-9/SMA-20 inside a clean trend give disciplined low-risk entries.',
      'Ignore moving-average crossovers when the market is moving flat sideways.',
    ],
    chartPreset: { symbol: 'ETHUSD', timeframe: '15m', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'When the fast EMA-9 crosses ABOVE the slower SMA-20 during an expansion move, what does it signal?',
      options: [
        'Turning bullish short-term momentum',
        'The chart internet is disconnected',
        'Guaranteed crash to zero',
      ],
      correctIndex: 0,
      explanation: 'Fast EMA crossing above slower SMA signals accelerating upside momentum.',
    },
  },
  {
    id: 'lesson-14',
    order: 14,
    number: '14',
    level: 'intermediate',
    type: 'Technical',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'RSI Momentum — Spotting Overbought & Oversold Zones',
    summary:
      'The Relative Strength Index (RSI, 0 to 100) measures whether buyers or sellers are temporarily exhausted. Readings above 70 suggest an overbought stretch where chasing buys is risky; below 30 suggests an oversold stretch.',
    takeaways: [
      'RSI > 70 warns not to FOMO-buy late after a massive green rally.',
      'RSI < 30 warns not to panic-sell at the bottom of a sharp drop.',
      'Combine RSI with Support & Resistance — indicators alone are never enough.',
    ],
    chartPreset: { symbol: 'BTCUSD', timeframe: '1h', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'An RSI reading above 70 near major resistance warns traders about what?',
      options: [
        'Price may be stretched/overbought, making late chase buys risky',
        'You must double your lot size immediately',
        'RSI only works on weekends',
      ],
      correctIndex: 0,
      explanation: 'Overbought RSI warns that short-term buyers may pause or take profits.',
    },
  },
  {
    id: 'lesson-15',
    order: 15,
    number: '15',
    level: 'intermediate',
    type: 'Technical',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Candlestick Patterns — Hammer, Doji & Engulfing',
    summary:
      'Single candles and 2-bar patterns reveal turning points at key zones. A Hammer at Support (small body, long lower wick) shows buyers rejected lower prices. A Doji shows market indecision. A Bullish Engulfing bar swallows the prior red candle whole.',
    takeaways: [
      'Location matters: a Hammer at Support is meaningful; a Hammer mid-range is noise.',
      'Wait for the candle to FINISH closing before trusting the pattern.',
      'Engulfing candles backed by high volume show strong order-flow reversal.',
    ],
    chartPreset: { symbol: 'XAUUSD', timeframe: '15m', indicators: false, chartType: 'candlestick' },
    quiz: {
      question: 'Where is a Bullish Hammer candlestick (long lower wick) most meaningful?',
      options: [
        'At a strong Support zone after a pullback',
        'Randomly in the middle of nowhere with zero structure',
        'Only on a 1-second chart',
      ],
      correctIndex: 0,
      explanation: 'Patterns gain edge only when printed at clear Support or Resistance levels.',
    },
  },
  {
    id: 'lesson-16',
    order: 16,
    number: '16',
    level: 'intermediate',
    type: 'Technical',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Timeframes — 5m vs 1h vs Daily: Which Fits Beginners?',
    summary:
      'Beginners often burn out staring at hectic 1-minute or 5-minute charts where random spikes hit stops. Using 1h and 1d charts gives cleaner structure, spreads cost less relative to targets, and fits around school or running a business in Harare.',
    takeaways: [
      'Higher Timeframe (1d / 1h) sets the true map; lower timeframes (15m) fine-tune entry.',
      '1m scalping produces more fees, stress, and false breakouts for beginners.',
      'Check the 1d chart first before zooming into 15m.',
    ],
    chartPreset: { symbol: 'BTCUSD', timeframe: '1d', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'Why are 1-hour and Daily charts generally healthier for beginners than 1-minute charts?',
      options: [
        'They carry cleaner market structure, lower emotional noise, and less spread friction',
        'They ban Stop-Losses',
        'They change prices only once a year',
      ],
      correctIndex: 0,
      explanation: 'Higher timeframes filter out noisy micro-whipsaws.',
    },
  },
  {
    id: 'lesson-17',
    order: 17,
    number: '17',
    level: 'intermediate',
    type: 'Zimbabwe',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Gold (XAU/USD) — Why Zim Traders Love Gold & How It Moves',
    summary:
      'Zimbabwe is a major gold-producing nation, so XAU/USD resonates naturally with local traders. Gold reacts sharply to US Dollar swings, US interest rate news, and global safe-haven demand — often moving fast between London and New York market overlap.',
    takeaways: [
      'Peak Gold liquidity happens 14:30–18:00 CAT (London–New York overlap in Harare time).',
      'Gold moves bigger dollar distances than EUR/USD — reduce position size accordingly!',
      'Respect round psychological levels like $2,600, $2,650, and $2,700.',
    ],
    chartPreset: { symbol: 'XAUUSD', timeframe: '15m', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'When does Gold (XAU/USD) typically see its highest daily volume and cleanest liquidity in Zimbabwe (CAT)?',
      options: [
        'Around 14:30 to 18:00 CAT during the London–New York session overlap',
        'Sunday midnight when global banks are closed',
        'Only for 5 minutes at 03:00 AM',
      ],
      correctIndex: 0,
      explanation: 'London and New York overlap delivers peak institutional volume on Gold.',
    },
  },
  {
    id: 'lesson-18',
    order: 18,
    number: '18',
    level: 'intermediate',
    type: 'Technical',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'News Trading — US Jobs (NFP) & Rate Spikes',
    summary:
      'Every first Friday of the month at 14:30/15:30 CAT, US Non-Farm Payrolls (NFP) and central bank decisions cause huge two-way wicks on USD and Gold. Spreads widen dramatically. Smart traders either stand aside 15 minutes before/after news or keep strict low risk.',
    takeaways: [
      'Check high-impact USD news events before opening intraday Gold or EUR/USD trades.',
      'News spikes can jump right past tight Stop-Losses (slippage).',
      'Waiting 15–30 minutes after the release lets the true direction settle.',
    ],
    chartPreset: { symbol: 'EURUSD', timeframe: '5m', indicators: false, chartType: 'candlestick' },
    quiz: {
      question: 'What often happens to bid-ask spreads and wicks seconds before high-impact US Jobs (NFP) news?',
      options: [
        'Spreads widen and erratic spikes can whip both directions rapidly',
        'Prices freeze completely for 24 hours',
        'Every broker waives spreads to zero',
      ],
      correctIndex: 0,
      explanation: 'Liquidity providers pull resting orders during major announcements, widening spreads.',
    },
  },
  {
    id: 'lesson-19',
    order: 19,
    number: '19',
    level: 'intermediate',
    type: 'Technical',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Risk Management — The 2% Rule on a $10,000 Portfolio',
    summary:
      'Never risk more than 1% to 2% of your account on any single trade. On a $10,000 virtual account, 2% risk equals max $200 potential loss at Stop-Loss. Even if you hit a brutal 5-loss cold streak, you still keep 90% of your capital to recover calmly.',
    takeaways: [
      '10% loss requires +11% to recover; 50% loss requires +100% to recover!',
      'Use Vusani’s 1% Eq and 2% Eq buttons in the Execution Desk to stay disciplined.',
      'Surviving cold streaks is what separates long-term traders from gamblers.',
    ],
    chartPreset: { symbol: 'BTCUSD', timeframe: '15m', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'Under the 2% Risk Rule on a $10,000 virtual balance, what is the maximum loss you allow if your Stop-Loss is hit?',
      options: ['$200', '$2,000', '$5,000'],
      correctIndex: 0,
      explanation: '2% of $10,000 is $200 — preserving 98% of equity even after a loss.',
    },
  },
  {
    id: 'lesson-20',
    order: 20,
    number: '20',
    level: 'intermediate',
    type: 'Quiz',
    durationMinutes: 7,
    xpReward: 200,
    virtualBonus: 100,
    title: 'Quiz 2: Intermediate Test + Trade Practice (+200 XP)',
    summary:
      'Level 2 Mastery Check! You now know Support & Resistance, Trendlines, EMA-9/SMA-20, RSI, Candlestick Patterns, Timeframes, Gold cycles, News risk, and the 2% Rule. Practice at least 5 virtual trades with SL/TP and pass this quiz to unlock Level 3!',
    takeaways: [
      'Combine higher-timeframe trend + key level + candlestick confirmation before entering.',
      'Aim for 5 documented practice trades in the Execution Desk using the 2% Rule.',
      'Passing unlocks Level 3: Advanced — "Trade Like A Pro".',
    ],
    chartPreset: { symbol: 'XAUUSD', timeframe: '15m', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'Which three elements align to form a high-probability Intermediate trade setup?',
      options: [
        'Trend direction + Key Support/Resistance zone + Confirmation candle with 2% risk Stop-Loss',
        'Guessing direction during NFP news with zero Stop-Loss',
        'Trading 1-minute noise without looking at higher timeframes',
      ],
      correctIndex: 0,
      explanation: 'Structure, trend confluence, candle confirmation, and capped 2% risk create disciplined setups.',
    },
  },

  // LEVEL 3: ADVANCED — "Trade Like A Pro" (Lessons 21-30)
  {
    id: 'lesson-21',
    order: 21,
    number: '21',
    level: 'advanced',
    type: 'Advanced',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Your Trading Plan — Rules Before Emotions Take Over',
    summary:
      'Every professional treats trading like a business operating manual: What markets do I trade (e.g., XAU/USD & EUR/USD)? What hours? Max risk per trade (1%-2%)? Max 2 losses per day before stepping away? Write your rules when calm, then follow them strictly.',
    takeaways: [
      'Trade max 2–3 pairs you know deeply instead of chasing 20 assets.',
      'Set a Daily Loss Limit (e.g. stop for the day after 2 losses) to protect psychology.',
      'No setup = no trade. Cash is also a valid position.',
    ],
    chartPreset: { symbol: 'EURUSD', timeframe: '1h', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'Why does a written Trading Plan specify a maximum number of losses per day?',
      options: [
        'To force you to step back before frustration triggers emotional overtrading',
        'To make sure you never make profits',
        'Only institutional banks use plans',
      ],
      correctIndex: 0,
      explanation: 'Pre-committed daily loss limits stop tilted revenge trading cold.',
    },
  },
  {
    id: 'lesson-22',
    order: 22,
    number: '22',
    level: 'advanced',
    type: 'Psychology',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Trading Psychology — Fear, Greed & FOMO Control',
    summary:
      'Three emotions destroy accounts: Fear (closing winners too early), Greed (oversizing lots after one win), and FOMO (chasing a huge candle you missed). Accepting that losses are normal business expenses frees you to execute cleanly.',
    takeaways: [
      'A single trade outcome is random over short runs; your edge only plays out over 20+ trades.',
      'If a candle already ran far without you, let it go — another setup always comes tomorrow.',
      'Never increase lot size right after a win out of overconfidence.',
    ],
    chartPreset: { symbol: 'BTCUSD', timeframe: '15m', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'You missed a big Gold rally and feel tempted to buy near the top out of fear of missing out (FOMO). Best move?',
      options: [
        'Wait patiently for a structured pullback or the next clean setup',
        'Jump in immediately with double normal risk',
        'Turn off your Stop-Loss so you cannot be stopped out',
      ],
      correctIndex: 0,
      explanation: 'Waiting for structure eliminates FOMO entries at exhausted extremes.',
    },
  },
  {
    id: 'lesson-23',
    order: 23,
    number: '23',
    level: 'advanced',
    type: 'Psychology',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Trade Journal Mastery — Turning Mistakes into Data',
    summary:
      'In Vusani’s Execution Desk, every trade records your entry reason and post-trade lesson. Reviewing 20 journaled trades quickly exposes whether you lose money because you traded against trend, entered early, or moved your stop.',
    takeaways: [
      'Log both WHY you entered and WHAT you learned after closing.',
      'Tag setups honestly: did I follow my plan or break rules?',
      'Eliminating your worst 1 recurring mistake boosts returns faster than any new indicator.',
    ],
    chartPreset: { symbol: 'ETHUSD', timeframe: '15m', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'What is the main purpose of reviewing a Trade Journal every weekend?',
      options: [
        'To spot recurring rule-breaks or strongest setups using real personal data',
        'To brag only about wins and erase losses',
        'To make charts look colorful',
      ],
      correctIndex: 0,
      explanation: 'Honest journaling reveals your highest-edge setups and costly bad habits.',
    },
  },
  {
    id: 'lesson-24',
    order: 24,
    number: '24',
    level: 'advanced',
    type: 'Advanced',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Backtesting — Practice on Historical Charts First',
    summary:
      'Before risking time or capital on a strategy, scroll back across past weeks of 15m or 1h candles in Vusani and test how your exact rule set would have performed over 30–50 past setups. Confidence comes from evidence, not hype.',
    takeaways: [
      'Measure real win rate and average Reward-to-Risk over at least 30 historical examples.',
      'Look at losing streaks during backtesting so drawdowns never surprise you live.',
      'Don’t cherry-pick only the pretty examples — count every valid signal.',
    ],
    chartPreset: { symbol: 'BTCUSD', timeframe: '1h', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'Why do pro traders backtest a strategy over 30–50 historical setups?',
      options: [
        'To verify real win rate and drawdown statistics before committing live execution',
        'To guarantee the future never changes',
        'To skip learning risk management',
      ],
      correctIndex: 0,
      explanation: 'Testing historical samples proves whether a strategy actually has mathematical expectancy.',
    },
  },
  {
    id: 'lesson-25',
    order: 25,
    number: '25',
    level: 'advanced',
    type: 'Advanced',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Scalping vs Swing Trading — Choosing Your Lifestyle Fit',
    summary:
      'Scalpers hold trades for minutes and need fast data, zero distractions, and lightning execution. Swing traders analyze 1h/1d charts and hold positions for 1–5 days — ideal for entrepreneurs, students, and workers managing other income streams.',
    takeaways: [
      'Swing trading dramatically reduces data usage, screen fatigue, and spread costs.',
      'Match your style to your schedule and internet reliability, not someone else’s lifestyle.',
      'Vusani supports 1m–5m intraday AND 1h–1d swing practice.',
    ],
    chartPreset: { symbol: 'XAUUSD', timeframe: '1d', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'Which trading style usually fits busy entrepreneurs and students best?',
      options: [
        'Swing trading on 1h/1d charts — fewer trades, calmer decisions, less screen time',
        '15-second chart scalping for 12 hours a day',
        'Leaving orders open with no Stop-Loss during classes',
      ],
      correctIndex: 0,
      explanation: 'Higher-timeframe swing trading allows structured analysis around work and studies.',
    },
  },
  {
    id: 'lesson-26',
    order: 26,
    number: '26',
    level: 'advanced',
    type: 'Zimbabwe',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Trading in Zimbabwe — Data, Loadshedding & Harare CAT Hours',
    summary:
      'Practical reality for Harare, Bulawayo, and Mutare traders: never enter a market trade without a server-side Stop-Loss already attached in case ZESA power cuts or mobile data drops! Best London/NY liquidity windows run 09:00–12:00 CAT and 14:30–18:00 CAT.',
    takeaways: [
      'ALWAYS attach Stop-Loss and Take-Profit on execution in case Wi-Fi/ZESA drops.',
      'Use higher timeframes (1h/1d) and Offline Journal notes when conserving bundles.',
      'Keep trading money strictly separate from rent, groceries, and business working capital.',
    ],
    chartPreset: { symbol: 'USDZAR', timeframe: '1h', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'Why is attaching a Stop-Loss immediately upon opening a trade especially critical in Zimbabwe?',
      options: [
        'If ZESA power cuts or mobile data drops, your preset Stop-Loss protects your account automatically',
        'Because brokers turn off Stop-Losses after 5 PM CAT',
        'Only for aesthetic screenshots',
      ],
      correctIndex: 0,
      explanation: 'Pre-set Stop-Losses protect positions automatically even if your device loses connection.',
    },
  },
  {
    id: 'lesson-27',
    order: 27,
    number: '27',
    level: 'advanced',
    type: 'Zimbabwe',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Scams To Avoid — Spot Fake Mentors & "Send $100" Traps',
    summary:
      'Across Southern Africa, scammers flash rented cars and edited screenshots saying "Send $100 on EcoCash/InnBucks and get $500 profit". Real mentors teach skills and risk—they NEVER ask you to send investment deposits to their personal wallet.',
    takeaways: [
      'Red flag #1: "Account management" promises with guaranteed ROI.',
      'Red flag #2: Refusal to show verified long-term risk metrics or asking for Crypto/EcoCash deposits.',
      'Empower yourself with real education inside Vusani instead of shortcuts.',
    ],
    chartPreset: { symbol: 'BTCUSD', timeframe: '1d', indicators: false, chartType: 'line' },
    quiz: {
      question: 'What is the #1 unmistakable sign of an online Forex scammer?',
      options: [
        'Asking you to send money to their personal wallet for guaranteed "account doubling" returns',
        'Teaching you how to calculate 1% risk and keep a trade journal',
        'Warning you that real trading carries risk',
      ],
      correctIndex: 0,
      explanation: 'No real trader needs your $100 deposit to double for you—guaranteed profit claims are always fraud.',
    },
  },
  {
    id: 'lesson-28',
    order: 28,
    number: '28',
    level: 'advanced',
    type: 'Advanced',
    durationMinutes: 6,
    xpReward: 20,
    virtualBonus: 100,
    title: 'From Virtual to Real — The 3-Month Consistency Checklist',
    summary:
      'Are you ready for real money? Check all five: (1) At least 3 consecutive profitable months on virtual practice, (2) Zero rule-breaking revenge trades, (3) Consistent Stop-Loss discipline, (4) Emergency cash saved separately, (5) Money you can afford to lose.',
    takeaways: [
      'One lucky week on virtual does NOT mean you are ready for real capital.',
      'Never use tuition fees, business stock money, or loans to trade.',
      'Consistency over 60–90 days proves your process handles different market moods.',
    ],
    chartPreset: { symbol: 'EURUSD', timeframe: '1d', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'Before considering a live micro account, how long should you prove consistency on virtual practice?',
      options: [
        'At least 3 consistent, journaled profitable months with strict Stop-Loss discipline',
        '1 lucky 10-minute trade',
        'Zero practice needed',
      ],
      correctIndex: 0,
      explanation: 'Three months tests both trending and choppy market conditions.',
    },
  },
  {
    id: 'lesson-29',
    order: 29,
    number: '29',
    level: 'advanced',
    type: 'Zimbabwe',
    durationMinutes: 5,
    xpReward: 20,
    virtualBonus: 100,
    title: 'Your First Real Month Plan — Start With $20–$50, Not $1,000',
    summary:
      'If you ever transition to a regulated live account later, treat Month 1 as tuition: start small ($20–$50), trade the tiniest 0.01 lot size, and focus purely on executing your plan without emotional panic over real dollars.',
    takeaways: [
      'Real emotions hit differently than virtual — small capital keeps your thinking clear.',
      'Aim for rule-following precision in Month 1 rather than big dollar targets.',
      'Keep practicing new strategies inside Vusani Virtual Terminal first.',
    ],
    chartPreset: { symbol: 'XAUUSD', timeframe: '1h', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'Why should your first live test month start with a very small amount ($20–$50) rather than $1,000?',
      options: [
        'To learn how real-money emotions affect your execution while keeping financial risk tiny',
        'Because small accounts guarantee higher leverage',
        'Because brokers reject $1,000 accounts',
      ],
      correctIndex: 0,
      explanation: 'Small live risk lets you master real-money psychology safely.',
    },
  },
  {
    id: 'lesson-30',
    order: 30,
    number: '30',
    level: 'advanced',
    type: 'Exam',
    durationMinutes: 8,
    xpReward: 500,
    virtualBonus: 100,
    title: 'Final Exam + Certified Vusani Trader Certificate (+500 XP)',
    summary:
      'Final Level 3 Graduation! Pass the Final Exam below and complete virtual practice trades to unlock your "Vusani Trader" Badge (+500 XP) and download your official PDF Certificate: "Certified Vusani Trader — Level 3". Share it proudly on WhatsApp Status!',
    takeaways: [
      'Protect capital with 1%–2% risk, Stop-Losses, and a written Trading Plan.',
      'Journal every entry thesis and post-trade lesson honestly.',
      'Download your Certified Vusani Trader — Level 3 PDF Certificate below upon completion.',
    ],
    chartPreset: { symbol: 'XAUUSD', timeframe: '15m', indicators: true, chartType: 'candlestick' },
    quiz: {
      question: 'Which statement represents the complete Vusani Level 3 Pro Trader mindset?',
      options: [
        'Treat trading as disciplined risk management: follow a tested plan, risk <=2% with Stop-Loss, avoid scams, and journal every trade',
        'Chase every spike with maximum leverage and hide losing trades',
        'Trade tuition money on unverified Telegram signals',
      ],
      correctIndex: 0,
      explanation: 'Welcome to Level 3 Mastery! Capital defense, patience, and honest journaling define a Vusani Trader.',
    },
  },
];
