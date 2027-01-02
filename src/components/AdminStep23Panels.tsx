import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { GhostButton, Input, PrimaryButton } from './DesignSystem.tsx';

function money(val: number | string | null | undefined): string {
  return `$${Number(val || 0).toFixed(2)}`;
}

function fmtDate(val?: string | null): string {
  if (!val) return '';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-ZW', { dateStyle: 'short', timeStyle: 'short' });
}

export const AdminMukandoPayoutsPanel: React.FC = () => {
  const { theme: c } = useTheme();
  const { notify } = useAuth();
  const [payouts, setPayouts] = useState<any[]>([]);
  const [lateBatches, setLateBatches] = useState<any[]>([]);
  const [nextWindow, setNextWindow] = useState<string>('');
  const [busy, setBusy] = useState<string | null>(null);

  const [groupId, setGroupId] = useState('');
  const [cycleNumber, setCycleNumber] = useState('1');
  const [transferFee, setTransferFee] = useState('0');
  const [prepNote, setPrepNote] = useState('');

  const [batchFees, setBatchFees] = useState<Record<number, string>>({});
  const [refs, setRefs] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<any>('/api/admin/mukando/payouts');
      setPayouts(Array.isArray(res?.payouts) ? res.payouts : []);
      setLateBatches(Array.isArray(res?.lateBatches) ? res.lateBatches : []);
      setNextWindow(res?.nextPayoutWindowDate || '');
    } catch (err: any) {
      notify(err?.message || 'Could not load Mukando payouts.', 'error');
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
      await load();
    } catch (err: any) {
      notify(err?.message || 'Action failed.', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px]" style={{ color: c.grey }}>
          Next payout window (Tue/Fri 12:00 UTC): {nextWindow ? fmtDate(nextWindow) : '—'}
        </p>
        <GhostButton compact onClick={() => void load()}>
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </GhostButton>
      </div>

      {/* Prepare manual round payout */}
      <div className="space-y-2 pb-4" style={{ borderBottom: '1px solid var(--border)' }}>
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
          Prepare round payout (USD, $0 Vusani fee)
        </p>
        <div className="grid sm:grid-cols-4 gap-2">
          <Input placeholder="Group ID" value={groupId} onChange={(e) => setGroupId(e.target.value)} />
          <Input placeholder="Cycle #" inputMode="numeric" value={cycleNumber} onChange={(e) => setCycleNumber(e.target.value)} />
          <Input placeholder="IMT fee USD" inputMode="decimal" value={transferFee} onChange={(e) => setTransferFee(e.target.value)} />
          <Input placeholder="Evidence note" value={prepNote} onChange={(e) => setPrepNote(e.target.value)} />
        </div>
        <PrimaryButton
          disabled={busy === 'prep-round'}
          onClick={() =>
            void act('prep-round', async () => {
              await apiFetch('/api/admin/mukando/payouts/prepare', {
                method: 'POST',
                body: JSON.stringify({
                  currency: 'USD',
                  groupId,
                  cycleNumber: Number(cycleNumber),
                  transferFeeUsd: Number(transferFee || 0),
                  note: prepNote,
                }),
              });
              notify('Round payout prepared for checker approval.', 'success');
              setGroupId('');
              setPrepNote('');
            })
          }
        >
          Prepare payout
        </PrimaryButton>
      </div>

      {/* Late Mukando batches */}
      {lateBatches.length > 0 && (
        <div className="space-y-2 pb-4" style={{ borderBottom: '1px solid var(--border)' }}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
            Late Mukando batches ({lateBatches.length})
          </p>
          {lateBatches.map((b) => (
            <div key={b.id} className="py-2.5 space-y-2 text-[13px]" style={{ borderBottom: '1px solid var(--border)' }}>
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: c.text }} className="font-medium">
                  Batch #{b.id} · Group #{b.groupId} R{b.originalCycleNumber} · Recipient #{b.recipientUserId}
                </span>
                <span style={{ color: c.grey }}>{money(b.grossAmountUsd)} · {b.status}</span>
              </div>
              {b.status === 'READY_NEXT_WINDOW' && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-32">
                    <Input
                      placeholder="IMT fee USD"
                      value={batchFees[b.id] || '0'}
                      onChange={(e) => setBatchFees((p) => ({ ...p, [b.id]: e.target.value }))}
                    />
                  </div>
                  <GhostButton
                    compact
                    disabled={busy === `batch-${b.id}`}
                    onClick={() =>
                      void act(`batch-${b.id}`, async () => {
                        await apiFetch(`/api/admin/mukando/late-batches/${b.id}/prepare`, {
                          method: 'POST',
                          body: JSON.stringify({
                            currency: 'USD',
                            transferFeeUsd: Number(batchFees[b.id] || 0),
                          }),
                        });
                        notify(`Late batch #${b.id} prepared for approval.`, 'success');
                      })
                    }
                  >
                    Prepare batch
                  </GhostButton>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Mukando Payouts Queue */}
      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
          Mukando payout queue ({payouts.length})
        </p>
        {payouts.length === 0 ? (
          <p className="text-[14px]" style={{ color: c.grey }}>No Mukando payouts yet.</p>
        ) : (
          payouts.map((p) => (
            <div key={p.id} className="py-3 space-y-2 text-[13px]" style={{ borderBottom: '1px solid var(--border)' }}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold" style={{ color: c.text }}>
                    #{p.id} · Group #{p.groupId} R{p.cycleNumber} ({p.payoutType}) · {p.status}
                  </p>
                  <p style={{ color: c.grey }}>
                    Recipient #{p.recipientUserId} · {p.destinationMethod || 'ecocash'} {p.destinationPhoneMasked || ''} · Ref {p.reference}
                  </p>
                  <p style={{ color: c.grey }}>
                    Gross {money(p.grossAmountUsd)} · IMT fee {money(p.transferFeeUsd)} · Net {money(p.netAmountUsd ?? p.amountUsd)} USD
                    {p.preparedByUserId ? ` · Maker #${p.preparedByUserId}` : ''}
                    {p.approvedByUserId ? ` · Checker #${p.approvedByUserId}` : ''}
                  </p>
                </div>
              </div>

              {p.status === 'PENDING_APPROVAL' && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-[160px]">
                    <Input
                      placeholder="Review note / rejection reason"
                      value={notes[p.id] || ''}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    />
                  </div>
                  <PrimaryButton
                    disabled={busy === `mp-app-${p.id}`}
                    onClick={() =>
                      void act(`mp-app-${p.id}`, async () => {
                        await apiFetch(`/api/admin/mukando/payouts/${p.id}/approve`, {
                          method: 'POST',
                          body: JSON.stringify({ decision: 'approve', reason: notes[p.id] || '' }),
                        });
                        notify(`Payout #${p.id} approved.`, 'success');
                      })
                    }
                  >
                    Approve
                  </PrimaryButton>
                  <GhostButton
                    compact
                    disabled={busy === `mp-rej-${p.id}`}
                    onClick={() =>
                      void act(`mp-rej-${p.id}`, async () => {
                        await apiFetch(`/api/admin/mukando/payouts/${p.id}/approve`, {
                          method: 'POST',
                          body: JSON.stringify({ decision: 'reject', reason: notes[p.id] || 'Rejected by checker' }),
                        });
                        notify(`Payout #${p.id} rejected.`, 'info');
                      })
                    }
                  >
                    Reject
                  </GhostButton>
                </div>
              )}

              {p.status === 'APPROVED' && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-44">
                    <Input
                      placeholder="External transfer ref"
                      value={refs[p.id] || ''}
                      onChange={(e) => setRefs((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    />
                  </div>
                  <div className="flex-1 min-w-[160px]">
                    <Input
                      placeholder="Evidence note / failure reason"
                      value={notes[p.id] || ''}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    />
                  </div>
                  <PrimaryButton
                    disabled={busy === `mp-paid-${p.id}`}
                    onClick={() =>
                      void act(`mp-paid-${p.id}`, async () => {
                        await apiFetch(`/api/admin/mukando/payouts/${p.id}/confirm-paid`, {
                          method: 'POST',
                          body: JSON.stringify({
                            providerReference: refs[p.id] || '',
                            evidenceNote: notes[p.id] || '',
                          }),
                        });
                        notify(`Payout #${p.id} confirmed paid.`, 'success');
                      })
                    }
                  >
                    Confirm paid
                  </PrimaryButton>
                  <GhostButton
                    compact
                    disabled={busy === `mp-fail-${p.id}`}
                    onClick={() =>
                      void act(`mp-fail-${p.id}`, async () => {
                        await apiFetch(`/api/admin/mukando/payouts/${p.id}/fail`, {
                          method: 'POST',
                          body: JSON.stringify({ reason: notes[p.id] || '' }),
                        });
                        notify(`Payout #${p.id} marked failed.`, 'info');
                      })
                    }
                  >
                    Mark failed
                  </GhostButton>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export const AdminPayoutNumbersPanel: React.FC = () => {
  const { theme: c } = useTheme();
  const { notify } = useAuth();
  const [accounts, setAccounts] = useState<any[]>([]);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<any>('/api/admin/payout-accounts');
      setAccounts(Array.isArray(res?.payoutAccounts) ? res.payoutAccounts : []);
    } catch (err: any) {
      notify(err?.message || 'Could not load payout numbers.', 'error');
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (id: number, decision: 'approve' | 'reject') => {
    setBusy(`${id}-${decision}`);
    try {
      await apiFetch(`/api/admin/payout-accounts/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, note: notes[id] || '' }),
      });
      notify(`Payout number ${decision}d.`, 'success');
      await load();
    } catch (err: any) {
      notify(err?.message || 'Review failed.', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
          Verified payout numbers ({accounts.length})
        </p>
        <GhostButton compact onClick={() => void load()}>
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </GhostButton>
      </div>
      {accounts.length === 0 ? (
        <p className="text-[14px]" style={{ color: c.grey }}>No payout numbers submitted yet.</p>
      ) : (
        accounts.map((a) => (
          <div key={a.id} className="py-3 space-y-2 text-[13px]" style={{ borderBottom: '1px solid var(--border)' }}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: c.text }}>
                User #{a.userId} · {a.method} {a.phoneMasked}
              </span>
              <span style={{ color: a.status === 'verified' ? c.text : c.primary }}>
                {a.status.replace(/_/g, ' ')}
              </span>
            </div>
            {a.pendingPhoneMasked && (
              <p style={{ color: c.grey }}>
                Requested change: {a.pendingMethod} {a.pendingPhoneMasked}
              </p>
            )}
            {(a.status === 'pending_verification' || a.status === 'pending_change') && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-[160px]">
                  <Input
                    placeholder="Verification note"
                    value={notes[a.id] || ''}
                    onChange={(e) => setNotes((p) => ({ ...p, [a.id]: e.target.value }))}
                  />
                </div>
                <PrimaryButton disabled={busy === `${a.id}-approve`} onClick={() => void act(a.id, 'approve')}>
                  Approve
                </PrimaryButton>
                <GhostButton compact disabled={busy === `${a.id}-reject`} onClick={() => void act(a.id, 'reject')}>
                  Reject
                </GhostButton>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
};

export const AdminWalletControlPanel: React.FC = () => {
  const { theme: c } = useTheme();
  const { notify } = useAuth();
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [signoffs, setSignoffs] = useState<any[]>([]);
  const [fees, setFees] = useState<Record<number, string>>({});
  const [refs, setRefs] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [signoffNote, setSignoffNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [wRes, sRes] = await Promise.all([
        apiFetch<any>('/api/admin/withdrawals'),
        apiFetch<any>('/api/admin/wallet/daily-signoffs'),
      ]);
      setWithdrawals(Array.isArray(wRes?.withdrawals) ? wRes.withdrawals : []);
      setSignoffs(Array.isArray(sRes?.signoffs) ? sRes.signoffs : []);
    } catch (err: any) {
      notify(err?.message || 'Could not load wallet controls.', 'error');
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
      await load();
    } catch (err: any) {
      notify(err?.message || 'Action failed.', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* One-time legacy import & daily reconciliation sign-off */}
      <div className="space-y-2 pb-4" style={{ borderBottom: '1px solid var(--border)' }}>
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
          Legacy import & daily reconciliation sign-off
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[180px]">
            <Input
              placeholder="Daily sign-off note"
              value={signoffNote}
              onChange={(e) => setSignoffNote(e.target.value)}
            />
          </div>
          <PrimaryButton
            disabled={busy === 'signoff'}
            onClick={() =>
              void act('signoff', async () => {
                const res = await apiFetch<any>('/api/admin/wallet/daily-signoffs', {
                  method: 'POST',
                  body: JSON.stringify({ note: signoffNote }),
                });
                notify(`Daily sign-off saved (${res?.signoff?.status || 'done'}).`, 'success');
                setSignoffNote('');
              })
            }
          >
            Sign off today
          </PrimaryButton>
          <GhostButton
            compact
            disabled={busy === 'legacy-import'}
            onClick={() =>
              void act('legacy-import', async () => {
                const res = await apiFetch<any>('/api/admin/wallet/legacy-import', {
                  method: 'POST',
                });
                notify(
                  `Legacy import: ${res?.importedVideo ?? 0} video, ${res?.importedTutorial ?? 0} tutorial, ${res?.importedAdjustments ?? 0} opening (${res?.flaggedUsers?.length ?? 0} flagged).`,
                  'info'
                );
              })
            }
          >
            Run legacy import
          </GhostButton>
        </div>

        {signoffs.length > 0 && (
          <div className="pt-2 space-y-1 text-[13px]">
            {signoffs.slice(0, 5).map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2" style={{ color: c.grey }}>
                <span>{s.reconciliationDate} · {s.status}</span>
                <span className="tabular-nums">
                  Avail {money(s.totalAvailableUsd)} · Debt {money(s.totalDebtUsd)} · Var {money(s.legacyVarianceUsd)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Maker-checker withdrawals */}
      <div className="space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
          Withdrawals ({withdrawals.length})
        </p>
        {withdrawals.length === 0 ? (
          <p className="text-[14px]" style={{ color: c.grey }}>No withdrawal requests yet.</p>
        ) : (
          withdrawals.map((w) => (
            <div key={w.id} className="py-3 space-y-2 text-[13px]" style={{ borderBottom: '1px solid var(--border)' }}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold" style={{ color: c.text }}>
                    #{w.id} · User #{w.userId} · {w.method} {w.phone} · {w.status}
                  </p>
                  <p style={{ color: c.grey }}>
                    Gross {money(w.grossAmountUsd ?? w.amountUsd)} · Fee {money(w.feeUsd)} · Net {money(w.netAmountUsd ?? w.amountUsd)} USD · Ref {w.reference}
                  </p>
                </div>
              </div>

              {w.status === 'pending' && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-28">
                    <Input
                      placeholder="Fee USD"
                      value={fees[w.id] ?? String(w.feeUsd || 0)}
                      onChange={(e) => setFees((p) => ({ ...p, [w.id]: e.target.value }))}
                    />
                  </div>
                  <div className="flex-1 min-w-[140px]">
                    <Input
                      placeholder="Note / reject reason"
                      value={notes[w.id] || ''}
                      onChange={(e) => setNotes((p) => ({ ...p, [w.id]: e.target.value }))}
                    />
                  </div>
                  {!w.preparedByUserId ? (
                    <GhostButton
                      compact
                      disabled={busy === `wp-${w.id}`}
                      onClick={() =>
                        void act(`wp-${w.id}`, async () => {
                          await apiFetch(`/api/admin/withdrawals/${w.id}/prepare`, {
                            method: 'POST',
                            body: JSON.stringify({
                              currency: 'USD',
                              transferFeeUsd: Number(fees[w.id] || 0),
                              note: notes[w.id] || '',
                            }),
                          });
                          notify(`Withdrawal #${w.id} prepared.`, 'success');
                        })
                      }
                    >
                      Prepare
                    </GhostButton>
                  ) : (
                    <>
                      <PrimaryButton
                        disabled={busy === `wa-${w.id}`}
                        onClick={() =>
                          void act(`wa-${w.id}`, async () => {
                            await apiFetch(`/api/admin/withdrawals/${w.id}/approve`, {
                              method: 'POST',
                              body: JSON.stringify({ decision: 'approve', reason: notes[w.id] || '' }),
                            });
                            notify(`Withdrawal #${w.id} approved.`, 'success');
                          })
                        }
                      >
                        Approve
                      </PrimaryButton>
                      <GhostButton
                        compact
                        disabled={busy === `wr-${w.id}`}
                        onClick={() =>
                          void act(`wr-${w.id}`, async () => {
                            await apiFetch(`/api/admin/withdrawals/${w.id}/approve`, {
                              method: 'POST',
                              body: JSON.stringify({ decision: 'reject', reason: notes[w.id] || 'Rejected' }),
                            });
                            notify(`Withdrawal #${w.id} rejected & released.`, 'info');
                          })
                        }
                      >
                        Reject
                      </GhostButton>
                    </>
                  )}
                </div>
              )}

              {w.status === 'approved' && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-44">
                    <Input
                      placeholder="External transfer ref"
                      value={refs[w.id] || ''}
                      onChange={(e) => setRefs((p) => ({ ...p, [w.id]: e.target.value }))}
                    />
                  </div>
                  <div className="flex-1 min-w-[160px]">
                    <Input
                      placeholder="Evidence note"
                      value={notes[w.id] || ''}
                      onChange={(e) => setNotes((p) => ({ ...p, [w.id]: e.target.value }))}
                    />
                  </div>
                  <PrimaryButton
                    disabled={busy === `wc-${w.id}`}
                    onClick={() =>
                      void act(`wc-${w.id}`, async () => {
                        await apiFetch(`/api/admin/withdrawals/${w.id}/confirm-paid`, {
                          method: 'POST',
                          body: JSON.stringify({
                            providerReference: refs[w.id] || '',
                            evidenceNote: notes[w.id] || '',
                          }),
                        });
                        notify(`Withdrawal #${w.id} confirmed paid.`, 'success');
                      })
                    }
                  >
                    Confirm paid
                  </PrimaryButton>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
