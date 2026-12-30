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
    <div style={{ perspective: '1200px' }}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={effectiveMode}
          initial={reduced ? { opacity: 0 } : { opacity: 0, rotateY: effectiveMode === 'selling' ? 10 : -10, scale: 0.99 }}
          animate={{ opacity: 1, rotateY: 0, scale: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, rotateY: effectiveMode === 'selling' ? -10 : 10, scale: 0.99 }}
          transition={{ duration: reduced ? 0.12 : 0.22, ease: [0.22, 1, 0.36, 1] }}
          style={{ transformStyle: 'preserve-3d' }}
        >
          {effectiveMode === 'selling' ? <SellerHome /> : <BuyerHome />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};

export default DashboardHome;
