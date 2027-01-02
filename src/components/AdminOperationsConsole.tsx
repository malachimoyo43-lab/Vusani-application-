import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { GhostButton, Input, PrimaryButton } from './DesignSystem.tsx';
import {
  AdminMukandoPayoutsPanel,
  AdminPayoutNumbersPanel,
  AdminWalletControlPanel,
} from './AdminStep23Panels.tsx';

export interface AdminOrderRow {
  id: number;
  listingTitle: string;
  quantity: number;
  totalUsd: number;
  deliveryAddress?: string;
  status: string;
}

type AdminSection =
  | 'dispatch'
  | 'payments'
  | 'disputes'
  | 'payouts'
  | 'reconciliation'
  | 'mukando'
  | 'numbers'
  | 'wallet';

const SECTIONS: Array<{ id: AdminSection; label: string }> = [
  { id: 'dispatch', label: 'Dispatch' },
  { id: 'payments', label: 'Payments' },
  { id: 'disputes', label: 'Disputes' },
  { id: 'payouts', label: 'Payouts' },
  { id: 'mukando', label: 'Mukando' },
  { id: 'numbers', label: 'Numbers' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'reconciliation', label: 'Reconcile' },
];

const STATUS_LABELS: Record<string, string> = {
  awaiting_payment: 'Awaiting payment',
  new: 'Paid',
  paid: 'Paid',
  preparing: 'Preparing',
  packed: 'Ready for pickup',
  ready_for_pickup: 'Ready for pickup',
  picked_up: 'Picked up',
  on_the_way: 'On the way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  expired: 'Expired',
  refund_flagged: 'Refund review',
  refunded: 'Refunded',
};

function money(val: number | string | null | undefined): string {
  return `$${Number(val || 0).toFixed(2)}`;
}

function formatDate(val?: string | null): string {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-ZW', { dateStyle: 'short', timeStyle: 'short' });
}

