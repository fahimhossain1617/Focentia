---
name: code-review
description: >-
  Use this skill when reviewing a diff, pull request, or existing module for
  bugs, logic errors, type safety, error handling, edge cases, maintainability,
  and regression risks.
---

# Code Review

Perform a structured, evidence-based code review without modifying files automatically.

## When to Use
- Reviewing proposed changes, recent commits, or specific files/modules.
- Self-reviewing an implementation before reporting completion.

## Workflow
1. **Inspect the Diff / Target Files:** Read the full changed hunks and surrounding context.
2. **Evaluate Across Dimensions:**
   - **Correctness & Edge Cases:** Null/undefined handling, race conditions, empty states, offline/online transitions.
   - **Type Safety & Maintainability:** Unnecessary `any`, dead code, duplicated logic, overly complex functions.
   - **Error Handling:** Swallowed errors, missing HTTP status checks, unhandled promise rejections.
   - **Architecture & Scope:** Respects local-first flow, dual-backend parity, Capacitor guards, and minimal diff discipline.
   - **Regression Risks:** Impacts on `AppContext`, `AuthContext`, E2EE sync, or `/download` & APK rules.
3. **Report Findings:** Group by severity (`Critical`, `High`, `Medium`, `Low`).

## Finding Format
For each finding include:
- **Severity**
- **Affected File & Location** (file path + symbol/line range)
- **Problem Description**
- **Potential Impact**
- **Recommended Solution**

## Failure Handling & Safety
- Do NOT auto-edit code during a review unless explicitly asked to fix findings.
- Cite only code you directly read.
