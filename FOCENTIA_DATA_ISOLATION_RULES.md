# Focentia Data Isolation Rules

Every developer and every AI coding agent must read this file before changing anything that stores, reads, sends, caches or displays user data. These rules apply to all current and future features. If a task conflicts with a rule, stop and ask the owner.

## 1. Core promise
One user's data is never visible to, synced to, or usable by another user. This covers chats, chat titles, AI memory and context, planner, routines, notes, diary, My Mind, time logs, focus sessions, files, PDFs, voice recordings and transcripts, reminders, notifications, settings and blocker lists.

The only exception is content the owner explicitly shares through a sharing feature, limited to the people and the items chosen.

## 2. Who owns data
- Every record has exactly one owner id. No record may exist without one.
- Logged-in owner: the authenticated user id from Supabase Auth.
- Guest owner: a random, unique id generated per installation. Never a fixed value such as "guest", "anonymous", null or an empty string.
- If the owner is not known yet (auth still loading), do not read, write or sync.

## 3. Guest mode
- Guest data stays on that device only. It is never stored on the server and never synced.
- AI and voice requests may pass through the server to produce a reply, but the server must not save or cache guest content under any shared key.
- Two devices in guest mode can never see each other's data.

## 4. Guest to account (claiming)
- On login or sign-up, the guest data on that device moves to that account: owner id changes, record ids stay, no duplicates.
- It moves exactly once. After a successful move, nothing is left in the guest space.
- A second account on the same device never receives it.
- If the move is interrupted, it resumes only for the same account.
- After logout, a new guest session starts empty with a new guest id.

## 5. Logout and account switching
- Before the next user sees anything, clear all in-memory state: React context, chat list, open chat, drafts, search results, AI context.
- Stop timers, listeners, streams, recordings and sync jobs. Ignore late replies belonging to the previous user.
- Cancel the previous user's scheduled notifications and remove their push subscription from this device.
- The previous user's local data may stay on the device, encrypted and unreadable to others. Unsynced changes are kept and uploaded only when that same user logs in again.

## 6. Local storage
- Every Dexie table, query and write is filtered by owner id. No "get all" without an owner filter.
- localStorage, sessionStorage, Cache Storage, service worker caches, files and Android native stores use owner-scoped keys, or are cleared on logout.
- The legacy database focusforge_local_db must be checked: unowned old records must never appear for more than one user.
- Each user has separate encryption keys. Keys are cleared from memory on logout.

## 7. Sync
- Each sync_queue item stores its owner id. It is pushed only when the authenticated user matches that owner.
- Pull returns only the authenticated user's records, and sync cursors are stored per user.

## 8. Server and database
- The server takes the user id only from a verified token. Never from the request body, query string or headers set by the client.
- Every query is scoped by that user id, including by-id reads, updates and deletes.
- RLS is enabled on every user table. Do not assume RLS protects queries made through pg.Pool or a service role key: check which database role is used and filter by user id in code as well.
- No global variables or shared caches holding user content. Cache keys include the user id.
- Storage buckets and file links are private and owner-checked.
- Both backends (Next.js routes and Express) and Supabase functions follow the same rules.
- Logs never contain chat text, notes, diary content, tokens or keys.
- Admin and supervisor screens must not show private content unless the owner of the app has approved it in writing and the user has been told.

## 9. Required tests before any release touching data
1. Guest creates data, logs in as A: data appears in A, once.
2. A logs out: nothing of A is visible as guest.
3. B logs in on the same device: B sees nothing of A or of the claimed guest data, locally or on the server.
4. A logs in again: all of A's data is back.
5. Two different devices in guest mode see nothing of each other.
6. A creates data offline, logs out, B logs in and goes online: nothing of A is uploaded to B.
7. Using B's token, request A's record ids on every API route: all are refused.
8. Switch accounts while an AI reply is streaming: the reply never appears for the new user.

## 10. Checklist for every new feature
- What is the owner id of each new record, key, file and cache entry?
- What happens to it for a guest, at login, at logout and at account switch?
- Does the server verify ownership?
- Which test in section 9 covers it?
