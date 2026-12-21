import assert from "node:assert/strict";
import {
  addLocalDays,
  buildDayRange,
  buildMonthRange,
  buildWeekRange,
  computeDailyPerformanceScore,
  computePerformanceStats,
  computeRelativeFillRatios,
  diffLocalDays,
  formatDurationMinutes,
  mergeTimeIntervals,
  splitFocusSessionByLocalDay,
  subtractTimeIntervals,
  sumIntervalsMs,
} from "../frontend/src/lib/performance";
import {
  computeSocialHabitScore,
  computeSocialHabitScoreForSummary,
  getSocialHabitLevel,
} from "../frontend/src/features/social-time/socialHabitScore";
import type { FocusSession, Task } from "../frontend/src/types";

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

console.log("Running Focentia Home Performance Stats unit tests...");

test("1. Month range handles 28, 29, 30, and 31-day months accurately", () => {
  const feb28 = buildMonthRange("2025-02-15");
  assert.equal(feb28.days.length, 28);
  assert.equal(feb28.startDate, "2025-02-01");
  assert.equal(feb28.endDate, "2025-02-28");
  assert.equal(feb28.weekBuckets.length, 4);

  const feb29 = buildMonthRange("2024-02-10");
  assert.equal(feb29.days.length, 29);
  assert.equal(feb29.endDate, "2024-02-29");
  assert.equal(feb29.weekBuckets.length, 5);
  assert.deepEqual(feb29.weekBuckets[4].days, ["2024-02-29"]);

  const apr30 = buildMonthRange("2026-04-20");
  assert.equal(apr30.days.length, 30);
  assert.equal(apr30.endDate, "2026-04-30");
  assert.equal(apr30.weekBuckets.length, 5);

  const dec31 = buildMonthRange("2026-12-19");
  assert.equal(dec31.days.length, 31);
  assert.equal(dec31.endDate, "2026-12-31");
  assert.equal(dec31.weekBuckets.length, 5);
  assert.deepEqual(dec31.weekBuckets[4].days, ["2026-12-29", "2026-12-30", "2026-12-31"]);
});

test("2. Week range (Sun-Sat) crosses two months cleanly", () => {
  // 2026-12-01 is Tuesday -> Sun 2026-11-29 .. Sat 2026-12-05
  const wk = buildWeekRange("2026-12-01");
  assert.equal(wk.days.length, 7);
  assert.equal(wk.startDate, "2026-11-29");
  assert.equal(wk.endDate, "2026-12-05");
  assert.equal(diffLocalDays(wk.startDate, wk.endDate), 6);
});

test("3. Duration formatting obeys PDF 1 rules (no <1m, 0m, 12m, 1h 05m, no NaN/raw seconds)", () => {
  assert.equal(formatDurationMinutes(0), "0m");
  assert.equal(formatDurationMinutes(-5), "0m");
  assert.equal(formatDurationMinutes(Number.NaN), "0m");
  assert.equal(formatDurationMinutes(Number.POSITIVE_INFINITY), "0m");
  assert.equal(formatDurationMinutes(0.15), "0m");
  assert.equal(formatDurationMinutes(0.8), "1m");
  assert.equal(formatDurationMinutes(12), "12m");
  assert.equal(formatDurationMinutes(65), "1h 05m");
  assert.equal(formatDurationMinutes(312), "5h 12m");
  assert.equal(formatDurationMinutes(65, "bn"), "১ঘ ০৫মি");
  assert.equal(formatDurationMinutes(0, "bn"), "০মি");
  assert.equal(formatDurationMinutes(0.3, "bn"), "০মি");
});

