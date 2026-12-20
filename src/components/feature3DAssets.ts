import { AppFeatureId } from '../lib/settings.ts';
import banner3DGrowth from '../assets/images/banner_3d_growth_1797784241044.jpg';
import icon3DAi from '../assets/images/icon_3d_ai_1797784241188.jpg';
import icon3DCall from '../assets/images/icon_3d_call_1797784239648.jpg';
import icon3DMarket from '../assets/images/icon_3d_market_1797784240990.jpg';
import icon3DReels from '../assets/images/icon_3d_reels_1797784241266.jpg';
import icon3DTutorials from '../assets/images/icon_3d_tutorials_1797784240271.jpg';
import icon3DWallet from '../assets/images/icon_3d_wallet_1797784243249.jpg';
import icon3DPlanner from '../assets/images/icon_3d_planner_1797784254536.jpg';
import icon3DStudios from '../assets/images/icon_3d_studios_1797784254363.jpg';
import icon3DFinance from '../assets/images/icon_3d_finance_1797784256042.jpg';
import icon3DJobs from '../assets/images/icon_3d_jobs_1797784255625.jpg';
import icon3DMukando from '../assets/images/icon_3d_mukando_1797784256045.jpg';
import icon3DMarkets from '../assets/images/icon_3d_markets_1797784257250.jpg';

export const BANNER_3D_HERO = banner3DGrowth;

export const FEATURE_3D_IMAGES: Record<AppFeatureId, string> = {
  'ai-partner': icon3DAi,
  'call-vusani': icon3DCall,
  marketplace: icon3DMarket,
  reels: icon3DReels,
  tutorials: icon3DTutorials,
  wallet: icon3DWallet,
  planner: icon3DPlanner,
  studios: icon3DStudios,
  finance: icon3DFinance,
  jobs: icon3DJobs,
  mukando: icon3DMukando,
  markets: icon3DMarkets,
};
