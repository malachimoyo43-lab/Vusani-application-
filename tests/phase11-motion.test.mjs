import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(p, 'utf8');

test('Phase 11 CSS defines exact motion tokens, GPU-only utilities, and reduced-motion override', () => {
  const css = read('src/index.css');
  assert.match(css, /--motion-fast:\s*120ms/);
  assert.match(css, /--motion-normal:\s*220ms/);
  assert.match(css, /--motion-slow:\s*360ms/);
  assert.match(css, /--motion-menu:\s*180ms/);
  assert.match(css, /--motion-spring-release:\s*160ms/);
  assert.match(css, /--motion-shake:\s*240ms/);
  assert.match(css, /--motion-ease-out:\s*cubic-bezier\(0\.22,\s*1,\s*0\.36,\s*1\)/);
  assert.match(css, /--motion-ease-in-out:\s*cubic-bezier\(0\.65,\s*0,\s*0\.35,\s*1\)/);
  assert.match(css, /\.motion-press/);
  assert.match(css, /scale\(0\.97\)/);
  assert.match(css, /\.motion-stagger-item/);
  assert.match(css, /min\(var\(--stagger-index,\s*0\),\s*7\)\s*\*\s*30ms/);
  assert.match(css, /\.motion-error-shake/);
  assert.match(css, /translate3d\(-4px,\s*0,\s*0\)/);
  assert.match(css, /\.motion-success-tick/);
  assert.match(css, /\.motion-progress-linear/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});

test('motion.ts exports aligned tokens, noBounceSheet, and stagger helper capped at 8', async () => {
  const mod = await import('../src/lib/motion.ts');
  assert.equal(mod.MOTION.fastMs, 120);
  assert.equal(mod.MOTION.normalMs, 220);
  assert.equal(mod.MOTION.slowMs, 360);
  assert.equal(mod.MOTION.menuMs, 180);
  assert.equal(mod.MOTION.pressReleaseMs, 160);
  assert.equal(mod.MOTION.shakeMs, 240);
  assert.equal(mod.MOTION.staggerStepMs, 30);
  assert.equal(mod.MOTION.staggerMaxItems, 8);
  assert.equal(mod.MOTION.pressedScale, 0.97);
  assert.deepEqual(mod.MOTION.easing, [0.22, 1, 0.36, 1]);
  assert.deepEqual(mod.MOTION.easeInOut, [0.65, 0, 0.35, 1]);
  assert.equal(mod.getStaggerStyle(0)['--stagger-index'], 0);
  assert.equal(mod.getStaggerStyle(7)['--stagger-index'], 7);
  assert.equal(mod.getStaggerStyle(8), undefined);
});

test('DesignSystem, CleanUI, and ProductDetailSheet enforce Fitts law, 4px shake, noBounce money sheet, and tick draw', () => {
  const ds = read('src/components/DesignSystem.tsx');
  const clean = read('src/components/CleanUI.tsx');
  const pds = read('src/components/ProductDetailSheet.tsx');
  const panel = read('src/components/IOSPanel.tsx');

  assert.match(ds, /min-h-\[52px\]/);
  assert.match(ds, /\[0,\s*-4,\s*4,\s*-4,\s*4,\s*-2,\s*0\]/);
  assert.match(ds, /noBounce\?:\s*boolean/);
  assert.match(ds, /motion-success-tick/);
  assert.match(ds, /motion-success-ring/);
  assert.match(clean, /min-h-\[52px\]/);
  assert.match(clean, /motion-press/);
  assert.match(pds, /title=\{orderDone \? 'Order Confirmed' : 'Checkout & Delivery'\}\s+layer="modal"\s+noBounce/);
  assert.match(panel, /transformOrigin:\s*tapOrigin/);
  assert.match(panel, /scale:\s*0\.96/);
  assert.match(panel, /MOTION\.menu/);
});

test('SlideToNextFeature is wired into App.tsx with safe guards and UniversalUploader uses transform progress + post-confirm tick', () => {
  const app = read('src/App.tsx');
  const slide = read('src/components/SlideToNextFeature.tsx');
  const uploader = read('src/components/UniversalUploader.tsx');

  assert.match(app, /<SlideToNextFeature/);
  assert.match(slide, /data-no-feature-swipe/);
  assert.match(slide, /overflowX/);
  assert.match(slide, /translate3d\(/);
  assert.match(slide, /usePrefersReducedMotion/);
  assert.match(uploader, /scaleX\(/);
  assert.match(uploader, /motion-progress-linear/);
  assert.match(uploader, /uploadedUrl && !busy/);
  assert.match(uploader, /motion-success-tick/);
});