test("4. Overall performance score: empty day = null, normal formula, and unscheduled weight redistribution", () => {
  // Empty day -> null (not 0)
  assert.equal(
    computeDailyPerformanceScore({
      tasksDone: 0,
      tasksScheduled: 0,
      focusMinutes: 0,
      distractionsCount: 0,
    }),
    null
  );

  // Scheduled day: 4/4 tasks (50) + 120/120 focus (40) + 0 distractions (10) = 100
  assert.equal(
    computeDailyPerformanceScore({
      tasksDone: 4,
      tasksScheduled: 4,
      focusMinutes: 120,
      distractionsCount: 0,
    }),
    100
  );

  // Scheduled day: 5/8 tasks (31.25) + 60/120 focus (20) + 2 distractions (6) = 57.25 -> 57
  assert.equal(
    computeDailyPerformanceScore({
      tasksDone: 5,
      tasksScheduled: 8,
      focusMinutes: 60,
      distractionsCount: 2,
    }),
    57
  );

  // Unscheduled day: 0 scheduled, 60/120 focus (0.8 * 0.5 = 0.4 -> 40) + 0 distractions (0.2 * 1 = 20) = 60
  assert.equal(
    computeDailyPerformanceScore({
      tasksDone: 0,
      tasksScheduled: 0,
      focusMinutes: 60,
      distractionsCount: 0,
    }),
    60
  );
});

test("5. Social circles relative fill ratios match Worked Examples A & B and all-zero safely", () => {
  // Worked example A: FB 90m, YT 20m, IG 10m, TT 0m, Messenger 30m
  const exA = computeRelativeFillRatios({
    facebook: 90 * 60_000,
    youtube: 20 * 60_000,
    instagram: 10 * 60_000,
    tiktok: 0,
    messenger: 30 * 60_000,
  });
  assert.equal(exA.facebook, 1);
  assert.ok(Math.abs(exA.youtube - 20 / 90) < 0.001);
  assert.ok(Math.abs(exA.instagram - 10 / 90) < 0.001);
  assert.ok(Math.abs(exA.messenger - 30 / 90) < 0.001);
  assert.equal(exA.tiktok, 0);

  // Worked example B: YT 31m, FB 26m, IG 7m, TT 0m, Messenger 0m
  const exB = computeRelativeFillRatios({
    facebook: 26 * 60_000,
    youtube: 31 * 60_000,
    instagram: 7 * 60_000,
    tiktok: 0,
    messenger: 0,
  });
  assert.equal(exB.youtube, 1);
  assert.ok(Math.abs(exB.facebook - 26 / 31) < 0.001);
  assert.ok(Math.abs(exB.instagram - 7 / 31) < 0.001);
  assert.equal(exB.tiktok, 0);
  assert.equal(exB.messenger, 0);

  // All-zero: no NaN, no division by zero
  const zeros = computeRelativeFillRatios({
    facebook: 0,
    instagram: 0,
    youtube: 0,
    tiktok: 0,
    messenger: 0,
  });
  assert.deepEqual(zeros, { facebook: 0, instagram: 0, youtube: 0, tiktok: 0, messenger: 0 });
});

test("6. Focus session crossing local midnight splits accurately across both days", () => {
  const start = new Date(2026, 11, 18, 23, 30, 0, 0); // Dec 18 23:30 local
  const end = new Date(2026, 11, 19, 0, 30, 0, 0);    // Dec 19 00:30 local
  const session: FocusSession = {
    id: "sess-midnight",
    taskName: "Deep Study",
    category: "Study",
    startedAt: start.toISOString(),
    endedAt: end.toISOString(),
    durationMinutes: 60,
    breakMinutes: 0,
    distractions: [],
    completed: true,
    sessionType: "focus",
  };
  const splits = splitFocusSessionByLocalDay(session);
  assert.equal(splits.length, 2);
  assert.equal(splits[0].date, "2026-12-18");
  assert.ok(Math.abs(splits[0].focusMinutes - 30) < 0.1);
  assert.equal(splits[1].date, "2026-12-19");
  assert.ok(Math.abs(splits[1].focusMinutes - 30) < 0.1);
});

