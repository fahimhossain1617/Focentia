import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMagneticOffset,
  computeSegmentProgress,
  computeTimelineProgress,
  getLogoSrc,
  resolveTheme,
  shouldShowShaVerify,
} from './landingLogic';
import { content } from './content';

test('defaults theme to light and respects dark', () => {
  assert.equal(resolveTheme(null), 'light');
  assert.equal(resolveTheme('system'), 'light');
  assert.equal(resolveTheme('dark'), 'dark');
});

test('content.ts index 0 provides exact English copy including new install warning', () => {
  assert.equal(content.hero.title[0], 'Put your phone down\nPick your day up');
  assert.equal(content.faq.title[0], 'Frequently Asked Questions');
  assert.equal(content.faq.items.length, 6);
  assert.equal(
    content.download.protect[0],
    'Your phone may ask to scan the app first. Tap Scan app, then install.',
  );
  assert.equal(content.download.protect[0].includes('Play Store'), false);
});

test('computeMagneticOffset stays bounded within 5px pull', () => {
  const rect = { left: 100, top: 100, width: 200, height: 58 };
  const center = computeMagneticOffset(200, 129, rect, 5);
  assert.deepEqual(center, { x: 0, y: 0 });

  const edge = computeMagneticOffset(400, 0, rect, 5);
  assert.equal(edge.x, 5);
  assert.equal(edge.y, -5);
});

test('shouldShowShaVerify hides placeholder SHA-256 and shows real hashes', () => {
  assert.equal(shouldShowShaVerify('PASTE_REAL_SHA256'), false);
  assert.equal(shouldShowShaVerify(''), false);
  assert.equal(shouldShowShaVerify('a1b2c3d4e5f6'), true);
});

test('computeTimelineProgress and computeSegmentProgress fill the two timeline segments smoothly', () => {
  assert.equal(computeTimelineProgress(900, 300, 900), 0);
  const mid = computeTimelineProgress(462, 300, 900);
  assert.ok(mid > 0.45 && mid < 0.55);
  assert.equal(computeTimelineProgress(100, 300, 900), 1);

  assert.equal(computeSegmentProgress(0, 0, 2), 0);
  assert.equal(computeSegmentProgress(0.25, 0, 2), 0.5);
  assert.equal(computeSegmentProgress(0.5, 0, 2), 1);
  assert.equal(computeSegmentProgress(0.5, 1, 2), 0);
  assert.equal(computeSegmentProgress(0.75, 1, 2), 0.5);
  assert.equal(computeSegmentProgress(1, 1, 2), 1);
});

test('getLogoSrc switches cleanly between light navy and dark white logos', () => {
  assert.equal(getLogoSrc('light'), '/logo-navy.png');
  assert.equal(getLogoSrc('dark'), '/logo-white.png');
});
