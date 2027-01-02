import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

test('Step 6 OrderEscrowSheet wires Paynow Express (USD, no PIN), handover codes, escrow, and disputes', () => {
  const src = read('src/components/OrderEscrowSheet.tsx');
  assert.match(src, /\/api\/marketplace\/orders\/\$\{order\.id\}\/escrow/);
  assert.match(src, /\/api\/marketplace\/orders\/\$\{order\.id\}\/payment-attempts/);
  assert.match(src, /\/api\/marketplace\/orders\/\$\{order\.id\}\/pay/);
  assert.match(src, /\/api\/marketplace\/orders\/\$\{order\.id\}\/poll/);
  assert.match(src, /\/api\/marketplace\/orders\/\$\{order\.id\}\/escrow\/issue-code/);
  assert.match(src, /\/api\/marketplace\/orders\/\$\{order\.id\}\/escrow\/confirm/);
  assert.match(src, /\/api\/marketplace\/orders\/\$\{order\.id\}\/dispute/);
  // USD only, never ZiG checkout
  assert.doesNotMatch(src, /'ZiG'|"ZiG"|currency:\s*['"]ZIG/i);
  assert.match(src, /currency:\s*'USD'/);
  // Strictly PIN-free UI
  assert.doesNotMatch(src, /type=["']password["']/i);
  assert.doesNotMatch(src, /name=["']pin["']/i);
  assert.doesNotMatch(src, /placeholder=["'][^"']*pin/i);
  assert.match(src, /Never enter your PIN/i);
  // Zero outer card wrappers
  assert.doesNotMatch(src, /<Card[\s>]/);
});

test('Step 6 AdminOperationsConsole enforces code verification and wires Step 1-5 staff routes', () => {
  const src = read('src/components/AdminOperationsConsole.tsx');
  assert.match(src, /\/api\/marketplace\/orders\/\$\{o\.id\}\/handover\/pickup/);
  assert.match(src, /\/api\/marketplace\/orders\/\$\{o\.id\}\/handover\/delivery/);
  assert.match(src, /\/api\/admin\/payments\/review/);
  assert.match(src, /\/api\/admin\/manual-payments\/\$\{claim\.id\}\/decide/);
  assert.match(src, /\/api\/admin\/orders\/\$\{Number\(manualOrderId\)\}\/manual-payment\/prepare/);
  assert.match(src, /\/api\/admin\/orders\/expire-unpaid/);
  assert.match(src, /\/api\/admin\/disputes/);
  assert.match(src, /\/api\/admin\/disputes\/\$\{d\.id\}\/resolve/);
  assert.match(src, /\/api\/admin\/payouts/);
  assert.match(src, /\/api\/admin\/payouts\/prepare/);
  assert.match(src, /\/api\/admin\/refunds/);
  assert.match(src, /\/api\/admin\/refunds\/prepare/);
  assert.match(src, /\/api\/admin\/escrow\/release-due/);
  assert.match(src, /\/api\/admin\/reconciliation\/marketplace\/run/);
  assert.match(src, /\/api\/admin\/reconciliation\/statement/);
  assert.match(src, /\/api\/admin\/reconciliation\/runs/);
  assert.match(src, /\/api\/admin\/reconciliation\/exceptions/);
  assert.match(src, /\/api\/admin\/audit-events\/verify/);
  assert.match(src, /\/api\/admin\/ledger\/summary/);
  // Never bypass handover codes via PATCH status to picked_up or delivered
  assert.doesNotMatch(src, /status:\s*['"]picked_up['"]/);
  assert.doesNotMatch(src, /status:\s*['"]delivered['"]/);
  // Uses exact backend verification keys
  assert.match(src, /auditReport\.ok/);
  assert.match(src, /auditReport\.checked/);
  assert.match(src, /ledgerSummary\.integrity\?\.ok/);
  assert.match(src, /res\?\.summary\?\.matched/);
  // Zero outer card wrappers and zero PIN inputs
  assert.doesNotMatch(src, /<Card[\s>]/);
  assert.doesNotMatch(src, /type=["']password["']/i);
});

test('Step 6 MarketplaceHubView integrates escrow sheet, operations console, refunds, payouts, and keeps Cart untouched', () => {
  const src = read('src/components/MarketplaceHubView.tsx');
  assert.match(src, /<OrderEscrowSheet/);
  assert.match(src, /<AdminOperationsConsole/);
  assert.match(src, /\/api\/buyer\/refunds/);
  assert.match(src, /\/api\/seller\/payouts/);
  assert.match(src, /awaiting_payment:\s*'Awaiting payment'/);
  assert.match(src, /refund_flagged:\s*'Refund review'/);
  assert.doesNotMatch(src, /handleAdminDispatch/);
  // Cart reference preserved intact
  assert.match(src, /title=\{`Cart \(\$\{cartCount\}\)`\}/);
  assert.match(src, /<span>Subtotal<\/span>/);
  assert.match(src, /Your cart is empty/);
});
