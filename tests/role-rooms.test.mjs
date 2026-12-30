import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyRole,
  getRoleRooms,
  HIDE_TO_ROOM,
  isRoomActive,
  resetRoleRooms,
  ROOMS_STORAGE_KEY,
  setRoomActive,
  toggleRoom,
} from '../src/lib/rooms.ts';

const read = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

function withMockLocalStorage(fn) {
  const store = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };
  try {
    fn(store);
  } finally {
    globalThis.window = prevWindow;
  }
}

test('applyRole hides HIDE_TO_ROOM and sets exact Buyer/Seller bottom, dashboard, and Mukando tabs', () => {
  withMockLocalStorage(() => {
    const expectedHideToRoom = [
      'business_studios',
      'reel_factory',
      'documents',
      'academy',
      'finance',
      'idea_lab',
      'business_plan',
      'pricing',
      'credits',
      'price_checker',
      'loan_helper',
      'mentors',
      'emergency_fund',
      'planner',
    ];
    assert.deepEqual(HIDE_TO_ROOM, expectedHideToRoom);

    const buyer = applyRole('buyer');
    for (const room of expectedHideToRoom) {
      assert.equal(buyer.hidden.includes(room), true, `buyer should hide ${room}`);
    }
    assert.equal(buyer.hidden.includes('reels'), true);
    assert.equal(buyer.hidden.includes('ai_partner'), false);
    assert.deepEqual(buyer.bottom, ['marketplace', 'mukando', 'jobs', 'me']);
    assert.deepEqual(buyer.mukandoTabs, ['mukando_group', 'wallet']);

    const seller = applyRole('seller');
    for (const room of expectedHideToRoom) {
      assert.equal(seller.hidden.includes(room), true, `seller should hide ${room}`);
    }
    assert.equal(seller.hidden.includes('ai_partner'), true);
    assert.equal(seller.hidden.includes('call_vusani'), true);
    assert.equal(seller.hidden.includes('reels'), false);
    assert.deepEqual(seller.bottom, ['home', 'my_shop', 'mukando', 'me']);
    assert.deepEqual(seller.dashboard, ['my_shop', 'mukando', 'price_calculator', 'me']);
    assert.deepEqual(seller.mukandoTabs, ['mukando_group', 'wallet']);

    assert.equal(getRoleRooms('buyer').length, expectedHideToRoom.length + 1);
    assert.equal(getRoleRooms('seller').length, expectedHideToRoom.length + 2);
  });
});

test('Rooms activate and hide per role without deleting features', () => {
  withMockLocalStorage((store) => {
    assert.equal(isRoomActive('credits', 'buyer'), false);
    assert.equal(isRoomActive('credits', 'seller'), false);
    assert.equal(isRoomActive('planner', 'seller'), false);
    assert.equal(isRoomActive('reels', 'buyer'), false);

    setRoomActive('credits', true, 'buyer');
    assert.equal(isRoomActive('credits', 'buyer'), true);
    assert.equal(isRoomActive('credits', 'seller'), false);
    assert.equal(store.has(ROOMS_STORAGE_KEY), true);

    const nextAi = toggleRoom('ai_partner', 'seller');
    assert.equal(nextAi, true);
    assert.equal(isRoomActive('ai_partner', 'seller'), true);

    resetRoleRooms('buyer');
    assert.equal(isRoomActive('credits', 'buyer'), false);
    assert.equal(isRoomActive('ai_partner', 'seller'), true);

    resetRoleRooms();
    assert.equal(isRoomActive('ai_partner', 'seller'), false);
  });
});

test('UI components wire bottom bars, Seller dashboard, Studio/Planner RoomGates, Mukando tabs, and Me > Rooms', () => {
  const tabBar = read('src/components/GhostTabBar.tsx');
  assert.match(tabBar, /id: 'marketplace'/);
  assert.match(tabBar, /id: 'mukando'/);
  assert.match(tabBar, /id: 'jobs'/);
  assert.match(tabBar, /id: 'me'/);
  assert.match(tabBar, /id: 'home', path: '\/'/);
  assert.match(tabBar, /id: 'my_shop', path: '\/market'/);

  const app = read('src/App.tsx');
  assert.match(app, /<RoomGate room="ai_partner">/);
  assert.match(app, /<RoomGate room="call_vusani">/);
  assert.match(app, /<RoomGate room="reels">/);
  assert.match(app, /<RoomGate room="planner">/);
  assert.match(app, /<StudiosRouteGate initialTool=\{subTool\} \/>/);
  assert.match(app, /priceCalculatorOnly=/);

  const sellerHome = read('src/components/SellerHome.tsx');
  assert.match(sellerHome, /id: 'my-shop'[\s\S]*?dashboardCore: true/);
  assert.match(sellerHome, /id: 'mukando'[\s\S]*?dashboardCore: true/);
  assert.match(sellerHome, /id: 'price-calc'[\s\S]*?dashboardCore: true/);
  assert.match(sellerHome, /id: 'me'[\s\S]*?dashboardCore: true/);

  const eco = read('src/screens/Ecosystem.tsx');
  assert.match(eco, /credits: 'credits'/);
  assert.match(eco, /emergency: 'emergency_fund'/);
  assert.match(eco, /prices: 'price_checker'/);
  assert.match(eco, /loan: 'loan_helper'/);
  assert.match(eco, /mentors: 'mentors'/);
  assert.match(eco, /<ToolChips items=\{visibleChips\}/);

  const tools = read('src/components/BusinessToolsView.tsx');
  assert.match(tools, /priceCalculatorOnly/);
  assert.match(tools, /<FinanceTool calculatorOnly \/>/);

  const me = read('src/screens/Me.tsx');
  assert.match(me, />\s*Rooms\s*</);
  assert.match(me, /Activate/);
  assert.match(me, /isRoomActive\('business_studios'\)/);
  assert.match(me, /isRoomActive\('credits'\)/);
  assert.match(me, /isRoomActive\('planner'\)/);
});
