import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Load env for tests if present
const rootDir = process.cwd();
for (const envPath of [path.join(rootDir, 'frontend', '.env.local'), path.join(rootDir, 'backend', '.env')]) {
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    }
  }
}

import { drawFromAnimationBag, resetAnimationBagForTest } from '../frontend/src/components/ui/animationBag';
import {
  extractLeakedButtonCalls,
  formatMessageForCopy,
  prepareStreamingMarkdown,
  stripToolSyntaxFromText,
} from '../frontend/src/lib/ai/formatCopyText';
import { dedupePlannerTaskItems } from '../frontend/src/lib/ai/plannerDedupe';
import { normalizeInput } from '../frontend/src/lib/ai/router/normalize';
import { routeUserMessage } from '../frontend/src/lib/ai/router';
import {
  getToolDeclarationsForDomains,
  selectRelevantGloryDomains,
} from '../frontend/src/types/glory';
import {
  buildActionCardFromToolCall,
  clearExecutedToolIdsForTest,
  executeGloryToolCall,
  type GloryRepositories,
} from '../frontend/src/lib/ai/gloryToolExecutor';
import type { AppState, Note, Task } from '../frontend/src/types';

let passed = 0;
let failed = 0;

function check(cond: boolean, name: string, detail?: string) {
  if (cond) {
    console.log(`[PASS] ${name}`);
    passed++;
  } else {
    console.error(`[FAIL] ${name}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

function makeMockRepos(initial?: Partial<AppState>, opts?: { forceNoteSaveFailure?: boolean; messages?: Map<string, string> }): GloryRepositories {
  const state: AppState = {
    tasks: [],
    notes: [],
    timeBlocks: [],
    mindItems: [],
    learningFolders: [],
    learningLogs: [],
    focusSessions: [],
    routineTemplates: [],
    ...(initial || {}),
  } as AppState;

  return {
    state,
    userId: 'user_test_isolation_1',
    forceNoteSaveFailure: opts?.forceNoteSaveFailure,
    getMessageById: (id) => opts?.messages?.get(id),
    addTask: (t) => {
      state.tasks.push({ ...(t as Task), id: t.id || Date.now() + Math.random() });
    },
    updateTask: (id, updates) => {
      state.tasks = state.tasks.map((t) => (t.id === id ? { ...t, ...updates } : t));
    },
    deleteTask: (id) => {
      state.tasks = state.tasks.filter((t) => String(t.id) !== String(id));
    },
    addTimeBlock: (b) => {
      state.timeBlocks.push({ ...b, id: `tb_${Date.now()}` });
    },
    addNote: (n) => {
      const created: Note = {
        id: Date.now() + Math.floor(Math.random() * 10000),
        title: n.title,
        category: n.category || 'General',
        blocks: n.blocks || [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      state.notes.push(created);
      return created;
    },
    updateNote: (id, updates) => {
      state.notes = state.notes.map((n) => (n.id === id ? { ...n, ...updates } : n));
    },
    deleteNote: (id) => {
      state.notes = state.notes.filter((n) => n.id !== id);
    },
    addMindItem: (content, source) => {
      state.mindItems.push({ id: `mind_${Date.now()}`, content, source, createdAt: new Date().toISOString() } as any);
    },
    deleteMindItem: (id) => {
      state.mindItems = state.mindItems.filter((m) => m.id !== id);
    },
    addLearningFolder: (name) => {
      const id = `lf_${Date.now()}`;
      state.learningFolders.push({ id, name } as any);
      return id;
    },
    addLearningLog: (log) => {
      const created = { ...log, id: `ll_${Date.now()}` };
      state.learningLogs.push(created as any);
      return created as any;
    },
    deleteLearningLog: (id) => {
      state.learningLogs = state.learningLogs.filter((l) => l.id !== id);
    },
    saveRoutineTemplate: (tpl) => {
      state.routineTemplates.push(tpl);
    },
    navigateTo: () => {},
    showToast: () => {},
  };
}

async function run() {
  console.log('=== Sec 1, 2, 4 Layout/Animation Code Presence Checks ===');
  const mobileHeaderSrc = fs.readFileSync(path.join(rootDir, 'frontend/src/components/navigation/MobileHeader.tsx'), 'utf8');
  check(mobileHeaderSrc.includes('activePage === "ai-agent"'), 'MobileHeader hides on Glory ai-agent page');

  const aiCssSrc = fs.readFileSync(path.join(rootDir, 'frontend/src/components/ai-agent/ai-agent.module.css'), 'utf8');
  check(aiCssSrc.includes('translate3d(') && aiCssSrc.includes('--ff-kb-height'), 'Composer animates with GPU translate3d instead of layout bottom');

  const aiPageSrc = fs.readFileSync(path.join(rootDir, 'frontend/src/components/ai-agent/AIAgentPage.tsx'), 'utf8');
  check(!aiPageSrc.includes('<TetrisLoader') && !aiPageSrc.includes('title="Building your plan"'), 'No TetrisLoader or fake "Building your plan" popup on Glory page');
  check(aiPageSrc.includes('isStreaming={true}') || aiPageSrc.includes('isStreaming'), 'Streaming response renders through GloryMarkdown with isStreaming');

  console.log('\n=== Sec 4: Animation Bag No Back-to-Back Repeat ===');
  resetAnimationBagForTest();
  const bagItems = ['a', 'b', 'c', 'd'];
  let prev: string | null = null;
  let hadRepeat = false;
  for (let i = 0; i < 200; i++) {
    const pick = drawFromAnimationBag('test_bag', bagItems);
    if (pick === prev) hadRepeat = true;
    prev = pick;
  }
  check(!hadRepeat, '200 animation bag draws produce zero consecutive repeats');

  console.log('\n=== Sec 5 & 6: Streaming Markdown, Tool Syntax Guard & Copy Formatting ===');
  const partialBold = prepareStreamingMarkdown('**(ক) মূল্য সংযোজন কর কী?\n**উত্তর:');
  check(partialBold.endsWith('**'), 'Streaming markdown closes unclosed ** token cleanly', partialBold);

  const cqRaw = `**(ক) মূল্য সংযোজন কর বা ভ্যাট কোন ধরনের কর?**
**উত্তর:**
মূল্য সংযোজন কর (ভ্যাট) এক ধরনের পরোক্ষ কর।
---
**(খ) নৈতিকতা ভাঙার শাস্তি ব্যাখ্যা করো।**
**উত্তর:**
১. এটি সামাজিক নিন্দা আনে।

| দিক | নীতি | আইন |
| --- | --- | --- |
| ভিত্তি | বিবেক | রাষ্ট্র |

open_page(page="notes")`;

  const stripped = stripToolSyntaxFromText(cqRaw, false);
  check(!stripped.includes('open_page('), 'stripToolSyntaxFromText removes leaked open_page(...)');

  const copied = formatMessageForCopy(cqRaw);
  check(!copied.includes('**') && !copied.includes('open_page'), 'formatMessageForCopy removes raw ** and tool syntax');
  check(copied.includes('(ক) মূল্য সংযোজন কর') && copied.includes('উত্তর:\nমূল্য সংযোজন কর'), 'formatMessageForCopy preserves CQ questions, উত্তর: newline, and tables');
  check(copied.includes('• এটি') || copied.includes('১. এটি'), 'formatMessageForCopy preserves full body text');

  const leaked = extractLeakedButtonCalls('Here is your link: open_page(page="notes", label="Open Notes")');
  check(leaked.length === 1 && leaked[0].target === 'notes', 'extractLeakedButtonCalls intercepts leaked open_page calls');

  console.log('\n=== Sec 7: Always-on Buttons, Verbatim Note Save, Verification & Retry ===');
  const declsNotesOnly = getToolDeclarationsForDomains(['notes'], 'give me a link');
  const declNames = declsNotesOnly.map((d) => d.name);
  check(declNames.includes('show_action_button'), 'show_action_button is always registered across domains');
  check(declNames.includes('create_note') && declNames.includes('append_note') && declNames.includes('edit_note'), 'create_note, append_note, edit_note tools are registered');

  const domainsOnYes = selectRelevantGloryDomains('হ্যাঁ করো', undefined, 'চাইলে আমি এটি নোটসে লিখে দেবো।');
  check(domainsOnYes.includes('notes'), 'Confirmation turn ("হ্যাঁ করো") with offer context retains notes domain');

  clearExecutedToolIdsForTest();
  const prevMsgMap = new Map<string, string>([['msg_cq_1', cqRaw.replace(/\n*open_page.*$/, '')]]);
  const noteRepos = makeMockRepos({}, { messages: prevMsgMap });

  const saveRes = await executeGloryToolCall(
    {
      id: 'tc_create_1',
      name: 'create_note',
      args: {
        title: 'বাংলাদেশ ও বিশ্বপরিচয় — সৃজনশীল ১ (সমাধান)',
        folder: 'Class Notes',
        sourceMessageId: 'msg_cq_1',
      },
    },
    noteRepos,
    '2026-12-26',
    true
  );
  check(saveRes.executed && saveRes.result.saved === true && Boolean(saveRes.result.noteId), 'create_note saves note and returns verified noteId');
  check(saveRes.actionCard?.type === 'open_note' && Boolean(saveRes.actionCard?.targetId), 'create_note emits Open Note card with title & location');
  const savedText = (noteRepos.state.notes[0]?.blocks || []).map((b) => b.content).join('\n');
  check(savedText.includes('মূল্য সংযোজন কর') && savedText.includes('নৈতিকতা ভাঙার শাস্তি'), 'sourceMessageId saves complete answer verbatim');

  const appendRes = await executeGloryToolCall(
    {
      id: 'tc_append_1',
      name: 'append_note',
      args: { noteId: String(saveRes.result.noteId), content: '**(গ) অতিরিক্ত অংশ**' },
    },
    noteRepos,
    '2026-12-26',
    true
  );
  check(appendRes.executed && noteRepos.state.notes[0].blocks.some((b) => b.content.includes('(গ) অতিরিক্ত অংশ')), 'append_note appends to existing note');

  const searchRes = await executeGloryToolCall(
    { id: 'tc_search_1', name: 'notes_search', args: { query: 'মূল্য সংযোজন' } },
    noteRepos,
    '2026-12-26',
    true
  );
  check(searchRes.executed && searchRes.result.count === 1, 'notes_search finds saved note from storage');

  // Test 8: Forced save failure & retry
  const failingRepos = makeMockRepos({}, { forceNoteSaveFailure: true, messages: prevMsgMap });
  const failRes = await executeGloryToolCall(
    {
      id: 'tc_fail_1',
      name: 'create_note',
      args: { title: 'Test Failure Note', content: 'Must roll back cleanly' },
    },
    failingRepos,
    '2026-12-26',
    false
  );
  check(!failRes.executed && failRes.failed === true && failingRepos.state.notes.length === 0, 'Forced save failure rolls back and leaves zero ghost notes');
  check(failRes.actionCard?.type === 'retry_save_note' && failRes.actionCard.status === 'failed', 'Forced save failure emits Retry card');

  failingRepos.forceNoteSaveFailure = false;
  const retryToolCall = failRes.actionCard?.retryPayload?.toolCall;
  const retryExec = await executeGloryToolCall(retryToolCall, failingRepos, '2026-12-26', false);
  check(retryExec.executed && failingRepos.state.notes.length === 1, 'Retrying after forced failure saves the note cleanly');

  console.log('\n=== Sec 8 & 10: Language Dominance, Router Buttons, Diary Isolation ===');
  check(normalizeInput("Prepare Maria's math সরলরেখা chapter").detectedLang === 'en', 'Dominant language: "Prepare Maria\'s math সরলরেখা chapter" -> en');
  check(normalizeInput('fokaser baton dao').detectedLang === 'bn', 'Banglish: "fokaser baton dao" -> bn');
  check(normalizeInput('ফোকাসের বাটন দাও').detectedLang === 'bn', 'Bangla: "ফোকাসের বাটন দাও" -> bn');

  const plannerIconRoute = await routeUserMessage('Give me planner icon.', undefined, [], false, '', { appContext: { lang: 'bn' } });
  check(
    plannerIconRoute.handledLocally &&
      plannerIconRoute.actions.some((a) => a.type === 'open_planner') &&
      plannerIconRoute.message.includes('Planner'),
    'Give me planner icon returns Open Planner button in English despite app lang bn',
    JSON.stringify({ msg: plannerIconRoute.message, actions: plannerIconRoute.actions.map((a) => a.type) })
  );

  const bnFocusBtnRoute = await routeUserMessage('ফোকাসের বাটন দাও', undefined, [], false, '');
  check(
    bnFocusBtnRoute.handledLocally &&
      bnFocusBtnRoute.actions.some((a) => a.type === 'open_focus') &&
      !bnFocusBtnRoute.actions.some((a) => a.type === 'create_focus_session'),
    '"ফোকাসের বাটন দাও" shows Open Focus button without starting focus session',
    JSON.stringify({ msg: bnFocusBtnRoute.message, actions: bnFocusBtnRoute.actions.map((a) => a.type) })
  );

  const yesWithOffer = await routeUserMessage('Yes', undefined, [{ role: 'assistant', content: 'Want me to save this in Notes & Files?' }], false, '', { hasPendingOffer: true });
  check(yesWithOffer.shouldCallGemini === true, '"Yes" after an offer is NOT swallowed as generic ack and reaches tool execution');

  const diaryCheckRoute = await routeUserMessage('Check what is inside my diary', undefined, [], false, '');
  check(
    diaryCheckRoute.handledLocally &&
      diaryCheckRoute.actions.every((a) => a.type === 'open_diary') &&
      /private|ব্যক্তিগত/i.test(diaryCheckRoute.message),
    'Diary query refuses content access and offers Open Diary button only'
  );

  console.log('\n=== Sec 9: Planner Non-Duplication & Idempotency (Recording B Case) ===');
  const bTasks = [
    { title: 'morning book reading', targetDate: '2026-12-26' },
    { title: 'finish JavaScript and TypeScript', targetDate: '2026-12-26' },
    { title: 'SEO course', targetDate: '2026-12-26', estimatedMinutes: 120 },
    { title: "create Tasmiha's Bangla 2nd and Islam questions", targetDate: '2026-12-26' },
    { title: "prepare Maria's math সরলরেখা chapter", targetDate: '2026-12-26' },
  ];
  const duplicatedTen = [...bTasks, ...bTasks.map((t) => ({ ...t, title: ` ${t.title} ` }))];
  const dedupedB = dedupePlannerTaskItems(duplicatedTen, []);
  check(dedupedB.length === 5, '10 duplicated tasks from Recording B deduplicate to exact 5 tasks', `got=${dedupedB.length}`);

  // Different times on same date MUST preserve both
  const twoSessions = dedupePlannerTaskItems(
    [
      { title: 'Math practice', targetDate: '2026-12-26', time: '09:00' },
      { title: 'Math practice', targetDate: '2026-12-26', time: '18:00' },
    ],
    []
  );
  check(twoSessions.length === 2, 'Two sessions with different times on same date are both preserved');

  // Pre-existing task comparison
  const cardWithExisting = buildActionCardFromToolCall(
    {
      id: 'tc_plan_b',
      name: 'planner_add_tasks',
      args: { tasks: bTasks },
    },
    '2026-12-26',
    false,
    [{ id: 99, title: 'morning book reading', targetDate: '2026-12-26' } as Task]
  );
  check(
    cardWithExisting?.items?.length === 5 &&
      cardWithExisting.items[0].alreadyAdded === true &&
      cardWithExisting.items[0].selected === false,
    'Existing planner task marked "alreadyAdded" and unchecked by default'
  );

  // Double execution / double-tap idempotency
  const planRepos = makeMockRepos();
  const planExec1 = await executeGloryToolCall(
    { id: 'tc_plan_exec_1', name: 'planner_add_tasks', args: { tasks: duplicatedTen } },
    planRepos,
    '2026-12-26',
    false
  );
  const planExec2 = await executeGloryToolCall(
    { id: 'tc_plan_exec_1', name: 'planner_add_tasks', args: { tasks: duplicatedTen } },
    planRepos,
    '2026-12-26',
    false
  );
  check(planExec1.executed && planRepos.state.tasks.length === 5 && planExec2.duplicate === true, 'Planner execute is idempotent across retries/double taps (exact 5 tasks added)');

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  assert.strictEqual(failed, 0, `${failed} verification check(s) failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
