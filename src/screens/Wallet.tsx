import React from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Video, Wallet } from 'lucide-react';
import { Withdraw } from '../components/Withdraw.tsx';

export const WalletScreen: React.FC = () => {
  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-[#092A1A] text-[#F7F7F0] p-6 border border-[#0F5F2F] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="max-w-2xl space-y-1">
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <Wallet className="w-6 h-6 text-[#B7F36B]" />
            Vusani Wallet &amp; Cashout
          </h1>
          <p className="text-xs sm:text-sm text-white/80 leading-relaxed">
            Real USD earnings from selling Reels and Paid Tutorials. Request payout to EcoCash,
            OneMoney, or InnBucks starting from $1.00.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/reels"
            className="min-h-[40px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Video className="w-4 h-4 text-[#B7F36B]" />
            Sell a Reel
          </Link>
          <Link
            to="/tutorials"
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <BookOpen className="w-4 h-4" />
            Tutorials
          </Link>
        </div>
      </section>

      <Withdraw />
    </div>
  );
};

export default WalletScreen;
