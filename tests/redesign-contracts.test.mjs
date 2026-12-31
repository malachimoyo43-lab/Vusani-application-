import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Welcome screen has full-screen hero, Swipe to Start, Guest/Login/Create Account, and OTP only inside Login', () => {
  const lp = read('src/components/LandingPage.tsx');
  assert.match(lp, /vusani_welcome_mobile_/);
  assert.match(lp, /vusani_welcome_desktop_/);
  assert.match(lp, /Swipe to Start/);
  assert.match(lp, /Continue as Guest/);
  assert.match(lp, /Create Account/);
  assert.match(lp, /Login/);
  // Ensure OTP button is inside the login branch, not inside hero/welcome choice screens
  const heroAndChoices = lp.slice(0, lp.indexOf('// Full-screen Auth views'));
  assert.doesNotMatch(heroAndChoices, /Email Code \(OTP\)/);
  const authBranch = lp.slice(lp.indexOf('// Full-screen Auth views'));
  assert.match(authBranch, /Email Code \(OTP\)/);
});

test('Guest accounts are restricted to Buyer-only navigation and views', () => {
  const dash = read('src/components/DashboardHome.tsx');
  assert.match(dash, /profile\?\.isGuest \? 'buying' : mode/);

  const modeSwitch = read('src/components/ModeSwitch.tsx');
  assert.match(modeSwitch, /if \(isGuest && !onGuestSellingTap\) return null/);
  assert.match(modeSwitch, /var\(--primary\)/);
  assert.match(modeSwitch, /var\(--on-primary\)/);

  const tabBar = read('src/components/GhostTabBar.tsx');
  assert.match(tabBar, /profile\?\.isGuest \? 'buying' : mode/);
  assert.match(tabBar, /layoutId="ghost-tab-active-pill"/);
  assert.match(tabBar, /backdropFilter: 'blur\(26px\) saturate\(190%\)'/);
  assert.match(tabBar, /\{tab\.label\}/);

  const me = read('src/screens/Me.tsx');
  assert.match(me, /const isGuest = Boolean\(profile\?\.isGuest\)/);
  assert.match(me, /!isGuest && \(/);

  const app = read('src/App.tsx');
  assert.match(app, /showSellerHomeBar/);
  assert.match(app, /isGuest \?/);
});

test('Buyer Home displays required greeting, filter chips, featured card, and full-screen Cart/Checkout/Confirmation', () => {
  const bh = read('src/components/BuyerHome.tsx');
  assert.match(bh, /Hello, \{firstName\}/);
  assert.match(bh, /Let&apos;s find your Perfect Deal Today\./);
  assert.match(bh, /\['All', 'Products', 'Services', 'Jobs'\]/);
  assert.match(bh, /Featured/);
  assert.match(bh, /grid-cols-2/);
  assert.match(bh, /<FullScreenSheet/);
  assert.match(bh, /Subtotal/);
  assert.match(bh, /Delivery/);
  assert.match(bh, /Pay with/);
  assert.match(bh, /Ship to/);
  assert.match(bh, /Order placed/);
  assert.match(bh, /Track Order/);
  assert.match(bh, /Continue Shopping/);
});

test('Product/Service detail uses FullScreenSheet, handles services with Book Now, and omits technical jargon', () => {
  const pds = read('src/components/ProductDetailSheet.tsx');
  assert.match(pds, /<FullScreenSheet/);
  assert.match(pds, /isServiceListing\(product\)/);
  assert.match(pds, /Book Now/);
  assert.match(pds, /Add to Cart/);
  assert.match(pds, /Order placed/);
  assert.match(pds, /Track Order/);
  assert.match(pds, /Continue Shopping/);
  assert.doesNotMatch(pds, /idempotency key/i);
});

test('Add Product is a full-screen 5-step wizard with portaled overlay and single photo state', () => {
  const aps = read('src/components/AddProductSheet.tsx');
  assert.match(aps, /<FullScreenSheet/);
  assert.match(aps, /\['Photo', 'Name', 'Price', 'Category', 'Publish'\]/);
  assert.match(aps, /save draft/i);
  assert.match(aps, /vusani_add_product_draft_v1/);
  assert.match(aps, /const hasPhoto = photoUrl\.trim\(\)\.length > 0/);
  assert.match(aps, /loading=\{step === 0 && photoUploading\}/);
  assert.match(aps, /loadingLabel="Uploading\.\.\."/);
  assert.match(aps, /disabled=\{step === 0 && !photoUploading && !hasPhoto\}/);
  assert.match(aps, /finally\s*\{[\s\S]*?setPhotoUploading\(false\)/);
  assert.match(aps, /prevOpenRef/);

  const fsSheet = read('src/components/FullScreenSheet.tsx');
  assert.match(fsSheet, /createPortal\(sheetNode,\s*document\.body\)/);
  assert.match(fsSheet, /data-no-swipe-back="true"/);
  assert.match(fsSheet, /data-no-feature-swipe="true"/);
  assert.match(fsSheet, /relative z-20 shrink-0 w-full border-t pointer-events-auto/);

  const dash = read('src/components/DashboardHome.tsx');
  assert.doesNotMatch(dash, /preserve-3d/);
  assert.doesNotMatch(dash, /perspective:/);
});

test('Hold-to-confirm protects product deletion and Mukando group leaving, with receipt layouts and leave route', () => {
  const hold = read('src/components/HoldToConfirmButton.tsx');
  assert.match(hold, /onPointerDown/);
  assert.match(hold, /onPointerUp/);
  assert.match(hold, /onPointerCancel/);
  assert.match(hold, /cancelHold/);

  const shop = read('src/components/MyShopSellerView.tsx');
  assert.match(shop, /<HoldToConfirmButton/);
  assert.match(shop, /Hold to Delete/);

  const eco = read('src/screens/Ecosystem.tsx');
  assert.match(eco, /label: 'Mukando Group'/);
  assert.match(eco, /label: 'Wallet'/);
  assert.match(eco, /<HoldToConfirmButton/);
  assert.match(eco, /Hold to Leave Group/);
  assert.match(eco, /Payout receipts/);

  const routes = read('src/server/mukandoRoutes.ts');
  assert.match(routes, /\/groups\/:groupId\/leave/);

  const withdraw = read('src/components/Withdraw.tsx');
  assert.match(withdraw, /Withdrawal receipts/);
  assert.match(withdraw, /Ledger receipts/);
});

test('Auth gate and full-screen overlays use solid full-screen pages with zero backdrop blur and ref-counted scroll lock', () => {
  const gate = read('src/components/GuestGateSheet.tsx');
  assert.match(gate, /<FullScreenSheet/);
  assert.doesNotMatch(gate, /<BottomSheet/);
  assert.match(gate, /aria-label="Back to Marketplace"/);
  assert.match(gate, /aria-label="Close"/);
  assert.doesNotMatch(gate, /backdrop-blur/);
  assert.doesNotMatch(gate, /bg-black\/[4-6]0/);

  const fsSheet = read('src/components/FullScreenSheet.tsx');
  assert.match(fsSheet, /activeFullScreenScrollLocks/);
  assert.match(fsSheet, /document\.body\.style\.overflow = ''/);
  assert.match(fsSheet, /document\.documentElement\.style\.overflow = ''/);
  assert.match(fsSheet, /if \(!open\) return null;/);
  assert.doesNotMatch(fsSheet, /backdrop-blur/);
  assert.doesNotMatch(fsSheet, /bg-black\/[4-6]0/);

  const lp = read('src/components/LandingPage.tsx');
  assert.doesNotMatch(lp, /backdrop-blur/);
  assert.doesNotMatch(lp, /backdropFilter:\s*'blur/);
  assert.doesNotMatch(lp, /bg-black\/5[05]|bg-black\/60/);

  const ds = read('src/components/DesignSystem.tsx');
  assert.doesNotMatch(ds, /backdrop-blur/);
});

test('Dark mode uses canonical CSS variables, sets data-theme on html, defaults to light, and never traps background on cream', () => {
  const css = read('src/index.css');
  assert.match(css, /\[data-theme="dark"\]/);
  assert.match(css, /--bg:\s*#F7F5EE/);
  assert.match(css, /--card:\s*#FFFFFF/);
  assert.match(css, /--text:\s*#141A12/);
  assert.match(css, /--muted:\s*#6B7267/);
  assert.match(css, /--border:\s*#E3E0D5/);
  assert.match(css, /--bg:\s*#0E120E/);
  assert.match(css, /--card:\s*#1A201A/);
  assert.match(css, /--text:\s*#F2F4EE/);
  assert.match(css, /--muted:\s*#9AA398/);
  assert.match(css, /--border:\s*#2A322A/);
  assert.match(css, /--accent:\s*#A8D81A/);
  // Specificity trap that forced light cream bg in dark mode must stay removed
  assert.doesNotMatch(css, /:root\s+\.bg-\\\[\\\#F7F7F0\\\]/);
  assert.doesNotMatch(css, /html\[data-vusani-theme="forest"\]\s+\.bg-\\\[\\\#F7F7F0\\\]/);

  const settings = read('src/lib/settings.ts');
  assert.match(settings, /appearanceMode:\s*'light'/);
  assert.match(settings, /root\.setAttribute\('data-theme',\s*isDark \? 'dark' : 'light'\)/);
  assert.match(settings, /localStorage\.setItem\('theme'/);

  const main = read('src/main.tsx');
  assert.match(main, /applyAppearanceToDocument\(bootDark\)/);

  const app = read('src/App.tsx');
  assert.match(app, /backgroundColor:\s*'var\(--bg\)'/);
  assert.match(app, /color:\s*'var\(--text\)'/);

  const ds = read('src/components/DesignSystem.tsx');
  assert.match(ds, /cardBg:\s*'var\(--card\)'/);
  assert.match(ds, /cardBorder:\s*'var\(--border\)'/);

  const tabBar = read('src/components/GhostTabBar.tsx');
  assert.match(tabBar, /var\(--card\)/);
  assert.match(tabBar, /var\(--border\)/);

  const gfx = read('src/components/GraphicsLayout.tsx');
  assert.doesNotMatch(gfx, /dark:bg-\[#F7F7F0\]/);

  // Guard against bare `main` receiving opaque cream bg (which hid white text on LandingPage hero)
  assert.doesNotMatch(css, /body,\s*#root,\s*main,/);
  assert.match(css, /html\[data-vusani-theme="ocean"\]\s*\{[\s\S]*?--primary:\s*#0369A1/);
  assert.match(css, /html\[data-vusani-theme="amber"\]\s*\{[\s\S]*?--primary:\s*#B45309/);
  assert.match(css, /html\[data-vusani-theme="purple"\]\s*\{[\s\S]*?--primary:\s*#6D28D9/);
  assert.match(settings, /root\.setProperty\('--primary',\s*resolved\.primaryColor\)/);
  assert.match(settings, /root\.setProperty\('--accent',\s*resolved\.accentColor\)/);

  const lp = read('src/components/LandingPage.tsx');
  assert.match(lp, /bg-transparent text-white/);
  assert.match(lp, /Rise\. Work\. Build\./);
  assert.match(lp, /Privacy Policy/);
});

test('First-time spotlight tour has exact 4 steps, localStorage gate, 4s auto-advance, theme colors, and safe skip', () => {
  const tour = read('src/components/FirstTimeTour.tsx');
  assert.match(tour, /TOUR_DONE_KEY = 'vusani_tutorial_done'/);
  assert.match(tour, /AUTO_ADVANCE_MS = 4000/);
  assert.match(tour, /Switch here between Buyer mode and Seller mode\./);
  assert.match(tour, /Buy and sell products here in the Marketplace\./);
  assert.match(tour, /Find jobs or post work here\./);
  assert.match(tour, /Your profile, settings and account are here\./);
  assert.match(tour, />\s*Skip\s*</);
  assert.match(tour, /isLast \? 'Done' : 'Next'/);
  assert.match(tour, /var\(--card\)/);
  assert.match(tour, /var\(--text\)/);
  assert.match(tour, /var\(--primary\)/);
  assert.match(tour, /var\(--on-primary\)/);
  assert.doesNotMatch(tour, /text-white|#FFFFFF|#fff\b/i);

  const app = read('src/App.tsx');
  assert.match(app, /<FirstTimeTour active=\{Boolean\(profile\) && isHome\} \/>/);

  const modeSwitch = read('src/components/ModeSwitch.tsx');
  assert.match(modeSwitch, /data-tour="mode-switch"/);

  const ghostTab = read('src/components/GhostTabBar.tsx');
  assert.match(ghostTab, /data-tour=\{tab\.id\}/);
});
