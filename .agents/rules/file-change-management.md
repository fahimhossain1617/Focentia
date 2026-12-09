---
trigger: always_on
description: Strict scope control, minimal diffs, and file protection rules for all workspace edits.
---

# File Modification & Change Management

1. **Inspect Before Modifying:** Read the target file and its callers before editing. Never assume implementation details from memory.
2. **Minimal, Focused Diffs:** Change only what is required for the requested task. Do not reformat, rename, or refactor unrelated code.
3. **No Silent Scope Expansion:** If an edit requires touching files outside the agreed scope, stop and explain why before proceeding.
4. **Protect Existing Files:** Never delete application files, historical migrations, or configuration files without explicit owner authorization.
5. **Report Unrelated Issues Separately:** If you discover an unrelated bug or tech debt, report it without modifying it.
