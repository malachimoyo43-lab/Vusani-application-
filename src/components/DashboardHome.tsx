import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useAppMode } from '../lib/appMode.ts';
import { usePrefersReducedMotion } from '../lib/motion.ts';
import { BuyerHome } from './BuyerHome.tsx';
import { SellerHome } from './SellerHome.tsx';

interface DashboardHomeProps {
  onNavigate?: (tab: string, subTool?: string) => void;
  onOpenQuickActions?: () => void;
}

/**
 * World entry door at `/`.
 * Switches cleanly between Buyer Home (Marketplace) and Seller Home (AI + Tools)
 * with an animated flip transition — same account, same money.
 */
export const DashboardHome: React.FC<DashboardHomeProps> = () => {
  const [mode] = useAppMode();
  const reduced = usePrefersReducedMotion();

  return (
    <div style={{ perspective: '1200px' }}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={mode}
          initial={reduced ? { opacity: 0 } : { opacity: 0, rotateY: mode === 'selling' ? 14 : -14, scale: 0.985 }}
          animate={{ opacity: 1, rotateY: 0, scale: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, rotateY: mode === 'selling' ? -14 : 14, scale: 0.985 }}
          transition={{ duration: reduced ? 0.12 : 0.24, ease: [0.16, 1, 0.3, 1] }}
          style={{ transformStyle: 'preserve-3d' }}
        >
          {mode === 'selling' ? <SellerHome /> : <BuyerHome />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};

export default DashboardHome;
