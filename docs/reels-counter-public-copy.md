# Reels Counter & App Usage Time — Staged Public Copy (English & Bangladeshi Bangla)

> **DO NOT PUBLISH YET (Owner Rule — Conflict 4):**  
> Per `docs/reels-counter.md`, do **NOT** add any Reels Counter text to the public landing page (`/`), `/download`, or `/privacy` until Reels Counter actually ships in a public APK. This file holds the approved, ready-to-publish English and natural Bangladeshi Bangla copy for when that release happens.

---

## 1. Privacy Policy Section

### English Version

#### Reels Counter & Social Media Usage Time (Android App Only)
When you choose to enable **App Usage Time** or **Reels Counter** in **Settings → Reels Counter**, Focentia processes everything locally on your Android device first:

- **How Reels/Shorts are detected:** Reels Counter detects Reels/Shorts strictly from Android scroll and window metadata events for supported social media apps.
- **What is never read or sent:** Focentia **never** reads screen text, video titles, captions, usernames, messages, comments, or view hierarchies, and **never** takes screenshots or records your screen. No video, screenshot, or screen content is ever captured or sent to any server.
- **How App Usage Time works:** App Usage Time uses Android Usage Access (`UsageStatsManager`) to calculate daily foreground durations for social media apps. It operates independently of the Distraction Blocker.
- **Where your data is stored:**
  - All counts and usage durations are stored locally on your device first.
  - **Guest mode:** Everything stays on your device.
  - **Logged-in accounts:** Only daily totals (date, device ID, platform Reels count, estimated Reels watch time, total app time, and other social media time) sync through Focentia's end-to-end encrypted (AES-256-GCM) sync pipeline so your devices stay in sync. Raw scroll events and individual swipe timestamps are never synced or uploaded in plaintext.
- **Estimated watch time:** Reels watch duration is an estimate based on active swipe sessions (capped at 45 seconds of idle time). The first video before any swipe and single videos watched longer than 45 seconds without swiping may not be included.
- **Your control:** Both features are off by default. You can turn them off anytime in **Settings → Reels Counter** (which stops recording immediately; Android system permissions themselves can be revoked anytime in Android System Settings), and you can permanently delete all local and synced Reels Counter data with one tap.

---

### Bangladeshi Bangla Version (স্বাভাবিক বাংলাদেশি বাংলা)

#### রিলস কাউন্টার ও সোশ্যাল মিডিয়া ব্যবহারের সময় (শুধুমাত্র অ্যান্ড্রয়েড অ্যাপে)
আপনি নিজে **Settings → Reels Counter** থেকে **App Usage Time** বা **Reels Counter** চালু করলে, সব হিসাব প্রথমে আপনার অ্যান্ড্রয়েড ফোনের ভেতরেই সম্পন্ন হয়:

- **Reels/Shorts কীভাবে শনাক্ত হয়:** রিলস কাউন্টার শুধুমাত্র সাপোর্টেড সোশ্যাল মিডিয়া অ্যাপগুলোর স্ক্রল ও উইন্ডো পরিবর্তনের মেটাডাটা ইভেন্ট থেকে Reels/Shorts হিসাব করে।
- **কী কখনোই পড়া বা পাঠানো হয় না:** Focentia কখনোই আপনার স্ক্রিনের লেখা, ভিডিওর ক্যাপশন, ইউজারনেম, মেসেজ, কমেন্ট বা ভিউ-ট্রি পড়ে না এবং কখনোই স্ক্রিনশট বা স্ক্রিন রেকর্ড করে না। কোনো ভিডিও, স্ক্রিনশট বা স্ক্রিনের কোনো কনটেন্ট কোনো সার্ভারে পাঠানো হয় না।
- **App Usage Time কীভাবে কাজ করে:** অ্যান্ড্রয়েডের Usage Access (`UsageStatsManager`) ব্যবহার করে প্রতিদিন সোশ্যাল মিডিয়া অ্যাপে কাটানো মোট সময় হিসাব করা হয়। এটি Distraction Blocker-এর থেকে সম্পূর্ণ আলাদা।
- **আপনার ডেটা কোথায় সংরক্ষিত থাকে:**
  - সব হিসাব প্রথমে আপনার ফোনেই সেভ থাকে।
  - **Guest মোড:** সব ডেটা শুধুমাত্র আপনার ফোনেই থাকে।
  - **লগ-ইন করা অ্যাকাউন্ট:** শুধুমাত্র দৈনিক মোট হিসাব (তারিখ, ডিভাইস আইডি, প্রতিটি প্ল্যাটফর্মের Reels সংখ্যা, আনুমানিক Reels সময়, মোট অ্যাপ সময় ও অন্যান্য সোশ্যাল মিডিয়া সময়) Focentia-র এন্ড-টু-এন্ড এনক্রিপ্টেড (AES-256-GCM) সিঙ্ক দিয়ে সিঙ্ক হয়, যেন একাধিক ফোনের হিসাব একসাথে দেখা যায়। কোনো র-স্ক্রল ইভেন্ট বা প্রতিটি সোয়াইপের সময় কখনোই আপলোড বা প্লেইনটেক্সটে পাঠানো হয় না।
