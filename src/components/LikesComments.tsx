import React, { useState } from 'react';
import { Heart, MessageCircle, Send, Share2, Check } from 'lucide-react';
import { apiCall } from '../lib/api.ts';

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
}

export const LikesComments: React.FC<LikesCommentsProps> = ({
  videoId,
  videoTitle,
  initialLikes,
  initialLiked,
  initialComments,
  onRequireLoginNotify,
}) => {
  const [likes, setLikes] = useState<number>(initialLikes);
  const [liked, setLiked] = useState<boolean>(initialLiked);
  const [comments, setComments] = useState<ReelComment[]>(initialComments);
  const [showComments, setShowComments] = useState<boolean>(initialComments.length > 0);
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
    const shareText = `${videoTitle} — Watch on Vusani Business Assistant`;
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
    <div className="pt-3 border-t border-black/8 dark:border-white/8 space-y-3">
      {/* Action Row */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={toggleLike}
          disabled={busyLike}
          className={`min-h-[40px] px-2.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
            liked
              ? 'bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-300 border border-red-200 dark:border-red-800/50'
              : 'bg-[#F7F7F0] dark:bg-[#0D1310] text-[#1A1A1A]/80 dark:text-[#F7F7F0]/80 hover:bg-black/5 dark:hover:bg-white/10'
          }`}
        >
          <Heart className={`w-3.5 h-3.5 shrink-0 ${liked ? 'fill-current' : ''}`} />
          <span className="font-mono-num">{likes}</span>
          <span>Likes</span>
        </button>

        <button
          type="button"
          onClick={() => setShowComments((v) => !v)}
          className="min-h-[40px] px-2.5 py-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] text-[#1A1A1A]/80 dark:text-[#F7F7F0]/80 hover:bg-black/5 dark:hover:bg-white/10 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="font-mono-num">{comments.length}</span>
          <span>Comments</span>
        </button>

        <button
          type="button"
          onClick={handleShare}
          className="min-h-[40px] px-2.5 py-2 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] text-[#1A1A1A]/80 dark:text-[#F7F7F0]/80 hover:bg-black/5 dark:hover:bg-white/10 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#0F5F2F] dark:text-[#B7F36B]" /> : <Share2 className="w-3.5 h-3.5 shrink-0" />}
          <span>{copied ? 'Copied' : 'Share'}</span>
        </button>
      </div>

      {errorMsg && (
        <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">{errorMsg}</p>
      )}

      {showComments && (
        <div className="space-y-2.5">
          {comments.length > 0 && (
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {comments.map((c) => {
                const initial = (c.authorName || 'V').trim().charAt(0).toUpperCase();
                return (
                  <div key={c.id} className="flex items-start gap-2">
                    <div className="w-7 h-7 rounded-full bg-[#C5A880] text-[#092A1A] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {initial}
                    </div>
                    <div className="flex-1 min-w-0 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2">
                      <p className="text-[11px] font-bold">{c.authorName}</p>
                      <p className="text-xs text-[#1A1A1A]/85 dark:text-[#F7F7F0]/85 break-words leading-snug">
                        {c.text}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={sendComment} className="flex items-center gap-2">
            <input
              type="text"
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder="Add a comment..."
              maxLength={400}
              className="flex-1 min-w-0 rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs focus:outline-none focus:border-[#0F5F2F]"
            />
            <button
              type="submit"
              disabled={!newComment.trim() || busyComment}
              className="min-h-[36px] px-3.5 py-2 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold inline-flex items-center gap-1 disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Send className="w-3 h-3" />
              <span>{busyComment ? 'Sending' : 'Send'}</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default LikesComments;
