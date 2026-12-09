# AI Engineering Workflow Guide — Focentia

This guide defines how Antigravity operates in this repository using `AGENTS.md`, `.agents/rules/`, `.agents/skills/`, and `.agent/`.

---

## 1. 8-Step Execution Protocol

1. **Understand:** Identify what must change, what must stay unchanged, and what is out of scope.
2. **Inspect:** Read target files, callers, and relevant `.agent/` docs before assuming behavior.
3. **Plan:** Define affected files, dependencies, risks, and verification commands (use `implementation-planning` for multi-file tasks).
4. **Validate Plan:** Confirm architectural fit, security boundaries, and minimal diff.
5. **Implement:** Make focused, minimal edits; reuse existing helpers; avoid unrelated refactoring.
6. **Verify:** Run `tsc --noEmit`, builds, tests, and feature checks (use `testing-qa`).
7. **Review:** Self-review for bugs, regressions, security issues, and scope creep (use `code-review`).
8. **Report:** Deliver an evidence-based completion report using `VERIFIED`, `IMPLEMENTED — NOT VERIFIED`, `PARTIAL`, `BROKEN`, or `BLOCKED`.

---

## 2. Progressive Disclosure & Token Optimization

- **Always-on context is kept minimal:** `AGENTS.md` + 3 essential rules (`project-architecture.md`, `file-change-management.md`, `application-security.md`).
- **Path-scoped rules (`glob`):** `frontend-ui.md`, `backend-api.md`, and `database-integrity.md` load only when touching matching files.
- **On-demand rules (`model_decision`):** `coding-standards.md`, `testing-qa.md`, `performance.md`, and `documentation.md` load only when relevant.
- **Specialized Skills (`.agents/skills/`):** Only their `name` and `description` are in context; full `SKILL.md` instructions load on demand.

---

## 3. Standard Artifacts for Significant Tasks

For major features or architectural changes, produce concise artifacts (via Antigravity's native Plan/Review artifacts or `docs/engineering/` when persistent):
- **Implementation Plan:** Objective, affected files, steps, dependencies, risks, acceptance criteria.
- **Change Summary:** Files changed, purpose, key decisions.
- **Verification Report:** Exact commands run, pass/fail output, `NOT VERIFIED` gaps.
- **Risk Assessment:** Security, regression, performance, data integrity, deployment risks.

---

## 4. Available Specialized Skills

| Skill | Purpose |
| :--- | :--- |
| `project-analysis` | Map module structure, data flow, and risks before editing |
| `implementation-planning` | Design scoped, risk-aware implementation plans |
| `code-review` | Review diffs/modules for bugs, types, and regressions |
| `security-audit` | Audit auth, `user_id` isolation, secrets, headers, and APK permissions |
| `debugging` | Trace execution and isolate root causes before minimal fixes |
| `testing-qa` | Run typechecks, builds, test scripts, and regression checks |
| `frontend-ui-review` | Review responsive UI, CSS tokens, a11y, and `bn`/`en` parity |
| `database-api-review` | Review SQL queries, migrations, Dexie stores, and API contracts |
| `performance-analysis` | Identify real render, network, bundle, or query bottlenecks |
| `release-readiness` | Verify `APK_DISTRIBUTION_RULES.md`, version sync, secrets, and builds |
