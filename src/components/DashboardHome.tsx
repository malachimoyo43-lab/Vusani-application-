import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../context/AuthContext.tsx';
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
 * Guests are strictly limited to Buyer Home (Marketplace).
 * Signed-in users switch cleanly between Buyer Home and Seller Home.
 */
export const DashboardHome: React.FC<DashboardHomeProps> = () => {
  const { profile } = useAuth();
  const [mode] = useAppMode();
  const reduced = usePrefersReducedMotion();
  const effectiveMode = profile?.isGuest ? 'buying' : mode;

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={effectiveMode}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reduced ? 0.1 : 0.18, ease: [0.22, 1, 0.36, 1] }}
      >
        {effectiveMode === 'selling' ? <SellerHome /> : <BuyerHome />}
      </motion.div>
    </AnimatePresence>
  );
};

export default DashboardHome;
