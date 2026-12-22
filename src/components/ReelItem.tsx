import React, { useState } from 'react';
import { Ban, CheckCircle2, Download, Flag, Lock, Play } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { LikesComments, ReelComment } from './LikesComments.tsx';
import reelBakingScones from '../assets/images/reel_baking_scones_1797790754664.jpg';
import reelMarketBusiness from '../assets/images/reel_market_business_1797790752317.jpg';

export interface ReelCardData {
  id: number;
  sellerUserId: number;
  creatorName: string;
  creatorCity: string;
  title: string;
  category: string;
  description: string;
  videoUrl: string;
  thumbnailUrl?: string;
  priceUsd: number;
  forSale: boolean;
  views: number;
  sales: number;
  likesCount?: number;
  likedByMe?: boolean;
  comments?: ReelComment[];
}

function pickThumbnail(reel: ReelCardData): string {
  if (reel.thumbnailUrl) return reel.thumbnailUrl;
  const hay = `${reel.title} ${reel.category} ${reel.description}`.toLowerCase();
  if (
    hay.includes('bake') ||
    hay.includes('scone') ||
    hay.includes('food') ||
    hay.includes('cook') ||
    hay.includes('cake') ||
    hay.includes('bread') ||
    hay.includes('kitchen') ||
    hay.includes('farm') ||
    hay.includes('agro')
  ) {
    return reelBakingScones;
  }
  return reelMarketBusiness;
}

function formatPrice(amount: number): string {
  const n = Number(amount || 0);
  return n % 1 === 0 ? `$${n.toFixed(0)}` : `$${n.toFixed(2)}`;
}

export const ReelItem: React.FC<{
  reel: ReelCardData;
  isOwned: boolean;
  isMine: boolean;
  previewOpen: boolean;
  onUnlock: () => void;
  onPlayPreview: () => void;
  onTrackView: () => void;
  onRequireLoginNotify?: (msg: string) => void;
}> = ({
  reel,
  isOwned,
  isMine,
  previewOpen,
  onUnlock,
  onPlayPreview,
  onTrackView,
  onRequireLoginNotify,
}) => {
  const { theme: c } = useTheme();
  const [safetyMsg, setSafetyMsg] = useState<string | null>(null);
  const paid = reel.forSale && reel.priceUsd > 0 && !isOwned;
  const thumb = pickThumbnail(reel);
  const priceLabel = formatPrice(reel.priceUsd);

  const handleReportReel = async () => {
    try {
      await apiFetch('/api/moderation/reports', {
        method: 'POST',
        body: JSON.stringify({ targetType: 'video', targetId: reel.id, reason: 'Inappropriate or misleading reel' }),
      });
      setSafetyMsg('Reported for review.');
    } catch {
      onRequireLoginNotify?.('Sign in to report this reel.');
    }
  };

  const handleBlockCreator = async () => {
    try {
      await apiFetch('/api/safety/block', {
        method: 'POST',
        body: JSON.stringify({ blockedUserId: reel.sellerUserId }),
      });
      setSafetyMsg('Creator blocked.');
    } catch {
      onRequireLoginNotify?.('Sign in to block this creator.');
    }
  };

  return (
    <article className="pb-7 flex flex-col">
      {/* 4:5 Rounded Media Preview */}
      <div
        className="relative w-full aspect-[4/5] rounded-[20px] overflow-hidden"
        style={{ backgroundColor: c.card }}
      >
        {!paid && reel.videoUrl ? (
          <video
            src={reel.videoUrl}
            poster={thumb}
            controls
            playsInline
            preload="metadata"
            onPlay={onTrackView}
            className="w-full h-full object-cover bg-black"
          />
        ) : (
          <button
            type="button"
            onClick={paid ? onUnlock : onPlayPreview}
            aria-label={paid ? `Unlock ${reel.title}` : `Play ${reel.title}`}
            className="relative w-full h-full block text-left cursor-pointer group"
          >
            <img
              src={thumb}
              alt={reel.title}
              className="w-full h-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.02]"
            />

            {paid ? (
              <>
                <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-black/20 pointer-events-none" />
                <div
                  className="absolute top-3 right-3 h-[32px] px-3 rounded-full flex items-center gap-1.5 text-[13px] font-semibold tabular-nums"
                  style={{ backgroundColor: c.primary, color: c.onPrimary }}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{priceLabel}</span>
                </div>
              </>
            ) : previewOpen ? (
              <div className="absolute inset-0 bg-black/65 p-5 flex items-end">
                <p className="text-[14px] leading-relaxed text-white">
                  {reel.description || 'Free reel preview — watch and learn.'}
                </p>
              </div>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-black/15 group-hover:bg-black/25 transition-colors">
                <div className="w-12 h-12 rounded-full bg-white/90 text-[#111111] flex items-center justify-center shadow-lg">
                  <Play className="w-5 h-5 ml-0.5" />
                </div>
              </div>
            )}
          </button>
        )}
      </div>

      {/* Title & Seller */}
      <h2
        className="mt-3.5 text-[18px] leading-[24px] font-bold truncate"
        style={{ color: c.text }}
      >
        {reel.title}
      </h2>
      <p className="mt-0.5 text-[14px] leading-[20px] truncate" style={{ color: c.grey }}>
        {reel.creatorName} · {reel.creatorCity}
      </p>

      {/* Primary Unlock CTA for locked paid reels */}
      {paid ? (
        <button
          type="button"
          onClick={onUnlock}
          style={{ backgroundColor: c.primary, color: c.onPrimary }}
          className="mt-4 w-full h-[52px] rounded-[26px] text-[16px] font-semibold flex items-center justify-center hover:opacity-90 transition-opacity cursor-pointer"
        >
          Unlock {priceLabel}
        </button>
      ) : (
        reel.forSale &&
        isOwned && (
          <div className="mt-3 flex items-center justify-between gap-2">
            <span
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold"
              style={{ color: c.primary }}
            >
              <CheckCircle2 className="w-4 h-4" />
              {isMine ? 'Your Reel' : 'Unlocked'}
            </span>
            {reel.videoUrl && (
              <a
                href={reel.videoUrl}
                download
                style={{ color: c.primary }}
                className="inline-flex items-center gap-1 text-[13px] font-semibold hover:underline"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
            )}
          </div>
        )
      )}

      {/* Minimal Action Row: ♡ 0    💬 1    Share */}
      <div className="mt-3">
        <LikesComments
          videoId={reel.id}
          videoTitle={reel.title}
          initialLikes={Number(reel.likesCount || 0)}
          initialLiked={Boolean(reel.likedByMe)}
          initialComments={Array.isArray(reel.comments) ? reel.comments : []}
          onRequireLoginNotify={onRequireLoginNotify}
          minimal
        />
      </div>

      {!isMine && (
        <div className="mt-2 flex items-center gap-4 text-[11px]" style={{ color: c.grey }}>
          <button
            type="button"
            onClick={handleReportReel}
            className="inline-flex items-center gap-1 hover:underline cursor-pointer"
          >
            <Flag className="w-3 h-3" /> Report
          </button>
          <button
            type="button"
            onClick={handleBlockCreator}
            className="inline-flex items-center gap-1 hover:underline cursor-pointer"
          >
            <Ban className="w-3 h-3" /> Block creator
          </button>
          {safetyMsg && <span style={{ color: c.primary }}>{safetyMsg}</span>}
        </div>
      )}
    </article>
  );
};

export default ReelItem;
