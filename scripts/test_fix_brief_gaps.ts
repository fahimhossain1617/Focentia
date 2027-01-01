import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { accountManager, SAVED_ACCOUNT_TTL_MS } from "../frontend/src/services/accountManager";
import {
  buildChatShareSlice,
  decryptAnyShareBundle,
  encryptChatShareBundle,
  isSharedChatBundle,
} from "../frontend/src/lib/ai/chatShare";
import { buildSharePayload } from "../frontend/src/lib/shareLinkCore";
import { validateEmail } from "../frontend/src/lib/auth-flow/validation";

async function run() {
  let behaviorPassed = 0;
  let staticPassed = 0;

  function behaviorCheck(cond: boolean, name: string) {
    assert.ok(cond, name);
    console.log(`[BEHAVIOR PASS] ${name}`);
    behaviorPassed++;
  }

  function staticCheck(cond: boolean, name: string) {
    assert.ok(cond, name);
    console.log(`[STATIC PASS]   ${name}`);
    staticPassed++;
  }

  console.log("=== PART A: REAL BEHAVIOR TESTS ===");

  // 1. Validation behavior
  behaviorCheck(!validateEmail("tusharhossain29566"), "Invalid email rejected");
  behaviorCheck(validateEmail("focentia13@gmail.com"), "Valid email accepted");

  // 2. Saved account 30-day window + clock rollback behavior
  const now = Date.now();
  const under30 = {
    id: "u-a",
    email: "a@example.com",
    displayName: "A",
    authMethod: "email" as const,
    lastUsedAt: new Date(now - 5 * 24 * 60 * 60 * 1000).toISOString(),
    lastLoggedOutAt: new Date(now - 29 * 24 * 60 * 60 * 1000).toISOString(),
  };
  const over30 = {
    id: "u-b",
    email: "b@example.com",
    displayName: "B",
    authMethod: "email" as const,
    lastUsedAt: new Date(now - 40 * 24 * 60 * 60 * 1000).toISOString(),
    lastLoggedOutAt: new Date(now - 31 * 24 * 60 * 60 * 1000).toISOString(),
  };
  const rolledBack = {
    id: "u-c",
    email: "c@example.com",
    displayName: "C",
    authMethod: "email" as const,
    lastUsedAt: new Date(now + 2 * 60 * 60 * 1000).toISOString(),
    lastLoggedOutAt: new Date(now + 2 * 60 * 60 * 1000).toISOString(),
  };
  behaviorCheck(accountManager.isWithinSavedWindow(under30, now) === true, "29d since logout -> within 30d window");
  behaviorCheck(accountManager.isWithinSavedWindow(over30, now) === false, "31d since logout -> expired");
  behaviorCheck(accountManager.isWithinSavedWindow(rolledBack, now) === false, "Clock rolled back -> rejected");
  behaviorCheck(SAVED_ACCOUNT_TTL_MS === 30 * 24 * 60 * 60 * 1000, "Saved account TTL is 30 days");

  // 3. Share Chat slicing + E2EE encryption/decryption without login + single URL payload
  const fullMsgs = [
    { id: "m1", role: "user" as const, content: "Msg 1", timestamp: 1 },
    { id: "m2", role: "assistant" as const, content: "Reply 1", timestamp: 2 },
    { id: "m3", role: "user" as const, content: "Msg 2 (later)", timestamp: 3 },
  ];
  const sliced = buildChatShareSlice(fullMsgs, 1);
  behaviorCheck(sliced.length === 2 && sliced[1].content === "Reply 1", "buildChatShareSlice excludes messages after chosen reply");

  const bundle = {
    v: 1 as const,
    kind: "chat" as const,
    title: "Test Share",
    assistantName: "Figi",
    createdAt: new Date().toISOString(),
    messages: sliced,
  };
  const { encryptedBytes, fragmentKey } = await encryptChatShareBundle(bundle);
  behaviorCheck(encryptedBytes.byteLength > 28 && fragmentKey.length > 10, "encryptChatShareBundle produces AES-GCM payload + key");
  const exactAb = encryptedBytes.buffer.slice(
    encryptedBytes.byteOffset,
    encryptedBytes.byteOffset + encryptedBytes.byteLength
  ) as ArrayBuffer;
  const decrypted = await decryptAnyShareBundle(exactAb, fragmentKey);
  behaviorCheck(
    isSharedChatBundle(decrypted) && decrypted.messages.length === 2 && decrypted.messages[1].content === "Reply 1",
    "decryptAnyShareBundle restores exact sliced chat without login"
  );

  const shareUrl = `https://focentia.vercel.app/s/AbCdEf12345#${fragmentKey}`;
  const payloadEn = buildSharePayload({ kind: "generic", url: shareUrl, lang: "en" });
  const payloadBn = buildSharePayload({ kind: "generic", url: shareUrl, lang: "bn" });
  behaviorCheck(!payloadEn.textOnly.includes("http") && payloadEn.clipboardText.split(shareUrl).length - 1 === 1, "EN share payload has URL once");
  behaviorCheck(!payloadBn.textOnly.includes("http") && payloadBn.clipboardText.split(shareUrl).length - 1 === 1, "BN share payload has URL once");

  console.log("\n=== PART B: STATIC SOURCE-CONTRACT CHECKS ===");

  const routeSrc = fs.readFileSync(path.resolve("frontend/src/app/api/[...path]/route.ts"), "utf8");
  staticCheck(routeSrc.includes("termsAccepted !== true && !termsAcceptedAt"), "Server /api/auth/pre-signup checks termsAccepted");

  const otpSrc = fs.readFileSync(path.resolve("frontend/src/components/auth-flow/VerifyEmailOtp.tsx"), "utf8");
  staticCheck(!otpSrc.includes("otp-verifying-orbit") && otpSrc.includes("GRID_POSITIONS_6"), "OTP uses 6-box 3x2 zip animation with zero dots/spinner");

  const welcomeSrc = fs.readFileSync(path.resolve("frontend/src/components/auth-flow/WelcomeLoginTransition.tsx"), "utf8");
  staticCheck(welcomeSrc.includes("authState?: 'pending' | 'success' | 'error'") && !welcomeSrc.includes("<Spinner") && !welcomeSrc.includes("<Loader2"), "Login animation matches zip with zero spinner");

  const mainAct = fs.readFileSync(path.resolve("frontend/android/app/src/main/java/com/focentia/app/MainActivity.java"), "utf8");
  staticCheck(mainAct.includes("WindowInsetsAnimationCompat") && mainAct.includes("WindowInsetsCompat.Type.ime()"), "MainActivity handles smooth IME insets animation");

  const keystoreSrc = fs.readFileSync(path.resolve("frontend/android/app/src/main/java/com/focentia/app/SavedAccountKeystore.kt"), "utf8");
  staticCheck(keystoreSrc.includes("AndroidKeyStore") && keystoreSrc.includes("prefs.edit().remove(\"acct_$cleanId\").apply()"), "SavedAccountKeystore uses AndroidKeyStore & deletes expired entries");

  const shareDeleteSrc = fs.readFileSync(path.resolve("frontend/src/app/api/study-pages/share/[id]/route.ts"), "utf8");
  staticCheck(shareDeleteSrc.includes("dbDeleteStudyPageShare(shareId, user.id)") && shareDeleteSrc.includes(".remove([deleted.storage_path])"), "Share DELETE enforces owner check and deletes DB row + storage blob");

  const waveSrc = fs.readFileSync(path.resolve("frontend/android/app/src/main/assets/notch_wave.html"), "utf8");
  staticCheck(waveSrc.includes("setState,") && waveSrc.includes("VOICE_ATTACK_SPEED"), "Notch WebGL wave exposes setState and fast attack / slower release");

  const themeSrc = fs.readFileSync(path.resolve("frontend/android/app/src/main/java/com/focentia/app/notch/NotchTheme.kt"), "utf8");
  staticCheck(themeSrc.includes("#FA111827") && themeSrc.includes("#FAFFFFFF"), "Notch expanded panel surface is 98% opaque in Dark and Light");

  console.log(`\nSummary: Behavior=${behaviorPassed} passed | Static=${staticPassed} passed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
