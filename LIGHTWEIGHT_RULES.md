# LIGHTWEIGHT_RULES.md — Focentia APK Size & Battery Protection Rules

**Status:** Mandatory permanent rulebook. Read with `PROJECT_RULES.md` and `APK_DISTRIBUTION_RULES.md` before every change that can affect APK contents or background work.

## Baseline (measured 2026-12-14 & 2026-12-15)

- Previous baseline (`Focentia-1.1.12.apk`): `11,306,149` bytes (`10.78 MiB`)
- Previous `standard` APK (`Focentia-1.1.16.apk`): `11,456,311` bytes (`10.93 MiB`)
- Previous APK (`Focentia-1.1.17.apk`, retired Accessibility reels build): `11,469,357` bytes (`10.94 MiB`)
- Previous single signed APK (`Focentia-1.1.18.apk`, Social Time — zero Accessibility): `11,478,329` bytes (`10.95 MiB`)
- Current single signed APK (`frontend/public/downloads/Focentia-1.1.19.apk`, Notch behavior refinement + Glory smooth idle life — zero Accessibility): `11,505,650` bytes (`10.97 MiB`, `+27,321` bytes / `+0.02 MiB` vs `1.1.18`; pure Kotlin/Canvas vector animations, zero added dependencies or media assets, well below the 1 MiB threshold)
- **No Accessibility service in any build. Social Time uses Usage Access and overlay only.**
- Social Time battery rules: zero extra polling loops, zero wake locks, zero extra foreground service; reuses existing Distraction Blocker / Notch screen-on lifecycle and reconciles `UsageEvents` strictly while the screen is interactive.
- Previous size: `66,040,328` bytes (`62.98 MiB`); the 2026-12-14 WebP conversion saved `54,734,179` bytes (`52.20 MiB`, `82.88%`) in the final signed APK.
- Largest known bundled group: `assets/public/splash-frames/` — 240 high-quality WebP files, `2,818,620` compressed bytes (`2.69 MiB`).
- Battery baseline: **NOT MEASURED** — no Android device connected during measurement (`adb devices` returned empty). Do not invent battery, CPU, wake-lock, or background-runtime numbers.

## Mandatory rules for every future update

1. Measure the signed release APK size before and after the change. Record the exact bytes and the APK-analysis category totals.
2. Explain every APK-size increase. If the signed APK increases by more than `1 MiB` (`1,048,576` bytes), stop and obtain explicit owner approval before release or push.
3. Do not add a dependency, large asset, font, media file, native library, or duplicate resource without documenting why it is necessary and its measured APK impact.
4. Do not add or widen a background service, polling loop, wake lock, alarm, WebSocket, microphone capture, overlay, notification worker, or continuous animation unless a core feature truly requires it.
5. Every background mechanism must start only while its feature is active, pause or stop when it is not needed (including screen-off where feature reliability permits), and release callbacks, wake locks, receivers, timers, and resources on teardown.
6. Focus timer, distraction blocker, reminders, notifications, voice input, offline storage, sync, and updates must remain accurate and reliable. Use timestamp/alarm-based correctness where applicable; do not trade correctness for a speculative battery reduction.
7. Never remove, degrade, redesign, or break an existing feature, screen, offline capability, or visual behavior for size or battery work. If an optimization could change behavior, explain the trade-off and obtain owner approval first.
8. Before release, inspect the final APK for bundled source maps, APKs, legacy/demo files, duplicates, unnecessary assets, native libraries, DEX size, and web assets. Only remove files or libraries after proving they are unused.
9. Verify every optimization with a signed release build, targeted automated checks, and practical feature checks. When a device is available, compare `adb dumpsys batterystats`, `cpuinfo`, active services, alarms, and wake locks before and after under the same test scenario.
