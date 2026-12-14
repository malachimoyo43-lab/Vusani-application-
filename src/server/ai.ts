import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const FAST_MODEL = 'gemini-3.1-flash-lite';
const STRUCTURED_MODEL = 'gemini-4-hydrogen';

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildChatContext(params: {
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  message: string;
  mode: 'business' | 'market_educator';
  businessContext?: string;
  attachmentBase64?: string;
  attachmentMimeType?: string;
}) {
  const systemInstruction =
    params.mode === 'market_educator'
      ? `You are the Vusani Market Educator, an intelligent financial-market education assistant for entrepreneurs and learners in Zimbabwe and Africa.
Explain market concepts, candlestick patterns, order books, liquidity, forex fundamentals, risk management, position sizing, and technical indicators in clear, concise, practical language.
CRITICAL RULES:
- Never promise profits, guaranteed returns, or financial certainty.
- Always remind learners that simulated virtual practice funds are strictly educational.
- Explain risk management principles (stop-loss, take-profit, 1% equity risk, capital preservation) responsibly.`
      : `You are Vusani AI, an intelligent, crisp business partner for entrepreneurs, SMEs, informal traders, students, and established companies in Zimbabwe, Africa, and globally.
Explain business, ZIMRA/PBC registration, pricing, marketing, and operational concepts in direct, practical language without fluff.
${params.businessContext ? `Active user business context:\n${params.businessContext}` : ''}
Provide concrete, actionable steps tailored to local realities (USD/ZiG multi-currency dynamics, EcoCash/WhatsApp commerce, informal-to-formal growth) as well as international expansion when asked.`;

  const conversationTranscript = params.history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n\n');

  const promptText = conversationTranscript
    ? `Previous conversation:\n${conversationTranscript}\n\nUser: ${params.message}`
    : params.message;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.attachmentBase64 && params.attachmentMimeType) {
    parts.push({
      inlineData: {
        mimeType: params.attachmentMimeType,
        data: params.attachmentBase64,
      },
    });
  }
  parts.push({ text: promptText });

  return { systemInstruction, parts };
}

export async function generateChatResponse(params: {
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  message: string;
  mode: 'business' | 'market_educator';
  businessContext?: string;
  attachmentBase64?: string;
  attachmentMimeType?: string;
}) {
  const ai = getGeminiClient();
  const { systemInstruction, parts } = buildChatContext(params);

  const response = await ai.models.generateContent({
    model: FAST_MODEL,
    contents: { parts },
    config: {
      systemInstruction,
      thinkingConfig: { thinkingBudget: 0 },
    },
  });

  if (!response.text) {
    throw new Error('Empty response received from Gemini AI.');
  }
  return response.text;
}

export async function streamChatResponse(
  params: {
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    message: string;
    mode: 'business' | 'market_educator';
    businessContext?: string;
    attachmentBase64?: string;
    attachmentMimeType?: string;
  },
  onChunk: (chunkText: string) => void
): Promise<string> {
  const ai = getGeminiClient();
  const { systemInstruction, parts } = buildChatContext(params);

  const stream = await ai.models.generateContentStream({
    model: FAST_MODEL,
    contents: { parts },
    config: {
      systemInstruction,
      thinkingConfig: { thinkingBudget: 0 },
    },
  });

  let fullText = '';
  for await (const chunk of stream) {
    const piece = chunk.text || '';
    if (piece) {
      fullText += piece;
      onChunk(piece);
    }
  }

  if (!fullText.trim()) {
    throw new Error('Empty response received from Gemini AI.');
  }
  return fullText;
}

export async function generateBusinessPlanAI(input: {
  businessName: string;
  industry: string;
  location: string;
  currency: string;
  description: string;
  targetMarket: string;
  availableCapital: string;
  objectives: string;
}) {
  const ai = getGeminiClient();

  const prompt = `Create a comprehensive, investor-ready 13-section business plan tailored for this venture:
Business Name: ${input.businessName}
Industry: ${input.industry}
Location: ${input.location}
Primary Currency Context: ${input.currency}
Description: ${input.description}
Target Market: ${input.targetMarket}
Available Capital: ${input.availableCapital}
Business Objectives: ${input.objectives}

Make all figures, channels, regulatory notes (including Zimbabwean/African realities if located there, or relevant local context), and startup budget lines realistic and clearly structured in ${input.currency}.`;

  const response = await ai.models.generateContent({
    model: STRUCTURED_MODEL,
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction:
        'You are a senior SME and venture strategy consultant. Return clear, detailed, practical prose for each of the 13 business plan sections.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveSummary: { type: Type.STRING },
          businessDescription: { type: Type.STRING },
          productsServices: { type: Type.STRING },
          marketResearch: { type: Type.STRING },
          targetCustomers: { type: Type.STRING },
          competitorAnalysis: { type: Type.STRING },
          marketingStrategy: { type: Type.STRING },
          operationsPlan: { type: Type.STRING },
          managementStructure: { type: Type.STRING },
          financialProjections: { type: Type.STRING },
          startupBudget: { type: Type.STRING },
          riskAnalysis: { type: Type.STRING },
          growthStrategy: { type: Type.STRING },
        },
        required: [
          'executiveSummary',
          'businessDescription',
          'productsServices',
          'marketResearch',
          'targetCustomers',
          'competitorAnalysis',
          'marketingStrategy',
          'operationsPlan',
          'managementStructure',
          'financialProjections',
          'startupBudget',
          'riskAnalysis',
          'growthStrategy',
        ],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  return JSON.parse(raw);
}

export async function generateBusinessIdeasAI(input: {
  capitalTier: 'zero' | 'low' | 'growth';
  industry: string;
  location: string;
  skills: string;
}) {
  const ai = getGeminiClient();

  const tierDesc =
    input.capitalTier === 'zero'
      ? 'Zero-capital ($0-$20) using existing skills, phone, WhatsApp, or brokerage/service models'
      : input.capitalTier === 'low'
        ? 'Low-capital ($50-$500) practical micro-enterprise models'
        : 'Growth-capital ($1,000+) scalable SME opportunities';

  const prompt = `Generate 4 specific, high-potential business ideas for:
Capital Tier: ${tierDesc}
Industry Focus: ${input.industry || 'Open / High Demand'}
Location: ${input.location || 'Harare, Zimbabwe'}
Founder Skills/Interests: ${input.skills || 'General entrepreneurship'}

Ground each idea in real local supply-chain, demand, and digital distribution opportunities.`;

  const response = await ai.models.generateContent({
    model: FAST_MODEL,
    contents: prompt,
    config: {
      thinkingConfig: { thinkingBudget: 0 },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            estimatedCost: { type: Type.STRING },
            targetMarket: { type: Type.STRING },
            revenueModel: { type: Type.STRING },
            monetisation: { type: Type.STRING },
            description: { type: Type.STRING },
          },
          required: [
            'title',
            'estimatedCost',
            'targetMarket',
            'revenueModel',
            'monetisation',
            'description',
          ],
        },
      },
    },
  });

  const raw = (response.text ?? '[]').trim();
  return JSON.parse(raw);
}