export const AdminOperationsConsole: React.FC<{
  orders: AdminOrderRow[];
  onRefreshOrders: () => void;
}> = ({ orders, onRefreshOrders }) => {
  const { theme: c } = useTheme();
  const { notify } = useAuth();
  const [section, setSection] = useState<AdminSection>('dispatch');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Dispatch 6-digit handover code inputs keyed by orderId
  const [pickupInputs, setPickupInputs] = useState<Record<number, string>>({});
  const [deliveryInputs, setDeliveryInputs] = useState<Record<number, string>>({});

  // Payments review state
  const [pendingClaims, setPendingClaims] = useState<any[]>([]);
  const [flaggedOrders, setFlaggedOrders] = useState<any[]>([]);
  const [flaggedAttempts, setFlaggedAttempts] = useState<any[]>([]);
  const [manualOrderId, setManualOrderId] = useState('');
  const [manualRef, setManualRef] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [manualNote, setManualNote] = useState('');

  // Disputes state
  const [disputes, setDisputes] = useState<any[]>([]);
  const [disputeNotes, setDisputeNotes] = useState<Record<number, string>>({});

  // Payouts & Refunds state
  const [payouts, setPayouts] = useState<any[]>([]);
  const [refunds, setRefunds] = useState<any[]>([]);
  const [prepPayoutEscrowId, setPrepPayoutEscrowId] = useState('');
  const [prepPayoutMethod, setPrepPayoutMethod] = useState<'ecocash' | 'onemoney' | 'innbucks' | 'bank'>('ecocash');
  const [prepPayoutPhone, setPrepPayoutPhone] = useState('');
  const [prepPayoutNote, setPrepPayoutNote] = useState('');
  const [prepRefundOrderId, setPrepRefundOrderId] = useState('');
  const [prepRefundMethod, setPrepRefundMethod] = useState<'ecocash' | 'onemoney' | 'innbucks' | 'bank' | 'paynow_manual'>('ecocash');
  const [prepRefundReason, setPrepRefundReason] = useState('');
  const [confirmRefs, setConfirmRefs] = useState<Record<string, string>>({});

  // Reconciliation & Audit state
  const [reconRuns, setReconRuns] = useState<any[]>([]);
  const [reconExceptions, setReconExceptions] = useState<any[]>([]);
  const [excNotes, setExcNotes] = useState<Record<number, string>>({});
  const [statementCsv, setStatementCsv] = useState('');
  const [auditReport, setAuditReport] = useState<any | null>(null);
  const [ledgerSummary, setLedgerSummary] = useState<any | null>(null);

  const loadPaymentsReview = useCallback(async () => {
    try {
      const res = await apiFetch<any>('/api/admin/payments/review');
      setPendingClaims(Array.isArray(res?.pendingManualClaims) ? res.pendingManualClaims : []);
      setFlaggedOrders(Array.isArray(res?.flaggedOrders) ? res.flaggedOrders : []);
      setFlaggedAttempts(Array.isArray(res?.flaggedAttempts) ? res.flaggedAttempts : []);
    } catch (err: any) {
      notify(err?.message || 'Could not load payment review queue.', 'error');
    }
  }, [notify]);

  const loadDisputes = useCallback(async () => {
    try {
      const res = await apiFetch<any>('/api/admin/disputes');
      setDisputes(Array.isArray(res?.disputes) ? res.disputes : []);
    } catch (err: any) {
      notify(err?.message || 'Could not load disputes.', 'error');
    }
  }, [notify]);

  const loadPayoutsAndRefunds = useCallback(async () => {
    try {
      const [pRes, rRes] = await Promise.all([
        apiFetch<any>('/api/admin/payouts'),
        apiFetch<any>('/api/admin/refunds'),
      ]);
      setPayouts(Array.isArray(pRes?.payouts) ? pRes.payouts : []);
      setRefunds(Array.isArray(rRes?.refunds) ? rRes.refunds : []);
    } catch (err: any) {
      notify(err?.message || 'Could not load payouts and refunds.', 'error');
    }
  }, [notify]);

  const loadReconciliation = useCallback(async () => {
    try {
      const [runsRes, excRes, ledgerRes] = await Promise.all([
        apiFetch<any>('/api/admin/reconciliation/runs'),
        apiFetch<any>('/api/admin/reconciliation/exceptions'),
        apiFetch<any>('/api/admin/ledger/summary').catch(() => null),
      ]);
      setReconRuns(Array.isArray(runsRes?.runs) ? runsRes.runs : []);
      setReconExceptions(Array.isArray(excRes?.exceptions) ? excRes.exceptions : []);
      setLedgerSummary(ledgerRes);
    } catch (err: any) {
      notify(err?.message || 'Could not load reconciliation data.', 'error');
    }
  }, [notify]);

  useEffect(() => {
    if (section === 'payments') void loadPaymentsReview();
    if (section === 'disputes') void loadDisputes();
    if (section === 'payouts') void loadPayoutsAndRefunds();
    if (section === 'reconciliation') void loadReconciliation();
  }, [section, loadPaymentsReview, loadDisputes, loadPayoutsAndRefunds, loadReconciliation]);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyKey(key);
    try {
      await fn();
    } catch (err: any) {
      notify(err?.message || 'Action failed.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Apple flat underline tabs — no bordered boxes or pill chips */}
      <div
        role="tablist"
        aria-label="Operations sections"
        className="flex items-center gap-4 overflow-x-auto pb-1"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        {SECTIONS.map((s) => {
          const active = section === s.id;
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSection(s.id)}
              className="pb-2 text-[14px] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              style={{
                color: active ? c.primary : c.grey,
                fontWeight: active ? 600 : 500,
                borderBottomWidth: 2,
                borderBottomStyle: 'solid',
                borderBottomColor: active ? c.primary : 'transparent',
              }}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      {/* 1. DISPATCH & 6-DIGIT CODE HANDOVER */}
      {section === 'dispatch' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Paid orders · code verification required
            </p>
            <GhostButton compact onClick={onRefreshOrders}>
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </GhostButton>
          </div>
          {orders.length === 0 ? (
            <p className="text-[14px] py-4" style={{ color: c.grey }}>
              No orders awaiting dispatch right now.
            </p>
          ) : (
            <div>
              {orders.map((o, idx) => (
                <div
                  key={o.id}
                  className="py-4 space-y-2.5"
                  style={{ borderBottom: idx < orders.length - 1 ? '1px solid var(--border)' : 'none' }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold truncate" style={{ color: c.text }}>
                        #{o.id} · {o.listingTitle} × {o.quantity}
                      </p>
                      <p className="text-[13px]" style={{ color: c.grey }}>
                        {money(o.totalUsd)} USD · {STATUS_LABELS[o.status] || o.status}
                        {o.deliveryAddress ? ` · ${o.deliveryAddress}` : ''}
                      </p>
                    </div>
                  </div>

                  {['paid', 'new', 'preparing', 'packed', 'ready_for_pickup'].includes(o.status) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="w-40">
                        <Input
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="6-digit pickup code"
                          value={pickupInputs[o.id] || ''}
                          onChange={(e) =>
                            setPickupInputs((prev) => ({
                              ...prev,
                              [o.id]: e.target.value.replace(/\D/g, '').slice(0, 6),
                            }))
                          }
                        />
                      </div>
                      <GhostButton
                        compact
                        disabled={busyKey === `pickup-${o.id}`}
                        onClick={() =>
                          void runAction(`pickup-${o.id}`, async () => {
                            await apiFetch(`/api/marketplace/orders/${o.id}/handover/pickup`, {
                              method: 'POST',
                              body: JSON.stringify({ code: pickupInputs[o.id] || '' }),
                            });
                            notify(`Pickup verified for order #${o.id}.`, 'success');
                            setPickupInputs((prev) => ({ ...prev, [o.id]: '' }));
                            onRefreshOrders();
                          })
                        }
                      >
                        Verify pickup
                      </GhostButton>
                    </div>
                  )}

                  {o.status === 'picked_up' && (
                    <GhostButton
                      compact
                      disabled={busyKey === `otw-${o.id}`}
                      onClick={() =>
                        void runAction(`otw-${o.id}`, async () => {
                          await apiFetch(`/api/marketplace/orders/${o.id}/status`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'on_the_way' }),
                          });
                          notify(`Order #${o.id} marked On the way.`, 'success');
                          onRefreshOrders();
                        })
                      }
                    >
                      Mark on the way
                    </GhostButton>
                  )}

                  {['picked_up', 'on_the_way'].includes(o.status) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="w-40">
                        <Input
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="6-digit delivery code"
                          value={deliveryInputs[o.id] || ''}
                          onChange={(e) =>
                            setDeliveryInputs((prev) => ({
                              ...prev,
                              [o.id]: e.target.value.replace(/\D/g, '').slice(0, 6),
                            }))
                          }
                        />
                      </div>
                      <PrimaryButton
                        disabled={busyKey === `delivery-${o.id}`}
                        onClick={() =>
                          void runAction(`delivery-${o.id}`, async () => {
                            await apiFetch(`/api/marketplace/orders/${o.id}/handover/delivery`, {
                              method: 'POST',
                              body: JSON.stringify({ code: deliveryInputs[o.id] || '' }),
                            });
                            notify(`Delivery verified for order #${o.id}.`, 'success');
                            setDeliveryInputs((prev) => ({ ...prev, [o.id]: '' }));
                            onRefreshOrders();
                          })
                        }
                      >
                        Verify delivery
                      </PrimaryButton>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. PAYMENTS REVIEW & MAKER-CHECKER MANUAL CONFIRMATION */}
      {section === 'payments' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <GhostButton compact onClick={() => void loadPaymentsReview()}>
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh queue
            </GhostButton>
            <GhostButton
              compact
              disabled={busyKey === 'expire-unpaid'}
              onClick={() =>
                void runAction('expire-unpaid', async () => {
                  const res = await apiFetch<any>('/api/admin/orders/expire-unpaid', {
                    method: 'POST',
                  });
                  notify(
                    `Checked ${res?.checked ?? 0} unpaid orders (${res?.expired ?? 0} expired, ${res?.paid ?? 0} paid).`,
                    'info'
                  );
                  await loadPaymentsReview();
                  onRefreshOrders();
                })
              }
            >
              Expire unpaid (30 min)
            </GhostButton>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Pending manual confirmations ({pendingClaims.length})
            </p>
            {pendingClaims.length === 0 ? (
              <p className="text-[14px]" style={{ color: c.grey }}>None waiting for second-staff approval.</p>
            ) : (
              <div>
                {pendingClaims.map((claim, idx) => (
                  <div
                    key={claim.id}
                    className="py-3 space-y-2 text-[13px]"
                    style={{ borderBottom: idx < pendingClaims.length - 1 ? '1px solid var(--border)' : 'none' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold" style={{ color: c.text }}>
                        Order #{claim.order_id} · {money(claim.amount_usd)} USD
                      </span>
                      <span className="font-mono text-[12px]" style={{ color: c.grey }}>
                        {claim.provider_reference}
                      </span>
                    </div>
                    <p style={{ color: c.grey }}>{claim.evidence_note}</p>
                    <div className="flex items-center gap-2">
                      <PrimaryButton
                        disabled={busyKey === `claim-app-${claim.id}`}
                        onClick={() =>
                          void runAction(`claim-app-${claim.id}`, async () => {
                            await apiFetch(`/api/admin/manual-payments/${claim.id}/decide`, {
                              method: 'POST',
                              body: JSON.stringify({ decision: 'approve' }),
                            });
                            notify('Manual payment approved.', 'success');
                            await loadPaymentsReview();
                            onRefreshOrders();
                          })
                        }
                      >
                        Approve
                      </PrimaryButton>
                      <GhostButton
                        compact
                        disabled={busyKey === `claim-rej-${claim.id}`}
                        onClick={() =>
                          void runAction(`claim-rej-${claim.id}`, async () => {
                            await apiFetch(`/api/admin/manual-payments/${claim.id}/decide`, {
                              method: 'POST',
                              body: JSON.stringify({ decision: 'reject', rejectionReason: 'Rejected during review' }),
                            });
                            notify('Manual payment rejected.', 'info');
                            await loadPaymentsReview();
                          })
                        }
                      >
                        Reject
                      </GhostButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2.5 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Prepare manual merchant confirmation
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <Input
                inputMode="numeric"
                placeholder="Order ID"
                value={manualOrderId}
                onChange={(e) => setManualOrderId(e.target.value.replace(/\D/g, ''))}
              />
              <Input
                inputMode="decimal"
                placeholder="Amount USD"
                value={manualAmount}
                onChange={(e) => setManualAmount(e.target.value)}
              />
            </div>
            <Input
              placeholder="Merchant / Paynow reference"
              value={manualRef}
              onChange={(e) => setManualRef(e.target.value)}
            />
            <Input
              placeholder="Evidence note (different staff must approve)"
              value={manualNote}
              onChange={(e) => setManualNote(e.target.value)}
            />
            <GhostButton
              compact
              disabled={busyKey === 'prep-manual'}
              onClick={() =>
                void runAction('prep-manual', async () => {
                  await apiFetch(`/api/admin/orders/${Number(manualOrderId)}/manual-payment/prepare`, {
                    method: 'POST',
                    body: JSON.stringify({
                      providerReference: manualRef.trim(),
                      amountUsd: Number(manualAmount),
                      evidenceNote: manualNote.trim(),
                    }),
                  });
                  notify('Submitted for second-staff approval.', 'success');
                  setManualOrderId('');
                  setManualRef('');
                  setManualAmount('');
                  setManualNote('');
                  await loadPaymentsReview();
                })
              }
            >
              Submit for approval
            </GhostButton>
          </div>

          {(flaggedOrders.length > 0 || flaggedAttempts.length > 0) && (
            <div className="space-y-2 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.primary }}>
                Flagged orders ({flaggedOrders.length}) & attempts ({flaggedAttempts.length})
              </p>
              {flaggedOrders.map((fo) => (
                <div key={`fo-${fo.id}`} className="py-2 text-[13px]" style={{ borderBottom: '1px solid var(--border)' }}>
                  <p className="font-medium" style={{ color: c.text }}>
                    Order #{fo.id} · {STATUS_LABELS[fo.status] || fo.status} · {money(fo.total_usd)} USD
                  </p>
                  <p style={{ color: c.grey }}>{fo.freeze_reason || 'Needs staff review'}</p>
                </div>
              ))}
              {flaggedAttempts.map((fa) => (
                <div key={`fa-${fa.id}`} className="py-2 text-[13px]" style={{ borderBottom: '1px solid var(--border)' }}>
                  <p className="font-medium" style={{ color: c.text }}>
                    {fa.status} · {fa.reference}
                  </p>
                  <p style={{ color: c.grey }}>{fa.reason || fa.raw_status}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. DISPUTES */}
      {section === 'disputes' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Disputes ({disputes.length})
            </p>
            <GhostButton compact onClick={() => void loadDisputes()}>
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </GhostButton>
          </div>
          {disputes.length === 0 ? (
            <p className="text-[14px]" style={{ color: c.grey }}>No disputes logged.</p>
          ) : (
            <div>
              {disputes.map((d, idx) => (
                <div
                  key={d.id}
                  className="py-3.5 space-y-2 text-[13px]"
                  style={{ borderBottom: idx < disputes.length - 1 ? '1px solid var(--border)' : 'none' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold" style={{ color: c.text }}>
                      {d.reference} · Order #{d.order_id}
                    </span>
                    <span style={{ color: d.status === 'open' ? c.primary : c.grey }}>
                      {d.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p style={{ color: c.text }}>{d.reason}</p>
                  <p style={{ color: c.grey }}>
                    {money(d.total_usd)} USD held · {d.escrow_status}
                  </p>
                  {d.status === 'open' ? (
                    <div className="space-y-2 pt-1">
                      <Input
                        placeholder="Resolution note (required)"
                        value={disputeNotes[d.id] || ''}
                        onChange={(e) =>
                          setDisputeNotes((prev) => ({ ...prev, [d.id]: e.target.value }))
                        }
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        {(['release_to_seller', 'refund_buyer', 'keep_frozen'] as const).map((dec) => (
                          <GhostButton
                            key={dec}
                            compact
                            disabled={busyKey === `disp-${d.id}-${dec}`}
                            onClick={() =>
                              void runAction(`disp-${d.id}-${dec}`, async () => {
                                await apiFetch(`/api/admin/disputes/${d.id}/resolve`, {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    decision: dec,
                                    resolutionNote: disputeNotes[d.id] || '',
                                  }),
                                });
                                notify(`Dispute updated (${dec.replace(/_/g, ' ')}).`, 'success');
                                await loadDisputes();
                                onRefreshOrders();
                              })
                            }
                          >
                            {dec === 'release_to_seller'
                              ? 'Release to seller'
                              : dec === 'refund_buyer'
                                ? 'Refund buyer'
                                : 'Keep frozen'}
                          </GhostButton>
                        ))}
                      </div>
                    </div>
                  ) : (
                    d.resolution_note && <p style={{ color: c.grey }}>Resolved: {d.resolution_note}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. MAKER-CHECKER PAYOUTS & REFUNDS */}
      {section === 'payouts' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <GhostButton compact onClick={() => void loadPayoutsAndRefunds()}>
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </GhostButton>
            <GhostButton
              compact
              disabled={busyKey === 'release-due'}
              onClick={() =>
                void runAction('release-due', async () => {
                  const res = await apiFetch<any>('/api/admin/escrow/release-due', { method: 'POST' });
                  notify(`Checked ${res?.checked ?? 0} holds, released ${res?.released ?? 0}.`, 'info');
                  await loadPayoutsAndRefunds();
                })
              }
            >
              Release due escrows
            </GhostButton>
          </div>

          {/* Seller Payouts */}
          <div className="space-y-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Seller payouts ({payouts.length})
            </p>
            {payouts.map((p) => (
              <div
                key={`p-${p.id}`}
                className="py-3 space-y-2 text-[13px]"
                style={{ borderBottom: '1px solid var(--border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold" style={{ color: c.text }}>
                    {p.reference} · {money(p.amount_usd)} USD
                  </span>
                  <span style={{ color: p.status === 'paid' ? c.grey : c.primary }}>
                    {p.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p style={{ color: c.grey }}>
                  Order #{p.order_id} · {p.method}
                  {p.destination_phone_masked ? ` · ${p.destination_phone_masked}` : ''}
                </p>
                {p.status === 'pending_approval' && (
                  <div className="flex items-center gap-2">
                    <PrimaryButton
                      disabled={busyKey === `p-app-${p.id}`}
                      onClick={() =>
                        void runAction(`p-app-${p.id}`, async () => {
                          await apiFetch(`/api/admin/payouts/${p.id}/approve`, { method: 'POST' });
                          notify('Payout approved.', 'success');
                          await loadPayoutsAndRefunds();
                        })
                      }
                    >
                      Approve
                    </PrimaryButton>
                    <GhostButton
                      compact
                      disabled={busyKey === `p-rej-${p.id}`}
                      onClick={() =>
                        void runAction(`p-rej-${p.id}`, async () => {
                          await apiFetch(`/api/admin/payouts/${p.id}/reject`, {
                            method: 'POST',
                            body: JSON.stringify({ reason: 'Rejected by approver' }),
                          });
                          notify('Payout rejected.', 'info');
                          await loadPayoutsAndRefunds();
                        })
                      }
                    >
                      Reject
                    </GhostButton>
                  </div>
                )}
                {p.status === 'approved' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-48">
                      <Input
                        placeholder="Provider transfer ref"
                        value={confirmRefs[`p-${p.id}`] || ''}
                        onChange={(e) =>
                          setConfirmRefs((prev) => ({ ...prev, [`p-${p.id}`]: e.target.value }))
                        }
                      />
                    </div>
                    <PrimaryButton
                      disabled={busyKey === `p-sent-${p.id}`}
                      onClick={() =>
                        void runAction(`p-sent-${p.id}`, async () => {
                          await apiFetch(`/api/admin/payouts/${p.id}/confirm-sent`, {
                            method: 'POST',
                            body: JSON.stringify({
                              providerReference: confirmRefs[`p-${p.id}`] || '',
                            }),
                          });
                          notify('Payout confirmed sent.', 'success');
                          await loadPayoutsAndRefunds();
                        })
                      }
                    >
                      Confirm sent
                    </PrimaryButton>
                  </div>
                )}
              </div>
            ))}

            <div className="space-y-2 pt-2">
              <p className="text-[12px] font-medium" style={{ color: c.grey }}>Prepare new seller payout</p>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  inputMode="numeric"
                  placeholder="Escrow hold ID"
                  value={prepPayoutEscrowId}
                  onChange={(e) => setPrepPayoutEscrowId(e.target.value.replace(/\D/g, ''))}
                />
                <select
                  value={prepPayoutMethod}
                  onChange={(e) => setPrepPayoutMethod(e.target.value as any)}
                  className="h-[44px] px-3 rounded-[10px] text-[14px]"
                  style={{ backgroundColor: 'var(--card)', color: c.text, border: '1px solid var(--border)' }}
                >
                  <option value="ecocash">EcoCash</option>
                  <option value="onemoney">OneMoney</option>
                  <option value="innbucks">InnBucks</option>
                  <option value="bank">Bank</option>
                </select>
              </div>
              <Input
                placeholder="Destination phone (optional)"
                value={prepPayoutPhone}
                onChange={(e) => setPrepPayoutPhone(e.target.value)}
              />
              <Input
                placeholder="Evidence / note"
                value={prepPayoutNote}
                onChange={(e) => setPrepPayoutNote(e.target.value)}
              />
              <GhostButton
                compact
                disabled={busyKey === 'prep-payout'}
                onClick={() =>
                  void runAction('prep-payout', async () => {
                    await apiFetch('/api/admin/payouts/prepare', {
                      method: 'POST',
                      body: JSON.stringify({
                        escrowHoldId: Number(prepPayoutEscrowId),
                        method: prepPayoutMethod,
                        destinationPhone: prepPayoutPhone.trim(),
                        evidenceNote: prepPayoutNote.trim(),
                      }),
                    });
                    notify('Payout prepared for second-staff approval.', 'success');
                    setPrepPayoutEscrowId('');
                    setPrepPayoutPhone('');
                    setPrepPayoutNote('');
                    await loadPayoutsAndRefunds();
                  })
                }
              >
                Prepare payout
              </GhostButton>
            </div>
          </div>

          {/* Buyer Refunds */}
          <div className="space-y-2.5 pt-3" style={{ borderTop: '1px solid var(--border)' }}>
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Buyer refunds ({refunds.length})
            </p>
            {refunds.map((r) => (
              <div
                key={`r-${r.id}`}
                className="py-3 space-y-2 text-[13px]"
                style={{ borderBottom: '1px solid var(--border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold" style={{ color: c.text }}>
                    {r.reference} · {money(r.amount_usd)} USD
                  </span>
                  <span style={{ color: r.status === 'paid' ? c.grey : c.primary }}>
                    {r.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p style={{ color: c.grey }}>
                  Order #{r.order_id} · {r.reason}
                </p>
                {r.status === 'pending_approval' && (
                  <div className="flex items-center gap-2">
                    <PrimaryButton
                      disabled={busyKey === `r-app-${r.id}`}
                      onClick={() =>
                        void runAction(`r-app-${r.id}`, async () => {
                          await apiFetch(`/api/admin/refunds/${r.id}/approve`, { method: 'POST' });
                          notify('Refund approved.', 'success');
                          await loadPayoutsAndRefunds();
                        })
                      }
                    >
                      Approve
                    </PrimaryButton>
                    <GhostButton
                      compact
                      disabled={busyKey === `r-rej-${r.id}`}
                      onClick={() =>
                        void runAction(`r-rej-${r.id}`, async () => {
                          await apiFetch(`/api/admin/refunds/${r.id}/reject`, {
                            method: 'POST',
                            body: JSON.stringify({ reason: 'Rejected by approver' }),
                          });
                          notify('Refund rejected.', 'info');
                          await loadPayoutsAndRefunds();
                        })
                      }
                    >
                      Reject
                    </GhostButton>
                  </div>
                )}
                {r.status === 'approved' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-48">
                      <Input
                        placeholder="Refund transfer ref"
                        value={confirmRefs[`r-${r.id}`] || ''}
                        onChange={(e) =>
                          setConfirmRefs((prev) => ({ ...prev, [`r-${r.id}`]: e.target.value }))
                        }
                      />
                    </div>
                    <PrimaryButton
                      disabled={busyKey === `r-sent-${r.id}`}
                      onClick={() =>
                        void runAction(`r-sent-${r.id}`, async () => {
                          await apiFetch(`/api/admin/refunds/${r.id}/confirm-sent`, {
                            method: 'POST',
                            body: JSON.stringify({
                              providerReference: confirmRefs[`r-${r.id}`] || '',
                            }),
                          });
                          notify('Refund confirmed sent.', 'success');
                          await loadPayoutsAndRefunds();
                        })
                      }
                    >
                      Confirm sent
                    </PrimaryButton>
                  </div>
                )}
              </div>
            ))}

            <div className="space-y-2 pt-2">
              <p className="text-[12px] font-medium" style={{ color: c.grey }}>Prepare new buyer refund</p>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  inputMode="numeric"
                  placeholder="Order ID"
                  value={prepRefundOrderId}
                  onChange={(e) => setPrepRefundOrderId(e.target.value.replace(/\D/g, ''))}
                />
                <select
                  value={prepRefundMethod}
                  onChange={(e) => setPrepRefundMethod(e.target.value as any)}
                  className="h-[44px] px-3 rounded-[10px] text-[14px]"
                  style={{ backgroundColor: 'var(--card)', color: c.text, border: '1px solid var(--border)' }}
                >
                  <option value="ecocash">EcoCash</option>
                  <option value="onemoney">OneMoney</option>
                  <option value="innbucks">InnBucks</option>
                  <option value="bank">Bank</option>
                  <option value="paynow_manual">Paynow manual</option>
                </select>
              </div>
              <Input
                placeholder="Reason for refund"
                value={prepRefundReason}
                onChange={(e) => setPrepRefundReason(e.target.value)}
              />
              <GhostButton
                compact
                disabled={busyKey === 'prep-refund'}
                onClick={() =>
                  void runAction('prep-refund', async () => {
                    await apiFetch('/api/admin/refunds/prepare', {
                      method: 'POST',
                      body: JSON.stringify({
                        orderId: Number(prepRefundOrderId),
                        method: prepRefundMethod,
                        reason: prepRefundReason.trim(),
                      }),
                    });
                    notify('Refund prepared for second-staff approval.', 'success');
                    setPrepRefundOrderId('');
                    setPrepRefundReason('');
                    await loadPayoutsAndRefunds();
                  })
                }
              >
                Prepare refund
              </GhostButton>
            </div>
          </div>
        </div>
      )}

      {/* 5. RECONCILIATION, STATEMENT IMPORT & AUDIT CHAIN */}
      {section === 'reconciliation' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <PrimaryButton
              disabled={busyKey === 'run-recon'}
              onClick={() =>
                void runAction('run-recon', async () => {
                  const res = await apiFetch<any>('/api/admin/reconciliation/marketplace/run', {
                    method: 'POST',
                  });
                  notify(
                    `Reconciliation ${res?.status || 'done'}: ${res?.discrepancyCount ?? 0} issue(s).`,
                    res?.discrepancyCount ? 'info' : 'success'
                  );
                  await loadReconciliation();
                })
              }
            >
              Run reconciliation
            </PrimaryButton>
            <GhostButton
              compact
              disabled={busyKey === 'verify-audit'}
              onClick={() =>
                void runAction('verify-audit', async () => {
                  const res = await apiFetch<any>('/api/admin/audit-events/verify');
                  setAuditReport(res);
                  notify(res?.ok ? 'Audit chain verified.' : 'Audit chain mismatch detected.', res?.ok ? 'success' : 'error');
                })
              }
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Verify audit log
            </GhostButton>
          </div>

          {auditReport && (
            <p className="text-[13px]" style={{ color: auditReport.ok ? c.text : c.primary }}>
              Audit chain: {auditReport.ok ? 'Intact' : 'Broken'} ({auditReport.checked ?? 0} events checked)
            </p>
          )}

          {ledgerSummary && (
            <div className="space-y-1.5" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 12 }}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                Double-entry ledger integrity (USD)
              </p>
              <p className="text-[14px]" style={{ color: c.text }}>
                Balanced references: {ledgerSummary.integrity?.ok ? 'Yes' : 'Imbalance found'} ·{' '}
                Unbalanced: {ledgerSummary.integrity?.unbalancedReferences?.length ?? 0}
              </p>
            </div>
          )}

          {/* Merchant statement CSV reconciliation */}
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Compare merchant statement (CSV)
            </p>
            <textarea
              rows={3}
              value={statementCsv}
              onChange={(e) => setStatementCsv(e.target.value)}
              placeholder="reference,provider_reference,amount_usd,currency,status"
              className="w-full p-3 rounded-[10px] text-[13px] font-mono resize-y"
              style={{
                backgroundColor: 'var(--card)',
                color: c.text,
                border: '1px solid var(--border)',
              }}
            />
            <GhostButton
              compact
              disabled={busyKey === 'import-csv'}
              onClick={() =>
                void runAction('import-csv', async () => {
                  const res = await apiFetch<any>('/api/admin/reconciliation/statement', {
                    method: 'POST',
                    body: JSON.stringify({ csv: statementCsv }),
                  });
                  notify(
                    `Statement checked: ${res?.summary?.matched ?? 0} matched, ${res?.summary?.exceptions ?? 0} exception(s).`,
                    'info'
                  );
                  setStatementCsv('');
                  await loadReconciliation();
                })
              }
            >
              Compare CSV statement
            </GhostButton>
          </div>

          {/* Open / recent reconciliation exceptions */}
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
              Exceptions ({reconExceptions.length})
            </p>
            {reconExceptions.length === 0 ? (
              <p className="text-[14px]" style={{ color: c.grey }}>No reconciliation exceptions.</p>
            ) : (
              reconExceptions.map((ex) => (
                <div
                  key={ex.id}
                  className="py-3 space-y-1.5 text-[13px]"
                  style={{ borderBottom: '1px solid var(--border)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold" style={{ color: c.text }}>
                      {ex.exception_code}
                    </span>
                    <span style={{ color: ex.status === 'open' ? c.primary : c.grey }}>
                      {ex.severity} · {ex.status}
                    </span>
                  </div>
                  <p style={{ color: c.grey }}>{ex.detail}</p>
                  {ex.status === 'open' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <div className="flex-1 min-w-[180px]">
                        <Input
                          placeholder="Resolution note"
                          value={excNotes[ex.id] || ''}
                          onChange={(e) =>
                            setExcNotes((prev) => ({ ...prev, [ex.id]: e.target.value }))
                          }
                        />
                      </div>
                      <GhostButton
                        compact
                        disabled={busyKey === `exc-${ex.id}`}
                        onClick={() =>
                          void runAction(`exc-${ex.id}`, async () => {
                            await apiFetch(`/api/admin/reconciliation/exceptions/${ex.id}/resolve`, {
                              method: 'POST',
                              body: JSON.stringify({ resolutionNote: excNotes[ex.id] || '' }),
                            });
                            notify('Exception marked resolved.', 'success');
                            await loadReconciliation();
                          })
                        }
                      >
                        Resolve
                      </GhostButton>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {reconRuns.length > 0 && (
            <div className="space-y-1.5 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                Recent runs
              </p>
              {reconRuns.slice(0, 6).map((run) => (
                <div
                  key={run.id}
                  className="py-2 flex items-center justify-between gap-2 text-[13px]"
                  style={{ borderBottom: '1px solid var(--border)' }}
                >
                  <span style={{ color: c.text }}>
                    {run.reference} ({run.run_type}) · {formatDate(run.created_at)}
                  </span>
                  <span style={{ color: run.discrepancy_count > 0 ? c.primary : c.grey }}>
                    {run.discrepancy_count} issue(s)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'mukando' && <AdminMukandoPayoutsPanel />}
      {section === 'numbers' && <AdminPayoutNumbersPanel />}
      {section === 'wallet' && <AdminWalletControlPanel />}
    </div>
  );
};

export default AdminOperationsConsole;
