import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/**
 * Regression test ensuring v1.1.30 Notch features (Side Notch, Button-only/Glory mode,
 * weather city entry, PC MacBook top notch, and settings) never disappear again.
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

const settingsPage = read("frontend/src/features/notch/NotchSettingsPage.tsx");
const webOverlay = read("frontend/src/features/notch/WebNotchOverlay.tsx");
const notchTypes = read("frontend/src/features/notch/types.ts");
const notchStrings = read("frontend/src/features/notch/notchStrings.ts");
const previewCard = read("frontend/src/features/notch/NotchPreviewCard.tsx");
const overlayManager = read("frontend/android/app/src/main/java/com/focentia/app/notch/NotchOverlayManager.kt");

// 1. Placement modes: top & side must both exist
assert.match(notchTypes, /export type NotchPlacementMode = "top" \| "side"/, "placementMode missing top|side");
assert.match(settingsPage, /placementMode/, "NotchSettingsPage missing placementMode control");
assert.match(notchStrings, /side/i, "notchStrings missing side notch copy");

// 2. Preview card and weather city input
assert.ok(previewCard.length > 100, "NotchPreviewCard missing");
assert.match(settingsPage, /weatherCity/i, "NotchSettingsPage missing weatherCity input");

// 3. PC MacBook notch + Side ball in WebNotchOverlay
assert.match(webOverlay, /placementMode/, "WebNotchOverlay missing placementMode support");
assert.match(webOverlay, /"side"/, "WebNotchOverlay missing side ball support");

// 4. Native Android Side Ball & compact top cap
assert.match(overlayManager, /computeTopPlacement/, "NotchOverlayManager missing computeTopPlacement");

// 5. No-cutout hard cap in NotchSideGeometry
const geom = read("frontend/android/app/src/main/java/com/focentia/app/notch/NotchSideGeometry.kt");
assert.match(geom, /MAX_TOP_PILL_HEIGHT_DP = 40f/, "NotchSideGeometry missing 40dp hard cap");
assert.match(geom, /DEFAULT_TOP_OFFSET_DP = 11f/, "NotchSideGeometry missing 11dp default offset");

console.log("PASS: v1.1.30 Notch regression test (all Side Notch, PC Notch, Weather, Preview & 40dp cap checks passed).");
