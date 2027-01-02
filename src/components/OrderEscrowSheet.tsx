import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Lock, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { BottomSheet, GhostButton, Input, PrimaryButton } from './DesignSystem.tsx';

export interface EscrowOrderSummary {
  id: number;
  listingTitle: string;
  quantity: number;
  amountUsd: number;
  deliveryFeeUsd: number;
  sellerDeliveryBonusUsd?: number;
  totalUsd: number;
  deliveryAddress?: string;
  status: string;
  createdAt?: string;
}

interface EscrowDetails {
  id: number;
  reference: string;
  currency: string;
  amountUsd: number;
  deliveryFeeUsd: number;
  sellerDeliveryBonusUsd: number;
  totalUsd: number;
  status: string;
  pickupVerifiedAt?: string | null;
  deliveryVerifiedAt?: string | null;
  buyerConfirmedAt?: string | null;
  inspectionEndsAt?: string | null;
  releasedAt?: string | null;
  frozenReason?: string;
  payoutFrozen?: boolean;
  needsStaffReview?: boolean;
}

interface HandoverCodeInfo {
  code: string | null;
  attempts: number;
  maxAttempts: number;
  expiresAt?: string | null;
  locked: boolean;
  verified: boolean;
}

interface DisputeInfo {
  id: number;
  reference: string;
  reason: string;
  evidence_note?: string;
  status: string;
  resolution_note?: string;
  created_at?: string;
  resolved_at?: string;
}

interface PaymentAttemptRow {
  id: number;
  reference: string;
  provider_reference?: string | null;
  method: string;
  phone_masked?: string;
  expected_amount_usd: number;
  received_amount_usd?: number | null;
  currency: string;
  status: string;
  instructions?: string;
  reason?: string;
  raw_status?: string;
  created_at?: string;
}

const ESCROW_LABELS: Record<string, string> = {
  held: 'Held by Vusani',
  released: 'Released for payout',
  frozen: 'Frozen for review',
  refund_pending: 'Refund pending',
  refunded: 'Refunded',
};

const ATTEMPT_LABELS: Record<string, string> = {
  pending: 'Pending',
  paid: 'Paid',
  failed: 'Failed',
  delayed: 'Delayed',
  unmatched: 'Unmatched',
  amount_mismatch: 'Amount mismatch',
  reversed: 'Reversed',
};

function money(val: number | string | null | undefined): string {
  return `$${Number(val || 0).toFixed(2)}`;
}

function formatDate(val?: string | null): string {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-ZW', { dateStyle: 'medium', timeStyle: 'short' });
}