test("7. Tasks missed & late completion + live running focus session in master aggregator", () => {
  const now = new Date(2026, 11, 19, 15, 0, 0, 0).getTime(); // Dec 19, 3:00 PM local
  const tasks: Task[] = [
    {
      id: 1,
      name: "Morning done",
      targetDate: "2026-12-19",
      time: "09:00",
      endTime: "10:00",
      priority: "high",
      estHours: 1,
      estMinutes: 0,
      status: "completed",
      completed: true,
      category: "Study",
      notes: "",
      tier: "now",
      createdAt: "2026-12-19T08:00:00Z",
    },
    {
      id: 2,
      name: "Overdue today",
      targetDate: "2026-12-19",
      time: "11:00",
      endTime: "12:00",
      priority: "medium",
      estHours: 1,
      estMinutes: 0,
      status: "not_started",
      completed: false,
      category: "Study",
      notes: "",
      tier: "now",
      createdAt: "2026-12-19T08:00:00Z",
    },
    {
      id: 3,
      name: "Evening upcoming",
      targetDate: "2026-12-19",
      time: "19:00",
      endTime: "20:00",
      priority: "low",
      estHours: 1,
      estMinutes: 0,
      status: "not_started",
      completed: false,
      category: "Study",
      notes: "",
      tier: "next",
      createdAt: "2026-12-19T08:00:00Z",
    },
  ];

  const stats = computePerformanceStats({
    mode: "today",
    anchorDate: "2026-12-19",
    todayDate: "2026-12-19",
    nowMs: now,
    tasks,
    timeBlocks: [],
    focusSessions: [],
    liveFocus: {
      active: true,
      phase: "focus",
      startedAtMillis: now - 25 * 60_000,
      endsAtMillis: now + 25 * 60_000,
    },
    socialDailyRecords: [],
    blockedDailyRecords: [],
  });

  assert.equal(stats.tasks.total, 3);
  assert.equal(stats.tasks.done, 1);
  assert.equal(stats.tasks.missed, 1); // Only task #2 is past 12:00 at 15:00
  assert.equal(stats.hasLiveFocus, true);
  assert.ok(Math.abs(stats.focusMinutes - 25) < 0.01);
});

test("8. Interval merging and 5-minute temp pass subtraction for blocked time", () => {
  // Overlapping rules: [0..60m] and [30m..120m] -> merged [0..120m] = 120m
  const merged = mergeTimeIntervals([
    [0, 60 * 60_000],
    [30 * 60_000, 120 * 60_000],
  ]);
  assert.equal(sumIntervalsMs(merged), 120 * 60_000);

  // Subtract a 5-minute pass [40m..45m] -> 115m net
  const net = subtractTimeIntervals(merged, [[40 * 60_000, 45 * 60_000]]);
  assert.equal(sumIntervalsMs(net), 115 * 60_000);
});

test("9. Local date addition across DST / year boundaries never drifts", () => {
  assert.equal(addLocalDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addLocalDays("2026-03-08", 1), "2026-03-09"); // US DST spring forward date
  assert.equal(addLocalDays("2026-11-01", 1), "2026-11-02"); // US DST fall back date
  assert.equal(diffLocalDays("2026-03-07", "2026-03-09"), 2);
  assert.equal(buildDayRange("2026-12-19").days.length, 1);
});

test("10. Social habit thresholds (Low, Moderate, High, Extreme) and 7-day daily average", () => {
  assert.equal(getSocialHabitLevel(0), "low");
  assert.equal(getSocialHabitLevel(59.9), "low");
  assert.equal(getSocialHabitLevel(60), "moderate");
  assert.equal(getSocialHabitLevel(149.9), "moderate");
  assert.equal(getSocialHabitLevel(150), "high");
  assert.equal(getSocialHabitLevel(239.9), "high");
  assert.equal(getSocialHabitLevel(240), "extreme");
  assert.equal(getSocialHabitLevel(360), "extreme");

  assert.equal(computeSocialHabitScore(0).score, 0);
  assert.equal(computeSocialHabitScore(60).score, 25);
  assert.equal(computeSocialHabitScore(150).score, 55);
  assert.equal(computeSocialHabitScore(240).score, 82);
  assert.equal(computeSocialHabitScore(360).score, 100);

  // 7-day summary with 7 * 120m = 840m -> daily average 120m -> moderate
  const weekly = computeSocialHabitScoreForSummary({
    range: "7d",
    daysCount: 7,
    totalSocialTimeMs: 840 * 60_000,
    totalOpens: 35,
  });
  assert.equal(weekly.level, "moderate");
  assert.equal(weekly.dailyAverageMinutes, 120);
});