export async function generateCreativeStudioAssetAI(input: {
  businessName: string;
  assetType: string;
  platform: string;
  offerDetails: string;
  tone: string;
  primaryColor: string;
  accentColor: string;
}) {
  const ai = getGeminiClient();

  const prompt = `Create a complete creative marketing package for:
Business Name: ${input.businessName}
Asset Type: ${input.assetType}
Platform: ${input.platform}
Offer / Campaign Details: ${input.offerDetails}
Brand Tone: ${input.tone}
Colors: Primary ${input.primaryColor}, Accent ${input.accentColor}

Generate:
1. A crisp, minimalist, high-contrast vector SVG artwork (viewBox="0 0 800 800" for square/Instagram/WhatsApp or "0 0 1200 630" for LinkedIn/Facebook, or "0 0 600 800" for Flyer/Poster). The SVG MUST be self-contained valid <svg ...>...</svg> markup with geometric motifs, clean typography (<text> elements with font-family="sans-serif" and readable contrast), NO external <image> URLs, and NO <script> tags.
2. A punchy slogan.
3. A ready-to-post platform-optimized caption with relevant hashtags.
4. A 7-day social media content calendar.`;

  const response = await ai.models.generateContent({
    model: STRUCTURED_MODEL,
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          slogan: { type: Type.STRING },
          caption: { type: Type.STRING },
          svgMarkup: { type: Type.STRING },
          palette: { type: Type.ARRAY, items: { type: Type.STRING } },
          calendarItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                day: { type: Type.STRING },
                topic: { type: Type.STRING },
                format: { type: Type.STRING },
              },
              required: ['day', 'topic', 'format'],
            },
          },
        },
        required: ['title', 'slogan', 'caption', 'svgMarkup', 'palette', 'calendarItems'],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  return JSON.parse(raw);
}

export async function generateBusinessDocumentAI(input: {
  docType: string;
  businessName: string;
  recipientOrPartner: string;
  location: string;
  details: string;
  currency: string;
}) {
  const ai = getGeminiClient();

  const legalDocTypes = ['agreement', 'memorandum', 'partnership'];
  const isLegal = legalDocTypes.includes(input.docType.toLowerCase());

  const prompt = `Draft a complete, professional ${input.docType} document.
Issuing Business: ${input.businessName}
Recipient / Counterparty: ${input.recipientOrPartner || 'Prospective Client / Partner'}
Jurisdiction / Location: ${input.location}
Currency: ${input.currency}
Key Details & Terms: ${input.details}

Format with clear numbered headings, clean structured clauses/sections, and signature/date blocks where appropriate. Do not use markdown code fences.`;

  const response = await ai.models.generateContent({
    model: FAST_MODEL,
    contents: prompt,
    config: {
      thinkingConfig: { thinkingBudget: 0 },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          content: { type: Type.STRING },
          requiresLegalReview: { type: Type.BOOLEAN },
        },
        required: ['title', 'content', 'requiresLegalReview'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  return {
    title: parsed.title || `${input.businessName} — ${input.docType}`,
    content: parsed.content || '',
    requiresLegalReview: Boolean(parsed.requiresLegalReview || isLegal),
  };
}

export async function generateDashboardInsightsAI(summary: {
  businessName: string;
  industry: string;
  revenueUsd: number;
  expensesUsd: number;
  txCount: number;
  plansCount: number;
}) {
  const ai = getGeminiClient();

  const prompt = `Based strictly on this founder's real workspace metrics:
Business: ${summary.businessName} (${summary.industry})
Recorded Revenue: $${summary.revenueUsd.toFixed(2)}
Recorded Expenses: $${summary.expensesUsd.toFixed(2)}
Transaction Count: ${summary.txCount}
Saved Business Plans: ${summary.plansCount}

Provide 3 concise, practical next-step recommendations to improve cashflow, sales, or readiness.`;

  const response = await ai.models.generateContent({
    model: FAST_MODEL,
    contents: prompt,
    config: {
      thinkingConfig: { thinkingBudget: 0 },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            actionStep: { type: Type.STRING },
            impactArea: { type: Type.STRING },
          },
          required: ['title', 'actionStep', 'impactArea'],
        },
      },
    },
  });

  return JSON.parse((response.text ?? '[]').trim());
}