- **আনুমানিক সময় (Estimated):** Reels দেখার সময় একটি আনুমানিক হিসাব। প্রথম ভিডিও (সোয়াইপ করার আগে) এবং ৪৫ সেকেন্ডের বেশি সময় ধরে সোয়াইপ ছাড়া দেখা ভিডিও এই হিসাবে বাদ পড়তে পারে।
- **সম্পূর্ণ নিয়ন্ত্রণ আপনার হাতে:** দুটি ফিচারই ডিফল্টভাবে বন্ধ থাকে। আপনি যেকোনো সময় **Settings → Reels Counter** থেকে ফিচার বন্ধ করতে পারবেন (যাতে সাথে সাথেই রেকর্ডিং বন্ধ হবে; আর অ্যান্ড্রয়েড পারমিশন নিজে বন্ধ করতে ফোনের System Settings ব্যবহার করতে হবে) এবং এক ট্যাপেই ফোনের ও সিঙ্ক হওয়া সব Reels Counter ডেটা স্থায়ীভাবে মুছে ফেলতে পারবেন।

---

## 2. Landing Page Section

### English Version

**Headline:** Know Where Your Scroll Time Goes — Privately  
**Subheadline:** See how many Reels you watched and how much time went into social media each day, right inside the Focentia Android app.

- **Reels & Daily Social Time at a Glance:** View today's and the last 7 days' per-platform Reels count, estimated Reels watch time, and total social media app usage.
- **Scroll Events Only — Zero Screen Reading:** Reels are detected strictly from scroll metadata events on your device. Focentia never reads your screen content, captions, comments, or messages, and never takes screenshots.
- **Device-First, Encrypted Sync for Accounts:** Everything is saved on your phone first. If you sign in, only daily totals sync end-to-end encrypted across your devices — never raw activity logs.
- **Always Your Choice:** Off by default, easy to disable anytime, and one-tap data deletion whenever you want a fresh start.

---

### Bangladeshi Bangla Version (স্বাভাবিক বাংলাদেশি বাংলা)

**শিরোনাম:** আপনার স্ক্রল করার সময় কোথায় যাচ্ছে, জানুন নিজের নিয়ন্ত্রণে  
**উপ-শিরোনাম:** প্রতিদিন কতটি Reels দেখলেন এবং সোশ্যাল মিডিয়ায় মোট কত সময় কাটালেন—সব দেখুন সরাসরি Focentia Android অ্যাপে।

- **এক নজরে আজকের ও গত ৭ দিনের হিসাব:** প্রতিটি প্ল্যাটফর্ম অনুযায়ী Reels সংখ্যা, আনুমানিক দেখার সময় এবং মোট সোশ্যাল মিডিয়া ব্যবহারের সময় দেখুন।
- **শুধু স্ক্রল ইভেন্ট — স্ক্রিনের কোনো কনটেন্ট পড়া হয় না:** আপনার ফোনেই শুধু স্ক্রল মেটাডাটা থেকে Reels শনাক্ত হয়। স্ক্রিনের লেখা, ভিডিও, ক্যাপশন, কমেন্ট বা স্ক্রিনশট কখনো পড়া বা পাঠানো হয় না।
- **ফোনে আগে সেভ, লগ-ইন থাকলে এনক্রিপ্টেড সিঙ্ক:** সব ডেটা প্রথমে আপনার ফোনেই থাকে। লগ-ইন করা থাকলে শুধুমাত্র দৈনিক মোট হিসাব এন্ড-টু-এন্ড এনক্রিপ্টেড হয়ে সিঙ্ক হয়।
- **পুরো নিয়ন্ত্রণ আপনার:** ডিফল্টভাবে বন্ধ থাকে, যেকোনো সময় বন্ধ করতে পারবেন এবং চাইলে এক ক্লিকেই সব ডেটা মুছে ফেলতে পারবেন।