test("11. Weekly Missed vs Pending: only finished past days count as Missed", () => {
  const now = new Date(2026, 11, 16, 12, 0, 0, 0).getTime(); // Wed Dec 16, 2026 noon
  const tasks: Task[] = [
    {
      id: 101,
      name: "Past finished day unfinished",
      targetDate: "2026-12-14", // Monday (finished)
      time: "09:00",
      endTime: "10:00",
      priority: "medium",
      estHours: 1,
      estMinutes: 0,
      status: "not_started",
      completed: false,
      category: "Study",
      notes: "",
      tier: "now",
      createdAt: "2026-12-14T08:00:00Z",
    },
    {
      id: 102,
      name: "Today unfinished",
      targetDate: "2026-12-16", // Wednesday (today, not finished)
      time: "09:00",
      endTime: "10:00",
      priority: "medium",
      estHours: 1,
      estMinutes: 0,
      status: "not_started",
      completed: false,
      category: "Study",
      notes: "",
      tier: "now",
      createdAt: "2026-12-16T08:00:00Z",
    },
    {
      id: 103,
      name: "Future day unfinished",
      targetDate: "2026-12-18", // Friday (future)
      time: "09:00",
      endTime: "10:00",
      priority: "medium",
      estHours: 1,
      estMinutes: 0,
      status: "not_started",
      completed: false,
      category: "Study",
      notes: "",
      tier: "next",
      createdAt: "2026-12-16T08:00:00Z",
    },
  ];

  const stats = computePerformanceStats({
    mode: "weekly",
    anchorDate: "2026-12-16",
    todayDate: "2026-12-16",
    nowMs: now,
    tasks,
    timeBlocks: [],
    focusSessions: [],
    socialDailyRecords: [],
    blockedDailyRecords: [],
  });

  assert.equal(stats.tasks.total, 3);
  assert.equal(stats.tasks.missed, 1); // Only Dec 14 (finished day)
  assert.equal(stats.tasks.total - stats.tasks.done - stats.tasks.missed, 2); // Dec 16 + Dec 18 are pending
});

test("12. Blocked-time per app aggregates accurately across days", () => {
  const stats = computePerformanceStats({
    mode: "weekly",
    anchorDate: "2026-12-16",
    todayDate: "2026-12-16",
    nowMs: new Date(2026, 11, 16, 18, 0, 0, 0).getTime(),
    tasks: [],
    timeBlocks: [],
    focusSessions: [],
    socialDailyRecords: [],
    blockedDailyRecords: [
      {
        date: "2026-12-14",
        deviceId: "test-device",
        apps: {
          "com.facebook.katana": {
            label: "Facebook",
            minutes: 40,
            usedPassMinutes: 5,
          },
          "com.instagram.android": {
            label: "Instagram",
            minutes: 20,
          },
        },
      },
      {
        date: "2026-12-15",
        deviceId: "test-device",
        apps: {
          "com.facebook.katana": {
            label: "Facebook",
            minutes: 30,
          },
        },
      },
    ],
  });

  const fb = stats.blockedApps.find((a) => a.packageName === "com.facebook.katana");
  const ig = stats.blockedApps.find((a) => a.packageName === "com.instagram.android");
  assert.ok(fb && fb.blockedMinutes === 70, "Facebook blockedMinutes should sum to 70");
  assert.ok(fb && fb.usedPassMinutes === 5, "Facebook usedPassMinutes should be 5");
  assert.ok(ig && ig.blockedMinutes === 20, "Instagram blockedMinutes should be 20");
});

console.log(`\nAll ${passed}/${passed} performance stats unit tests passed!`);
