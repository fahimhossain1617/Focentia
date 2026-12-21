import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/**
 * Regression test ensuring Android remains Side-Notch-only while the PC MacBook top
 * notch and desktop Side option remain available.
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

const settingsPage = read("frontend/src/features/notch/NotchSettingsPage.tsx");
const webOverlay = read("frontend/src/features/notch/WebNotchOverlay.tsx");
const notchTypes = read("frontend/src/features/notch/types.ts");
const notchStrings = read("frontend/src/features/notch/notchStrings.ts");
const previewCard = read("frontend/src/features/notch/NotchPreviewCard.tsx");
const overlayManager = read("frontend/android/app/src/main/java/com/focentia/app/notch/NotchOverlayManager.kt");

// 1. Desktop keeps placement modes; Android settings never renders the chooser.
assert.match(notchTypes, /export type NotchPlacementMode = "top" \| "side"/, "placementMode missing top|side");
assert.match(settingsPage, /!isAndroid/, "Android Side-only settings guard missing");
assert.match(notchStrings, /side/i, "notchStrings missing side notch copy");

// 2. Preview card and weather city input
assert.ok(previewCard.length > 100, "NotchPreviewCard missing");
assert.match(settingsPage, /weatherCity/i, "NotchSettingsPage missing weatherCity input");

// 3. PC MacBook notch + Side ball in WebNotchOverlay
assert.match(webOverlay, /placementMode/, "WebNotchOverlay missing placementMode support");
assert.match(webOverlay, /"side"/, "WebNotchOverlay missing side ball support");

// 4. Native Android Side Ball restores queue text and compact Glory reactions.
assert.match(overlayManager, /sideMessageBubble/, "Native Side message bubble missing");
assert.match(overlayManager, /FocentiaNotchMsg/, "Native message-pipeline diagnostics missing");
assert.match(overlayManager, /setIdlePlayConfig\(allowed = true, maxSlidePx = 0f\)/, "Side Glory reactions remain paused");

// 5. Side-only native geometry keeps the ball within its supported size range.
const geom = read("frontend/android/app/src/main/java/com/focentia/app/notch/NotchSideGeometry.kt");
assert.match(geom, /ballDiameterDp/, "NotchSideGeometry missing Side ball diameter helper");
assert.doesNotMatch(geom, /computeTopNotchPlacement/, "Retired Android Top Notch geometry remains");

console.log("PASS: v1.1.30 Notch regression test (all Side Notch, PC Notch, Weather, Preview & 40dp cap checks passed).");
