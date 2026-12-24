/**
 * Automated Verification Test Suite for FOCENTIA_DATA_ISOLATION_RULES.md
 *
 * Explicitly separates:
 * - PART A: Real Runtime Behavior Tests (two test users A & B + Guest)
 * - PART B: Static Source-Contract Checks (verifying server/SQL guards in source)
 */

import fs from "fs";
import path from "path";
import Module from "module";

// Resolve Next.js `@/` alias to compiled `frontend/src/` when running under Node
const origResolveFilename = (Module as any)._resolveFilename;
(Module as any)._resolveFilename = function (request: string, parent: any, isMain: boolean, options: any) {
  if (request.startsWith("@/")) {
    const mapped = path.resolve(__dirname, "../frontend/src", request.slice(2));
    return origResolveFilename.call(this, mapped, parent, isMain, options);
  }
  return origResolveFilename.call(this, request, parent, isMain, options);
};

class StorageMock {
  private store: Record<string, string> = {};
  getItem(key: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.store, key) ? this.store[key] : null;
  }
  setItem(key: string, value: string): void {
    this.store[key] = String(value);
  }
  removeItem(key: string): void {
    delete this.store[key];
  }
  clear(): void {
    this.store = {};
  }
}

const mockStorage = new StorageMock();
const mockSessionStorage = new StorageMock();
(global as any).window = { localStorage: mockStorage, sessionStorage: mockSessionStorage };
(global as any).localStorage = mockStorage;
(global as any).sessionStorage = mockSessionStorage;

import { getOrCreateGuestId, isGuestOwnerId, resolveOwnerId, rotateGuestId } from "../frontend/src/lib/guestId";
import { db } from "../frontend/src/lib/db";
import { roadmapService } from "../frontend/src/services/roadmapService";
import { accountManager } from "../frontend/src/services/accountManager";
import {
  clearExecutedToolIdsCache,
  hasExecutedToolId,
  markToolIdExecuted,
} from "../frontend/src/lib/ai/gloryToolExecutor";

let behaviorPassed = 0;
let behaviorFailed = 0;
let staticPassed = 0;
let staticFailed = 0;