export const OrderEscrowSheet: React.FC<{
  order: EscrowOrderSummary | null;
  role: 'buyer' | 'seller';
  open: boolean;
  onClose: () => void;
  onUpdated: () => void;
}> = ({ order, role, open, onClose, onUpdated }) => {
  const { theme: c } = useTheme();
  const { notify } = useAuth();

  const [loading, setLoading] = useState(false);
  const [orderStatus, setOrderStatus] = useState<string>('');
  const [escrow, setEscrow] = useState<EscrowDetails | null>(null);
  const [pickupCode, setPickupCode] = useState<HandoverCodeInfo | null>(null);
  const [deliveryCode, setDeliveryCode] = useState<HandoverCodeInfo | null>(null);
  const [dispute, setDispute] = useState<DisputeInfo | null>(null);
  const [attempts, setAttempts] = useState<PaymentAttemptRow[]>([]);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [freezeReason, setFreezeReason] = useState<string>('');

  // Buyer Paynow Express Checkout form (USD only — never collects PIN)
  const [payMethod, setPayMethod] = useState<'ecocash' | 'onemoney'>('ecocash');
  const [phone, setPhone] = useState('');
  const [payInstructions, setPayInstructions] = useState('');
  const [paying, setPaying] = useState(false);
  const [polling, setPolling] = useState(false);

  // Code reissue, confirmation & dispute
  const [issuing, setIssuing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeNote, setDisputeNote] = useState('');
  const [submittingDispute, setSubmittingDispute] = useState(false);

  const loadDetails = useCallback(async () => {
    if (!order) return;
    setLoading(true);
    try {
      const [escRes, attRes] = await Promise.all([
        apiFetch<{
          orderStatus?: string;
          escrow?: EscrowDetails | null;
          pickupCode?: HandoverCodeInfo | null;
          deliveryCode?: HandoverCodeInfo | null;
          dispute?: DisputeInfo | null;
        }>(`/api/marketplace/orders/${order.id}/escrow`),
        apiFetch<{
          order?: { expires_at?: string | null; freeze_reason?: string; status?: string };
          attempts?: PaymentAttemptRow[];
        }>(`/api/marketplace/orders/${order.id}/payment-attempts`).catch(() => ({
          order: undefined,
          attempts: [],
        })),
      ]);
      setOrderStatus(escRes?.orderStatus || attRes?.order?.status || order.status);
      setEscrow(escRes?.escrow || null);
      setPickupCode(escRes?.pickupCode || null);
      setDeliveryCode(escRes?.deliveryCode || null);
      setDispute(escRes?.dispute || null);
      setAttempts(Array.isArray(attRes?.attempts) ? attRes.attempts : []);
      setExpiresAt(attRes?.order?.expires_at || null);
      setFreezeReason(attRes?.order?.freeze_reason || escRes?.escrow?.frozenReason || '');
    } catch (err: any) {
      notify(err?.message || 'Could not load order payment details.', 'error');
    } finally {
      setLoading(false);
    }
  }, [order, notify]);

  useEffect(() => {
    if (open && order) {
      setPayInstructions('');
      setDisputeOpen(false);
      setDisputeReason('');
      setDisputeNote('');
      void loadDetails();
    }
  }, [open, order, loadDetails]);

  const handlePaynowExpress = async () => {
    if (!order) return;
    const cleanPhone = phone.trim();
    if (!cleanPhone) {
      notify('Enter your EcoCash or OneMoney mobile number.', 'error');
      return;
    }
    setPaying(true);
    try {
      const res = await apiFetch<{
        instructions?: string;
        attemptReference?: string;
      }>(`/api/marketplace/orders/${order.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          method: payMethod,
          phone: cleanPhone,
          currency: 'USD',
        }),
      });
      triggerHaptic('success');
      setPayInstructions(
        res?.instructions || 'Approve the prompt on your phone. Never enter your PIN in Vusani.'
      );
      notify('Payment prompt sent. Approve it on your phone.', 'success');
      await loadDetails();
      onUpdated();
    } catch (err: any) {
      notify(err?.message || 'Could not start mobile money payment.', 'error');
    } finally {
      setPaying(false);
    }
  };

  const handlePollStatus = async () => {
    if (!order) return;
    setPolling(true);
    try {
      const res = await apiFetch<{ status?: string; orderStatus?: string }>(
        `/api/marketplace/orders/${order.id}/poll`,
        { method: 'POST' }
      );
      triggerHaptic('light');
      notify(`Payment status: ${ATTEMPT_LABELS[res?.status || ''] || res?.status || 'checked'}.`, 'info');
      await loadDetails();
      onUpdated();
    } catch (err: any) {
      notify(err?.message || 'Could not check payment status right now.', 'error');
    } finally {
      setPolling(false);
    }
  };

  const handleIssueCode = async (codeType: 'pickup' | 'delivery') => {
    if (!order) return;
    setIssuing(true);
    try {
      await apiFetch(`/api/marketplace/orders/${order.id}/escrow/issue-code`, {
        method: 'POST',
        body: JSON.stringify({ codeType }),
      });
      triggerHaptic('success');
      notify(`New ${codeType} code ready.`, 'success');
      await loadDetails();
    } catch (err: any) {
      notify(err?.message || 'Could not issue a new code.', 'error');
    } finally {
      setIssuing(false);
    }
  };

  const handleConfirmReceived = async () => {
    if (!order) return;
    setConfirming(true);
    try {
      await apiFetch(`/api/marketplace/orders/${order.id}/escrow/confirm`, {
        method: 'POST',
      });
      triggerHaptic('success');
      notify('Receipt confirmed. Funds released for seller payout.', 'success');
      await loadDetails();
      onUpdated();
    } catch (err: any) {
      notify(err?.message || 'Could not confirm receipt.', 'error');
    } finally {
      setConfirming(false);
    }
  };

  const handleOpenDispute = async () => {
    if (!order) return;
    if (disputeReason.trim().length < 5) {
      notify('Describe the problem in a few words.', 'error');
      return;
    }
    setSubmittingDispute(true);
    try {
      await apiFetch(`/api/marketplace/orders/${order.id}/dispute`, {
        method: 'POST',
        body: JSON.stringify({
          reason: disputeReason.trim(),
          evidenceNote: disputeNote.trim(),
        }),
      });
      triggerHaptic('medium');
      notify('Problem reported. Order funds are frozen pending review.', 'info');
      setDisputeOpen(false);
      await loadDetails();
      onUpdated();
    } catch (err: any) {
      notify(err?.message || 'Could not open dispute.', 'error');
    } finally {
      setSubmittingDispute(false);
    }
  };

  if (!order) return null;

  const effectiveStatus = orderStatus || order.status;
  const activeCode = role === 'seller' ? pickupCode : deliveryCode;
  const isPaidFlow = [
    'paid',
    'preparing',
    'ready_for_pickup',
    'picked_up',
    'on_the_way',
    'delivered',
  ].includes(effectiveStatus);
  const canConfirmReceipt =
    role === 'buyer' &&
    ['picked_up', 'on_the_way', 'delivered'].includes(effectiveStatus) &&
    escrow?.status === 'held' &&
    !escrow?.payoutFrozen &&
    (!dispute || dispute.status !== 'open');
  const canOpenDispute =
    role === 'buyer' &&
    isPaidFlow &&
    escrow &&
    !['released', 'refunded'].includes(escrow.status) &&
    (!dispute || dispute.status !== 'open');

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={`Order #${order.id}`}
      layer="sheet"
    >
      <div className="space-y-6 pb-4">
        {/* Order Summary — flat rows, no card wrapper */}
        <div
          className="pb-4 space-y-1.5"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <p className="text-[17px] font-semibold" style={{ color: c.text }}>
            {order.listingTitle} × {order.quantity}
          </p>
          {role === 'buyer' ? (
            <p className="text-[14px] tabular-nums" style={{ color: c.grey }}>
              Product {money(order.amountUsd)} · Delivery {money(order.deliveryFeeUsd)} · Total{' '}
              <strong style={{ color: c.text }}>{money(order.totalUsd)} USD</strong>
            </p>
          ) : (
            <p className="text-[14px] tabular-nums" style={{ color: c.grey }}>
              Product {money(order.amountUsd)} · Delivery bonus{' '}
              <strong style={{ color: c.text }}>
                {money(order.sellerDeliveryBonusUsd ?? escrow?.sellerDeliveryBonusUsd ?? 0)} USD
              </strong>
            </p>
          )}
          {order.deliveryAddress && (
            <p className="text-[13px]" style={{ color: c.grey }}>
              Delivery to: {order.deliveryAddress}
            </p>
          )}
        </div>

        {loading && (
          <p className="text-[14px]" style={{ color: c.grey }}>
            Loading payment and handover details…
          </p>
        )}

        {/* Buyer: Paynow Express Checkout (USD only, strictly PIN-free) */}
        {!loading && role === 'buyer' && effectiveStatus === 'awaiting_payment' && (
          <div
            className="pb-5 space-y-3"
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            <p
              className="text-[11px] font-semibold uppercase tracking-[0.06em]"
              style={{ color: c.grey }}
            >
              Pay with mobile money (USD)
            </p>

            {expiresAt && (
              <p className="text-[13px]" style={{ color: c.grey }}>
                Stock reserved until {formatDate(expiresAt)}.
              </p>
            )}

            <div
              role="radiogroup"
              aria-label="Mobile money method"
              className="flex items-center p-[3px] rounded-[10px]"
              style={{ backgroundColor: 'var(--vusani-stone)' }}
            >
              {(['ecocash', 'onemoney'] as const).map((m) => {
                const active = payMethod === m;
                return (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setPayMethod(m)}
                    className="flex-1 min-h-[34px] rounded-[8px] text-[14px] cursor-pointer transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--card)' : 'transparent',
                      color: active ? c.text : c.grey,
                      fontWeight: active ? 600 : 500,
                      boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                    }}
                  >
                    {m === 'ecocash' ? 'EcoCash' : 'OneMoney'}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1">
              <label
                htmlFor={`pay-phone-${order.id}`}
                className="block text-[12px] font-medium"
                style={{ color: c.grey }}
              >
                Mobile number
              </label>
              <Input
                id={`pay-phone-${order.id}`}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="0771234567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <p className="text-[13px] leading-[18px]" style={{ color: c.grey }}>
              Approve the EcoCash or OneMoney prompt directly on your phone. Never enter your PIN in Vusani.
            </p>

            {payInstructions && (
              <p className="text-[13px] font-medium" style={{ color: c.primary }}>
                {payInstructions}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <PrimaryButton onClick={() => void handlePaynowExpress()} disabled={paying}>
                {paying ? 'Sending prompt…' : `Pay ${money(order.totalUsd)} USD`}
              </PrimaryButton>
              <GhostButton compact onClick={() => void handlePollStatus()} disabled={polling}>
                <RefreshCw className="w-3.5 h-3.5" />
                {polling ? 'Checking…' : 'Check status'}
              </GhostButton>
            </div>
          </div>
        )}

        {/* Freeze / Staff review notice */}
        {!loading && (freezeReason || escrow?.payoutFrozen || escrow?.status === 'frozen') && (
          <div
            className="pb-4 space-y-1"
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            <p
              className="text-[11px] font-semibold uppercase tracking-[0.06em] flex items-center gap-1.5"
              style={{ color: c.primary }}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Under review
            </p>
            <p className="text-[14px]" style={{ color: c.text }}>
              {freezeReason || 'Funds are temporarily frozen while staff review this order.'}
            </p>
          </div>
        )}

        {/* Role-scoped 6-digit Handover Code (Seller = pickup code only; Buyer = delivery code only) */}
        {!loading && isPaidFlow && activeCode && (
          <div
            className="pb-5 space-y-2.5"
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            <p
              className="text-[11px] font-semibold uppercase tracking-[0.06em]"
              style={{ color: c.grey }}
            >
              {role === 'seller' ? 'Seller pickup code' : 'Buyer delivery code'}
            </p>

            {activeCode.verified ? (
              <p
                className="text-[15px] font-medium flex items-center gap-2"
                style={{ color: c.text }}
              >
                <CheckCircle2 className="w-4 h-4" style={{ color: c.primary }} />
                {role === 'seller' ? 'Pickup verified' : 'Delivery verified'}
              </p>
            ) : activeCode.locked ? (
              <p
                className="text-[14px] flex items-center gap-2"
                style={{ color: c.primary }}
              >
                <Lock className="w-4 h-4 shrink-0" />
                Locked after {activeCode.maxAttempts} wrong attempts. Staff have been notified.
              </p>
            ) : activeCode.code ? (
              <div className="space-y-1.5">
                <p
                  className="text-[32px] font-bold tracking-[0.22em] tabular-nums"
                  style={{ color: c.text }}
                >
                  {activeCode.code}
                </p>
                <p className="text-[13px] leading-[18px]" style={{ color: c.grey }}>
                  {role === 'seller'
                    ? 'Give this code to the Vusani rider at handover. Only share it when handing over the parcel.'
                    : 'Give this code to the rider only after receiving and checking your order.'}
                </p>
              </div>
            ) : (
              <p className="text-[14px]" style={{ color: c.grey }}>
                No active code available. Request a new code below.
              </p>
            )}

            {!activeCode.verified && (
              <div className="pt-1">
                <GhostButton
                  compact
                  disabled={issuing}
                  onClick={() => void handleIssueCode(role === 'seller' ? 'pickup' : 'delivery')}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {issuing ? 'Generating…' : 'Issue new code'}
                </GhostButton>
              </div>
            )}
          </div>
        )}

        {/* Escrow Status */}
        {!loading && escrow && (
          <div
            className="pb-5 space-y-2"
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            <p
              className="text-[11px] font-semibold uppercase tracking-[0.06em]"
              style={{ color: c.grey }}
            >
              Escrow protection
            </p>
            <div className="flex items-center justify-between gap-2 text-[15px]">
              <span style={{ color: c.grey }}>Status</span>
              <span className="font-semibold" style={{ color: c.text }}>
                {ESCROW_LABELS[escrow.status] || escrow.status}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[14px]">
              <span style={{ color: c.grey }}>Reference</span>
              <span className="font-mono text-[13px]" style={{ color: c.text }}>
                {escrow.reference}
              </span>
            </div>
            {escrow.inspectionEndsAt && escrow.status === 'held' && (
              <div className="flex items-center justify-between gap-2 text-[14px]">
                <span style={{ color: c.grey }}>Inspection ends</span>
                <span style={{ color: c.text }}>{formatDate(escrow.inspectionEndsAt)}</span>
              </div>
            )}
            {canConfirmReceipt && (
              <div className="pt-2">
                <PrimaryButton onClick={() => void handleConfirmReceived()} disabled={confirming}>
                  <CheckCircle2 className="w-4 h-4" />
                  {confirming ? 'Confirming…' : 'Confirm received & release'}
                </PrimaryButton>
              </div>
            )}
          </div>
        )}

        {/* Dispute / Problem section */}
        {!loading && (dispute || canOpenDispute) && (
          <div
            className="pb-5 space-y-2.5"
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            <p
              className="text-[11px] font-semibold uppercase tracking-[0.06em]"
              style={{ color: c.grey }}
            >
              Order issue
            </p>

            {dispute && (
              <div className="space-y-1 text-[14px]">
                <p className="font-medium" style={{ color: c.text }}>
                  {dispute.reference} · {dispute.status.replace(/_/g, ' ')}
                </p>
                <p style={{ color: c.grey }}>{dispute.reason}</p>
                {dispute.resolution_note && (
                  <p className="text-[13px]" style={{ color: c.text }}>
                    Resolution: {dispute.resolution_note}
                  </p>
                )}
              </div>
            )}

            {canOpenDispute && !disputeOpen && (
              <GhostButton compact onClick={() => setDisputeOpen(true)}>
                <ShieldAlert className="w-3.5 h-3.5" />
                Problem with this order
              </GhostButton>
            )}

            {canOpenDispute && disputeOpen && (
              <div className="space-y-2.5 pt-1">
                <div className="space-y-1">
                  <label
                    htmlFor={`dispute-reason-${order.id}`}
                    className="block text-[12px] font-medium"
                    style={{ color: c.grey }}
                  >
                    What went wrong?
                  </label>
                  <Input
                    id={`dispute-reason-${order.id}`}
                    placeholder="Item missing, damaged, or wrong order"
                    value={disputeReason}
                    onChange={(e) => setDisputeReason(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor={`dispute-note-${order.id}`}
                    className="block text-[12px] font-medium"
                    style={{ color: c.grey }}
                  >
                    Details (optional)
                  </label>
                  <Input
                    id={`dispute-note-${order.id}`}
                    placeholder="Add any extra details for staff review"
                    value={disputeNote}
                    onChange={(e) => setDisputeNote(e.target.value)}
                  />
                </div>
                <div className="flex items-center gap-2.5">
                  <PrimaryButton
                    onClick={() => void handleOpenDispute()}
                    disabled={submittingDispute}
                  >
                    {submittingDispute ? 'Submitting…' : 'Freeze funds & report'}
                  </PrimaryButton>
                  <GhostButton compact onClick={() => setDisputeOpen(false)}>
                    Cancel
                  </GhostButton>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Payment attempt history (buyer receipt / audit visibility) */}
        {!loading && attempts.length > 0 && (
          <div className="space-y-2">
            <p
              className="text-[11px] font-semibold uppercase tracking-[0.06em]"
              style={{ color: c.grey }}
            >
              Payment history
            </p>
            <div>
              {attempts.map((a, idx) => (
                <div
                  key={a.id}
                  className="py-2.5 space-y-0.5 text-[13px]"
                  style={{
                    borderBottom:
                      idx < attempts.length - 1 ? '1px solid var(--border)' : 'none',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium capitalize" style={{ color: c.text }}>
                      {a.method} · {ATTEMPT_LABELS[a.status] || a.status}
                    </span>
                    <span className="tabular-nums font-medium" style={{ color: c.text }}>
                      {money(a.received_amount_usd ?? a.expected_amount_usd)} USD
                    </span>
                  </div>
                  <p className="text-[12px] font-mono truncate" style={{ color: c.grey }}>
                    {a.reference}
                    {a.phone_masked ? ` · ${a.phone_masked}` : ''}
                  </p>
                  {a.reason && (
                    <p className="text-[12px]" style={{ color: c.primary }}>
                      {a.reason}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
};

export default OrderEscrowSheet;
