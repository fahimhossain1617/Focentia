import assert from "node:assert/strict";
import {
  evaluatePasswordRules,
  getFirstPasswordRuleError,
  isServerPasswordError,
} from "../frontend/src/lib/auth-flow/passwordRules.ts";
import {
  buildChatShareSlice,
  decryptAnyShareBundle,
  encryptChatShareBundle,
  isSharedChatBundle,
} from "../frontend/src/lib/ai/chatShare.ts";
import { formatMessageForCopy } from "../frontend/src/lib/ai/formatCopyText.ts";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

console.log("Running Fix Brief Unit Tests...");

// 1. Password rules tests (#5)
test("password rules reject empty and short passwords", () => {
  const r = evaluatePasswordRules("Ab1!", "Ab1!");
  assert.equal(r.minLength, false);
  assert.equal(r.allValid, false);
  assert.ok(getFirstPasswordRuleError("Ab1!", "Ab1!"));
});

test("password rules require uppercase, lowercase, number, and symbol", () => {
  assert.equal(evaluatePasswordRules("abcdefgh1!", "abcdefgh1!").hasUppercase, false);
  assert.equal(evaluatePasswordRules("ABCDEFGH1!", "ABCDEFGH1!").hasLowercase, false);
  assert.equal(evaluatePasswordRules("Abcdefgh!", "Abcdefgh!").hasNumber, false);
  assert.equal(evaluatePasswordRules("Abcdefgh1", "Abcdefgh1").hasSymbol, false);
  assert.equal(evaluatePasswordRules("Abcdefgh1", "Abcdefgh1").allValid, false);
});

test("password rules require confirm match and revert when mismatch", () => {
  const ok = evaluatePasswordRules("Focentia1!", "Focentia1!");
  assert.equal(ok.allValid, true);
  assert.equal(getFirstPasswordRuleError("Focentia1!", "Focentia1!"), null);

  const mismatch = evaluatePasswordRules("Focentia1!", "Focentia1?");
  assert.equal(mismatch.allPasswordRulesMet, true);
  assert.equal(mismatch.passwordsMatch, false);
  assert.equal(mismatch.allValid, false);
});

test("isServerPasswordError identifies Supabase password policy errors", () => {
  assert.equal(
    isServerPasswordError("Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz"),
    true
  );
  assert.equal(isServerPasswordError("Incorrect verification code."), false);
});

// 2. Chat share range tests (#13)
const sampleMessages = [
  { role: "user", content: "Q1", timestamp: "2026-12-31T10:00:00Z", secretUserId: "u1" },
  { role: "assistant", content: "A1", timestamp: "2026-12-31T10:00:05Z", secretEmail: "a@b.com" },
  { role: "user", content: "Q2", timestamp: "2026-12-31T10:01:00Z" },
  { role: "assistant", content: "A2", timestamp: "2026-12-31T10:01:05Z" },
  { role: "user", content: "Q3", timestamp: "2026-12-31T10:02:00Z" },
  { role: "assistant", content: "A3", timestamp: "2026-12-31T10:02:05Z" },
];

test("share from reply 1 includes only exchange 1 and strips private fields", () => {
  const slice = buildChatShareSlice(sampleMessages, 1);
  assert.equal(slice.length, 2);
  assert.deepEqual(
    slice.map((m) => m.content),
    ["Q1", "A1"]
  );
  assert.equal("secretUserId" in slice[0], false);
  assert.equal("secretEmail" in slice[1], false);
});

test("share from reply 2 includes exchanges 1 and 2, nothing after", () => {
  const slice = buildChatShareSlice(sampleMessages, 3);
  assert.equal(slice.length, 4);
  assert.deepEqual(
    slice.map((m) => m.content),
    ["Q1", "A1", "Q2", "A2"]
  );
});

async function runAll() {
test("share slice handles invalid indices safely", () => {
  assert.deepEqual(buildChatShareSlice(sampleMessages, -1), []);
  assert.deepEqual(buildChatShareSlice([], 0), []);
});

// 2b. E2EE encrypt/decrypt roundtrip test (#13)
{
  const slice = buildChatShareSlice(sampleMessages, 3);
  const { encryptedBytes, fragmentKey } = await encryptChatShareBundle({
    v: 1,
    kind: "chat",
    title: "Test Chat",
    assistantName: "Figi",
    createdAt: "2026-12-31T10:02:00Z",
    messages: slice,
  });
  const decrypted = await decryptAnyShareBundle(encryptedBytes, fragmentKey);
  assert.equal(isSharedChatBundle(decrypted), true);
  if (isSharedChatBundle(decrypted)) {
    assert.equal(decrypted.assistantName, "Figi");
    assert.equal(decrypted.messages.length, 4);
    assert.equal(decrypted.messages[3].content, "A2");
  }
  await assert.rejects(() => decryptAnyShareBundle(encryptedBytes, "invalid_key_123"));
  passed += 1;
  console.log("  PASS: E2EE chat share encrypt/decrypt roundtrip and wrong-key rejection");
}

// 3. Diagram copy cleaning tests (#12)
test("formatMessageForCopy converts diagram JSON to readable plain lines and keeps real code", () => {
  const md = [
    "Here is how it works:",
    "```diagram",
    JSON.stringify({
      layout: "roadmap",
      title: "Study Plan",
      nodes: [
        { id: "n1", label: "Plan", subtitle: "Set goals", order: 1 },
        { id: "n2", label: "Focus", subtitle: "25m timer", order: 2 },
      ],
    }),
    "```",
    "```js",
    "const x = 1;",
    "```",
  ].join("\n");

  const copied = formatMessageForCopy(md);
  assert.equal(copied.includes('"layout"'), false);
  assert.equal(copied.includes("{"), false);
  assert.equal(copied.includes("Study Plan"), true);
  assert.equal(copied.includes("1. Plan — Set goals"), true);
  assert.equal(copied.includes("2. Focus — 25m timer"), true);
  assert.equal(copied.includes("const x = 1;"), true);
});

console.log(`All ${passed} Fix Brief unit tests passed.`);
}
void runAll();