function assertBehavior(condition: boolean, name: string, detail?: string) {
  if (condition) {
    behaviorPassed++;
    console.log(`  [BEHAVIOR PASS] ${name}`);
  } else {
    behaviorFailed++;
    console.error(`  [BEHAVIOR FAIL] ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function assertStatic(condition: boolean, name: string, detail?: string) {
  if (condition) {
    staticPassed++;
    console.log(`  [STATIC PASS]   ${name}`);
  } else {
    staticFailed++;
    console.error(`  [STATIC FAIL]   ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function run() {
  console.log("=== PART A: REAL BEHAVIOR TESTS (User A, User B, Guest) ===");

  const USER_A = "11111111-1111-4111-8111-111111111111";
  const USER_B = "22222222-2222-4222-8222-222222222222";

  // 1. Guest ID generation & uniqueness (Rule 2 & Section 9.5)
  mockStorage.clear();
  const guestDevice1 = getOrCreateGuestId();
  assertBehavior(
    guestDevice1.startsWith("guest_") && guestDevice1.length > 15 && guestDevice1 !== "guest" && guestDevice1 !== "anonymous",
    "Rule 2: Guest ID is random & unique (never 'guest')",
    `got ${guestDevice1}`
  );
  assertBehavior(
    isGuestOwnerId("guest") && isGuestOwnerId(guestDevice1) && !isGuestOwnerId(USER_A),
    "Rule 2: isGuestOwnerId classifies guest vs authenticated UUID"
  );

  mockStorage.clear();
  const guestDevice2 = getOrCreateGuestId();
  assertBehavior(
    guestDevice2 !== guestDevice1,
    "Section 9.5: Two guest devices get distinct guest IDs",
    `${guestDevice1} vs ${guestDevice2}`
  );

  // 2. Logout rotates guest ID (Rule 4 & Section 9.2)
  const guestAfterLogout = rotateGuestId();
  assertBehavior(
    guestAfterLogout !== guestDevice2 && guestAfterLogout.startsWith("guest_"),
    "Section 9.2: Logout rotates to a brand-new guest ID"
  );

  // 3. Dexie composite key & sync_queue key isolation (Rules 2, 6, 7)
  const keyA = db.makeLocalKey(USER_A, "task-1");
  const keyB = db.makeLocalKey(USER_B, "task-1");
  const keyGuest = db.makeLocalKey(null, "task-1");
  assertBehavior(
    keyA !== keyB && keyA !== keyGuest && keyB !== keyGuest && !keyGuest.startsWith("guest::"),
    "Rule 6: Same record ID produces distinct owner-scoped Dexie keys for A, B, and Guest",
    `${keyA} | ${keyB} | ${keyGuest}`
  );

  const sqA = db.makeSyncQueueKey(USER_A, "tasks", "task-1");
  const sqB = db.makeSyncQueueKey(USER_B, "tasks", "task-1");
  assertBehavior(
    sqA.startsWith(`${USER_A}::`) && sqB.startsWith(`${USER_B}::`) && sqA !== sqB,
    "Rule 7: sync_queue keys are owner-prefixed for A and B"
  );
  assertBehavior(
    resolveOwnerId(null) !== "guest" && resolveOwnerId("") !== "guest",
    "Rule 2: resolveOwnerId never returns 'guest'"
  );

  // 4. Legacy unowned roadmap key hidden from A & B; A's roadmap isolated from B & Guest (Rules 6, 9.2-9.4)
  mockStorage.clear();
  mockStorage.setItem(
    "focusforge_saved_roadmaps_v1",
    JSON.stringify([{ id: "legacy-1", title: "Legacy Unowned", topic: "Old" }])
  );
  assertBehavior(
    roadmapService.getSavedRoadmaps(USER_A).length === 0,
    "Rule 6: User A does not see unowned legacy roadmap"
  );
  assertBehavior(
    roadmapService.getSavedRoadmaps(USER_B).length === 0,
    "Rule 6: User B does not see unowned legacy roadmap"
  );

  roadmapService.saveRoadmap(
    {
      id: "rm-a-1",
      title: "User A Plan",
      topic: "Physics",
      milestones: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as any,
    USER_A
  );
  assertBehavior(roadmapService.getSavedRoadmaps(USER_A).length === 1, "Section 9.4: User A sees own roadmap");
  assertBehavior(roadmapService.getSavedRoadmaps(USER_B).length === 0, "Section 9.3: User B sees 0 of A's roadmaps");
  assertBehavior(roadmapService.getSavedRoadmaps(null).length === 0, "Section 9.2: Guest sees 0 of A's roadmaps");

  // 5. Glory tool execution cache cleared on logout/switch (Rule 5)
  markToolIdExecuted("tool-exec-user-a-1");
  assertBehavior(hasExecutedToolId("tool-exec-user-a-1"), "Tool execution ID recorded for User A");
  clearExecutedToolIdsCache();
  assertBehavior(!hasExecutedToolId("tool-exec-user-a-1"), "Rule 5: Tool execution cache cleared on logout/switch");

  // 6. Account manager guest permanently disabled after login (Rule 4)
  mockStorage.clear();
  assertBehavior(!accountManager.isGuestModePermanentlyDisabled(), "Guest mode active before first login");
  accountManager.setGuestModePermanentlyDisabled();
  assertBehavior(accountManager.isGuestModePermanentlyDisabled(), "Guest mode permanently disabled after login");

  console.log("\n=== PART B: STATIC SOURCE-CONTRACT CHECKS ===");
  const root = process.cwd();
  const routeTs = fs.readFileSync(path.join(root, "frontend/src/app/api/[...path]/route.ts"), "utf8");
  assertStatic(!routeTs.includes("body.userId"), "Section 8: Next.js route never trusts body.userId");
  assertStatic(!routeTs.includes("request.headers.get('x-user-id')"), "Section 8: Next.js route never trusts x-user-id");
  assertStatic(!routeTs.includes("ephemeral_"), "Risk B: Next.js route does not use per-request ephemeral_ rate-limit key");

  const backendAiChat = fs.readFileSync(path.join(root, "backend/src/services/aiChatService.ts"), "utf8");
  assertStatic(!backendAiChat.includes("OR user_id IS NULL"), "Section 8: Express aiChatService never uses OR user_id IS NULL");

  const backendDb = fs.readFileSync(path.join(root, "backend/src/services/db.ts"), "utf8");
  assertStatic(backendDb.includes("WHERE focus_sessions.user_id = $2"), "Section 8: backend dbUpsertFocusSession checks user_id");

  const frontendDb = fs.readFileSync(path.join(root, "frontend/src/lib/server/db.ts"), "utf8");
  assertStatic(frontendDb.includes("WHERE focus_sessions.user_id = $2"), "Section 8: frontend dbUpsertFocusSession checks user_id");

  const edgePush = fs.readFileSync(path.join(root, "supabase/functions/send-push/index.ts"), "utf8");
  assertStatic(edgePush.includes("supabase.auth.getUser(token)"), "Section 8: send-push Edge Function verifies caller token");

  console.log(
    `\nSummary: Behavior=${behaviorPassed} passed/${behaviorFailed} failed | Static=${staticPassed} passed/${staticFailed} failed`
  );
  if (behaviorFailed > 0 || staticFailed > 0) process.exit(1);
}

run();
