import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Heart, MessageCircle, Send, Check } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiCall } from '../lib/api.ts';
import { FAST_TRANSITION } from '../lib/motion.ts';

export interface ReelComment {
  id: number;
  authorName: string;
  text: string;
  createdAt?: string;
}

interface LikesCommentsProps {
  videoId: number;
  videoTitle: string;
  initialLikes: number;
  initialLiked: boolean;
  initialComments: ReelComment[];
  onRequireLoginNotify?: (msg: string) => void;
  minimal?: boolean;
}

export const LikesComments: React.FC<LikesCommentsProps> = ({
  videoId,
  videoTitle,
  initialLikes,
  initialLiked,
  initialComments,
  onRequireLoginNotify,
  minimal = false,
}) => {
  const { theme: c } = useTheme();
  const [likes, setLikes] = useState<number>(initialLikes);
  const [liked, setLiked] = useState<boolean>(initialLiked);
  const [comments, setComments] = useState<ReelComment[]>(initialComments);
  const [showComments, setShowComments] = useState<boolean>(!minimal && initialComments.length > 0);
  const [newComment, setNewComment] = useState('');
  const [busyLike, setBusyLike] = useState(false);
  const [busyComment, setBusyComment] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleLike = async () => {
    if (busyLike) return;
    setErrorMsg(null);
    const prevLiked = liked;
    const prevLikes = likes;
    setLiked(!prevLiked);
    setLikes(prevLiked ? Math.max(0, prevLikes - 1) : prevLikes + 1);
    setBusyLike(true);

    try {
      const res = await apiCall<{ liked: boolean; likesCount: number }>(`/api/videos/${videoId}/like`, {});
      setLiked(Boolean(res.liked));
      setLikes(Number(res.likesCount ?? (prevLiked ? prevLikes - 1 : prevLikes + 1)));
    } catch (err: any) {
      setLiked(prevLiked);
      setLikes(prevLikes);
      setErrorMsg(err?.message || 'Could not update like right now.');
    } finally {
      setBusyLike(false);
    }
  };

  const sendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newComment.trim();
    if (!clean || busyComment) return;
    setErrorMsg(null);
    setBusyComment(true);

    try {
      const res = await apiCall<{ comment: ReelComment }>(`/api/videos/${videoId}/comments`, {
        text: clean,
      });
      if (res?.comment) {
        setComments((prev) => [...prev, res.comment]);
        setNewComment('');
        setShowComments(true);
      }
    } catch (err: any) {
      const msg = err?.message || 'Could not post comment.';
      setErrorMsg(msg);
      onRequireLoginNotify?.(msg);
    } finally {
      setBusyComment(false);
    }
  };

  const handleShare = async () => {
    const shareText = `${videoTitle} — Watch on Vusani`;
    const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: videoTitle, text: shareText, url: shareUrl });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      // User dismissed native share sheet
    }
  };

  return (
    <div className={minimal ? 'space-y-3' : 'pt-3 border-t border-black/8 dark:border-white/8 space-y-3'}>
      {/* Action Row */}
      <div className={minimal ? 'flex items-center gap-6' : 'grid grid-cols-3 gap-2'}>
        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          transition={FAST_TRANSITION}
          onClick={toggleLike}
          disabled={busyLike}
          aria-label={liked ? 'Unlike reel' : 'Like reel'}
          style={minimal ? { color: liked ? c.primary : c.text } : undefined}
          className={
            minimal
              ? 'min-h-[44px] inline-flex items-center gap-1.5 text-[15px] font-medium cursor-pointer py-1 px-1'
              : `min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors duration-200 ease-out whitespace-nowrap ${
                  liked
                    ? 'bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-300 border border-red-200 dark:border-red-800/50'
                    : 'bg-[#F7F7F0] dark:bg-[#0D1310] text-[#1A1A1A]/80 dark:text-[#F7F7F0]/80 hover:bg-black/5 dark:hover:bg-white/10'
                }`
          }
        >
          <Heart className={`w-4 h-4 shrink-0 ${liked ? 'fill-current' : ''}`} />
          {(!minimal || likes > 0) && <span className="tabular-nums">{likes}</span>}
          {!minimal && <span>Likes</span>}
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          transition={FAST_TRANSITION}
          onClick={() => setShowComments((v) => !v)}
          aria-label="Toggle comments"
          style={minimal ? { color: c.text } : undefined}
          className={
            minimal
              ? 'min-h-[44px] inline-flex items-center gap-1.5 text-[15px] font-medium cursor-pointer py-1 px-1'
              : 'min-h-[44px] px-2.5 py-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] text-[#1A1A1A]/80 dark:text-[#F7F7F0]/80 hover:bg-black/5 dark:hover:bg-white/10 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors duration-200 ease-out whitespace-nowrap'
          }
        >
          <MessageCircle className="w-4 h-4 shrink-0" />
          {(!minimal || comments.length > 0) && <span className="tabular-nums">{comments.length}</span>}
          {!minimal && <span>Comments</span>}
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          transition={FAST_TRANSITION}
          onClick={handleShare}
          aria-label="Share reel"
          style={minimal ? { color: copied ? c.primary : c.text } : undefined}
          className={
            minimal
              ? 'min-h-[44px] inline-flex items-center gap-1.5 text-[15px] font-medium cursor-pointer py-1 px-1'
              : 'min-h-[44px] px-2.5 py-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] text-[#1A1A1A]/80 dark:text-[#F7F7F0]/80 hover:bg-black/5 dark:hover:bg-white/10 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors duration-200 ease-out whitespace-nowrap'
          }
        >
          {copied && <Check className="w-4 h-4 shrink-0" />}
          <span>{copied ? 'Copied' : 'Share'}</span>
        </motion.button>
      </div>

      {errorMsg && (
        <p className="text-[12px] font-medium text-red-600 dark:text-red-400">{errorMsg}</p>
      )}

      {showComments && (
        <div className="space-y-2.5 pt-1">
          {comments.length > 0 && (
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {comments.map((cm) => {
                const initial = (cm.authorName || 'V').trim().charAt(0).toUpperCase();
                return (
                  <div key={cm.id} className="flex items-start gap-2">
                    <div
                      className="w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center shrink-0 mt-0.5"
                      style={{ backgroundColor: c.primary, color: c.onPrimary }}
                    >
                      {initial}
                    </div>
                    <div
                      className="flex-1 min-w-0 rounded-xl px-3 py-2"
                      style={{ backgroundColor: c.card }}
                    >
                      <p className="text-[12px] font-semibold" style={{ color: c.text }}>
                        {cm.authorName}
                      </p>
                      <p className="text-[13px] break-words leading-snug" style={{ color: c.text }}>
                        {cm.text}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={sendComment} className="flex items-center gap-2">
            <input
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder="Write a comment..."
              maxLength={400}
              style={{ backgroundColor: c.card, color: c.text, borderColor: c.line }}
              className="flex-1 min-w-0 rounded-full border px-4 py-2 text-[14px] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busyComment || !newComment.trim()}
              aria-label="Send comment"
              style={{ backgroundColor: c.primary, color: c.onPrimary }}
              className="min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center disabled:opacity-40 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default LikesComments;
