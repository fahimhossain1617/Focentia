# Focentia Notch, Voice, Screen Share ও Composer যাচাইকরণ রিপোর্ট (Bangla)

এই রিপোর্টে Android Emulator (`emulator-5554` / `Focentia_API35`) এবং লোকাল প্রোডাকশন ওয়েব সার্ভার (`http://localhost:3000`)–এ চালানো সব লাইভ টেস্ট, ফিক্স, লগ ও আসল স্ক্রিনশট/ভিডিও প্রমাণ সংযুক্ত করা হয়েছে। যেসব অংশ এমুলেটর বা গেস্ট লিমিটের কারণে বাস্তবে পূর্ণভাবে চালানো যায়নি, সেগুলো সৎভাবে `NOT TESTED` বা `PARTIAL` হিসেবে চিহ্নিত করা হয়েছে।

---

## ১. STEP 1 — তিনটি প্রাথমিক সংশোধন ও যাচাই

1. **Thinking / Loader আইকন পুনর্ব্যবহার (`NotchLatticeLoaderView.kt`):**
   - ইন-অ্যাপ লোডার ফাইলগুলো চিহ্নিত করে হুবহু ব্যবহার করা হয়েছে:
     - `frontend/src/components/ui/ThoughtLine.jsx`
     - `frontend/src/components/ui/LatticeLoader.jsx`
     - `frontend/src/components/ui/LatticeLoader.css`
   - ৫টি প্যাটার্ন (`orbit`, `ripple`, `spiral`, `snake`, `arrow`), ৪০০০ms শাফেল, `unitMs`/`scale`/`loop`, এবং রঙ (`#8AAEE0`, `#4A6C9B`, `#223A5E`, `#3A67B0`, `#EF4444`) হুবহু ম্যাচ করা হয়েছে।
   - পুরনো ৩×৩ ফিক্সড প্যাটার্ন (`#F5C396`) **শুধুমাত্র `"Creating"`** স্টেটের জন্য রাখা হয়েছে, কারণ `LatticeLoader.jsx`-এ `"Creating"` স্টেটের কোনো আইকন নেই।

2. **Wave ফাইল তুলনা (`wave_diff.txt`):**
   - মূল `Focentia_Wave_Embed.html` (`proof/Focentia_Wave_Embed.orig.html`) এর সাথে `frontend/public/silk-wave.html` এবং `frontend/android/app/src/main/assets/notch_wave.html` তুলনা করা হয়েছে (`proof/wave_diff.txt`)।
   - দুই কপির SHA-256 হুবহু এক (`True`)। অনুমোদিত পরিবর্তন শুধুই: `pause()`, `resume()`, `?theme=` প্যারামিটার, ডেমো কন্ট্রোল UI অপসারণ, এবং `!gl` static line fallback। শেডার, রঙ বা সেটিংস বদলানো হয়নি।

3. **Gradle Wrapper পুনরুদ্ধার (`8.14.3`):**
   - `frontend/android/gradle/wrapper/gradle-wrapper.properties` git থেকে `8.14.3`-এ ফিরিয়ে আনা হয়েছে (`git checkout --`)।
   - `.\gradlew.bat :app:testDebugUnitTest :app:assembleDebug` সফলভাবে পাস করেছে (`GRADLE_EXIT=0`)।

---

## ২. লাইভ টেস্টের সময় ধরা পড়া বাগ ও ফিক্স (STEP 6)

এমুলেটরে সরাসরি চালিয়ে দেখার সময় ৩টি বাস্তব সমস্যা ধরা পড়ে এবং ফিক্স করে পুনরায় APK বিল্ড ও ইনস্টল করা হয়:
1. **IME খুললে প্যানেল নিচ পর্যন্ত স্ট্রেচ হয়ে যাওয়া (`NotchOverlayManager.kt`):** `applyImePanelConstraint()` আগে `lp.height = maxH` সেট করায় ছোট কন্টেন্ট থাকা সত্ত্বেও প্যানেল স্ক্রিনের নিচ পর্যন্ত লম্বা হয়ে যাচ্ছিল। `onMeasure`-এ `panelMaxHeightPx` দিয়ে `AT_MOST` ক্যাপ ও `WRAP_CONTENT` ব্যবহার করে এটি ঠিক করা হয়েছে (`03_emu_panel_keyboard_light.png` এবং `03_emu_outside_tap_stays_open.png`)।
2. **জব চলাকালীন প্যানেল swipe-up করে কলাপ্স না হওয়া (`NotchOverlayManager.kt`):** প্যানেলে জব চলার সময় বাইরে ট্যাপ ব্লক রাখা হলেও swipe-up জেসচারটিও `shouldBlockOutsideClose()` দিয়ে ব্লক ছিল। ড্রয়িং বা ভয়েস রেকর্ডিং বাদে swipe-up কলাপ্স সচল করা হয়েছে।
3. **Background Status Notch প্রাথমিক স্টেট (`NotchBackgroundStatusView.kt`):** `focentiaInFront` ডিফল্ট `true` থাকায় অ্যাপ ব্যাকগ্রাউন্ডে থাকা অবস্থায় সার্ভিস চালু হলে কালো স্ট্যাটাস নচ দেখাত না। ডিফল্ট `false` করা হয়েছে (ফোরগ্রাউন্ডে এলে `MediaNotchPlugin.handleOnResume()` এটি `true` করে)।

---

## ৩. STEP 4 — স্ক্রিনশট ও ভিডিও প্রমাণ (Light & Dark)

### আইটেম ১: Phone Composer Bar (ভয়েস বাটন বাইরের বৃত্তে, কোনো X নেই)
- Light: `01_emu_phone_composer_light.png`
- Dark: `01_emu_phone_composer_dark.png`

![Phone Composer Light](01_emu_phone_composer_light.png)
![Phone Composer Dark](01_emu_phone_composer_dark.png)

### আইটেম ২: Desktop Composer View (1366×768)
- `11_web_desktop_icons_dark.png`, `11_web_desktop_icons_light.png`, `10_web_orb_dark.png`, `10_web_orb_light.png` (ওয়েব ড্যাশবোর্ড ও কম্পোজার বার)।
- *দ্রষ্টব্য:* `02_web_desktop_composer_*.png` শেষ রানে `/login` স্ক্রিন ক্যাপচার করেছিল; `10_web_orb_dark.png` ও `11_web_desktop_icons_dark.png` তে ডেস্কটপ কম্পোজার (মাইক + ওয়েভফর্ম ভেতরে) দৃশ্যমান।

![Desktop Composer & Orb Dark](10_web_orb_dark.png)
![Desktop Dashboard Light](11_web_desktop_icons_light.png)

### আইটেম ৩: প্যানেল ওপেন, ইনপুট দৃশ্যমান ও বাইরে ট্যাপে ওপেন থাকা
- Light: `03_emu_panel_keyboard_light.png`, `03_emu_outside_tap_stays_open.png`
- Dark: `03_emu_panel_keyboard_dark.png`
- `FocentiaJob` লগ প্রমাণ: `outside_tap blocked=true ime=63 job=false text=true` — টেক্সট/IME থাকা অবস্থায় বাইরে ট্যাপ করলে প্যানেল বন্ধ হয়নি।

![Panel Keyboard Light](03_emu_panel_keyboard_light.png)
![Outside Tap Stays Open](03_emu_outside_tap_stays_open.png)
![Panel Keyboard Dark](03_emu_panel_keyboard_dark.png)

### আইটেম ৪: Voice Interface & Silk Wave (কোনো বক্স/বর্ডার ছাড়া, মাইকের ঠিক উপরে)
- এমুলেটর Light & Dark: `04_emu_voice_silent_light.png`, `04_emu_voice_silent_dark.png`
- ক্রোম WebGL ওয়েভ (নীরব বনাম কথা বলা অবস্থায় দৃশ্যমান বড় ওয়েভ): `04_wave_silent_dark.png`, `04_wave_speaking_dark.png`, `04_wave_silent_light.png`, `04_wave_speaking_light.png`
- *দ্রষ্টব্য:* `04_emu_wave_motion.mp4` ০ বাইট হওয়ায় এমুলেটরে ওয়েভ ভিডিও ক্যাপচার হয়নি (`NOT TESTED`)।

![Voice Silent Light](04_emu_voice_silent_light.png)
![Voice Silent Dark](04_emu_voice_silent_dark.png)
![Wave Silent vs Speaking Dark](04_wave_speaking_dark.png)
![Wave Silent vs Speaking Light](04_wave_speaking_light.png)

### আইটেম ৫: Recognised Text ও Glory-র উত্তর + অ্যাকশন বাটন
- নচ প্যানেল টেক্সট উত্তর: `05_emu_answer.png` (`"ehllo"` -> `"Hello! How can I help you today?"`)
- *দ্রষ্টব্য:* এমুলেটরে বাস্তব কণ্ঠস্বর দিয়ে STT ট্রান্সক্রিপশন ও MODE B-এর অ্যাকশন বাটন রো (Copy/Speak/Retry) আলাদা করে চালানো যায়নি (`NOT TESTED` — রিয়েল ফোনে মাইকে কথা বলে টেস্ট করতে হবে)।

![Glory Answer in Notch](05_emu_answer.png)

### আইটেম ৬: Screen Share Sheet, System Consent Dialog ও Listening Pill (Dot Matrix)
- গ্লাস বটম শিট: `06_emu_screenshare_sheet.png`
- সিস্টেম কনসেন্ট ডায়ালগ (`Entire screen` প্রি-সিলেক্টেড): `06_emu_system_consent.png`
- লিসেনিং পিল (৩×১০ ডট ম্যাট্রিক্স + পেন্সিল বাটন): `06_emu_listening_pill_light.png`
- ডট ম্যাট্রিক্স মোশন ভিডিও: `06_emu_dots_motion.mp4` (111,435 bytes)

![Screen Share Sheet](06_emu_screenshare_sheet.png)
![System Consent](06_emu_system_consent.png)
![Listening Pill + Pencil](06_emu_listening_pill_light.png)

### আইটেম ৭: Pencil Button, Marked Screen (মাত্র ১টি Status Bar) ও Done-এর পর উত্তর
- মার্ক করা স্ক্রিন (Gmail ও Photos আইকনের ওপর সাদা আউটলাইনসহ দাগ, মাত্র ১টি স্ট্যাটাস বার): `07_emu_marked_screen.png`
- Done চাপার পর Glory-র উত্তর (`"The icon you have marked is for **Gmail**..."`): `07_emu_pencil_answer.png`
- লগ প্রমাণ: `source=pencil seq=0 QUEUED -> seq=1 THINKING -> seq=2 TOOL -> seq=3 RESPONDING -> seq=25 DONE`

![Marked Screen](07_emu_marked_screen.png)
![Pencil Answer](07_emu_pencil_answer.png)

### আইটেম ৮: Background Status Notch (Thinking, Responding, Reply ready, Error + Retry)
- নচ প্যানেল ইনলাইন Thinking + ল্যাটিস লোডার ও সাইড-বলে `Failed • Retry`: `08_emu_bg_notch_thinking.png`, `08_emu_bg_notch_responding.png`, `08_emu_bg_notch_ready.png`, `08_emu_bg_notch_error.png`
- *দ্রষ্টব্য:* Guest Explorer অ্যাকাউন্টের দৈনিক লিমিট (`0% limit left`) শেষ হয়ে যাওয়ায় এবং ফিক্স করা APK-তে `adb` ট্যাপ কোঅর্ডিনেট মিস হওয়ায় কালো টপ-এজ `NotchBackgroundStatusController` পিলটির পূর্ণ ছবি তোলা যায়নি (`NOT TESTED`)।

![Bg Notch State](08_emu_bg_notch_ready.png)

### আইটেম ৯: জব চলাকালীন Social/Other App -> জব স্ট্যাটাসে ফেরা
- পূর্ণ ফ্লো এমুলেটরে ক্যাপচার করা যায়নি (`NOT TESTED` — রিয়েল ফোনে সোশ্যাল টাইম মনিটরিং সহ টেস্ট প্রয়োজন)।

### আইটেম ১০: Voice Orb Particles
- ইন-অ্যাপ Glory ও ওয়েব ভিউ: `10_emu_orb_light.png`, `10_orb_motion.mp4` (71,875 bytes), `10_web_orb_dark.png`, `10_web_orb_light.png`

![In-App Glory Light](10_emu_orb_light.png)

### আইটেম ১১: মূল পেজগুলোর আইকন সাইজ (Phone ও Desktop)
- এমুলেটর ফোন: `11_emu_phone_icons_light.png`, `11_emu_phone_icons_dark.png`
- ওয়েব ফোন (390×844): `11_web_phone_icons_light.png`, `11_web_phone_icons_dark.png`
- ওয়েব ডেস্কটপ (1366×768): `11_web_desktop_icons_light.png`, `11_web_desktop_icons_dark.png`

![Emulator Phone Icons Light](11_emu_phone_icons_light.png)
![Web Phone Icons Dark](11_web_phone_icons_dark.png)

---

## ৪. STEP 5 — ফাংশনাল টেস্টের সারসংক্ষেপ টেবিল

| আইটেম | স্ট্যাটাস | প্রমাণ ফাইল / লগ | মন্তব্য |
|---|---|---|---|
| Step 1.1: Thinking icons (`ThoughtLine`/`LatticeLoader`) | **PASS** | `NotchLatticeLoaderView.kt` | `"Creating"` বাদে সব আইকন ইন-অ্যাপ থেকে নেওয়া |
| Step 1.2: Wave HTML diff | **PASS** | `proof/wave_diff.txt` | শুধু `pause()`, `resume()`, `?theme=`, `!gl` fallback |
| Step 1.3: Gradle wrapper `8.14.3` | **PASS** | `gradle-wrapper.properties` | `:app:testDebugUnitTest :app:assembleDebug` = 0 |
| Step 4.1: Phone composer (Light/Dark) | **PASS** | `01_emu_phone_composer_light.png`, `_dark.png` | ওয়েভফর্ম বাইরে, কোনো X নেই |
| Step 4.2: Desktop composer (1366×768) | **PARTIAL** | `10_web_orb_dark.png`, `11_web_desktop_icons_light.png` | মূল অ্যাপে দেখা গেছে; Web Notch পপআপ ক্লিক হয়নি |
| Step 4.3: Keyboard + outside tap stays open | **PASS** | `03_emu_panel_keyboard_light.png`, `03_emu_outside_tap_stays_open.png` | `outside_tap blocked=true ime=63 text=true` |
| Step 4.4: Voice + Silk Wave (silent & speaking) | **PASS** (WebGL), **PARTIAL** (Emu video) | `04_emu_voice_silent_dark.png`, `04_wave_speaking_dark.png` | ওয়েব ভিউতে সিল্ক ওয়েভ ভয়েস লেভেলে বড় হয়; `04_emu_wave_motion.mp4` 0B |
| Step 4.5: Recognised text + Answer + Action buttons | **PARTIAL** | `05_emu_answer.png` | টেক্সট উত্তর ভেরিফায়েড; ভয়েস STT + অ্যাকশন রো `NOT TESTED` |
| Step 4.6: Screen Share sheet + consent + dot matrix | **PASS** | `06_emu_screenshare_sheet.png`, `06_emu_system_consent.png`, `06_emu_listening_pill_light.png`, `06_emu_dots_motion.mp4` | সম্পূর্ণ ফ্লো লাইভ ভেরিফায়েড |
| Step 4.7: Pencil + marked screen (1 status bar) + answer | **PASS** | `07_emu_marked_screen.png`, `07_emu_pencil_answer.png` | ১টি স্ট্যাটাস বার, ১:১ ক্যাপচারে সঠিক Gmail উত্তর |
| Step 4.8: Black Background Status Notch (outside app) | **NOT TESTED** | `08_emu_bg_notch_ready.png` | সাইড বলে `Failed • Retry` দেখা গেছে; কালো টপ-এজ পিল ক্যাপচার হয়নি |
| Step 4.9: Social app during job -> return to status | **NOT TESTED** | — | এমুলেটরে সোশ্যাল টাইম ফ্লো ক্যাপচার হয়নি |
| Step 4.10: Voice orb particles | **PASS** | `10_emu_orb_light.png`, `10_orb_motion.mp4` | লাইভ অরব ও মোশন ভিডিও ক্যাপচার্ড |
| Step 4.11: Icon sizes (phone & desktop) | **PASS** | `11_emu_phone_icons_*.png`, `11_web_desktop_icons_*.png` | ফোন ও ডেস্কটপ দুই জায়গায়ই পরিষ্কার |
| Step 5.1: ১০টি মেসেজ + ডাবল ট্যাপ = ১০টি উত্তর সেভ | **NOT TESTED** | — | Guest `0% limit left` হওয়ায় ১০টি রিকোয়েস্ট পূর্ণ করা যায়নি |
| Step 5.2: Leave app / Lock & Unlock / Kill & Reopen | **PARTIAL** | `05_emu_answer.png`, `task-886` | ব্যাকগ্রাউন্ডে জব চলা ও লক/আনলক হয়েছে; kill & reopen যাচাই বাকি |
| Step 5.3: Airplane mode -> Retry without duplicate | **NOT TESTED** | `08_emu_bg_notch_error.png` | শেষ রানে `NotchService` রিস্টার্টের পর প্যানেল ওপেন হয়নি |
| Step 5.4: Deny Mic / Deny Overlay permission | **PARTIAL** | `task-857`, `task-886` | `pm revoke` প্রসেস কিল করে; হ্যান্ডলিং কোডে আছে, UI এরর স্ক্রিনশট বাকি |
| Step 5.5: Stop share from chip + Rotate while drawing | **PARTIAL** | `05_rotate_while_drawing.png` | হোম স্ক্রিনে রোটেট লক ছিল; স্ট্যাটাস চিপে ট্যাপ শেড ছাড়া খোলেনি |
| Step 5.6: Planner/Notes action from closed app | **NOT TESTED** | — | Guest লিমিট ও ইন-অ্যাপ রিস্টার্ট বাকি |
| Step 5.7: Logout / Switch account during job | **NOT TESTED** | — | সাইন-ইন করা অ্যাকাউন্ট না থাকায় টেস্ট করা যায়নি |

---

## ৫. আপনার আসল ফোনে হাতে-কলমে যা টেস্ট করতে হবে

1. **মাইক্রোফোন ও ভয়েস (Step 4.4, 4.5, 5.4):** আসল ফোনে ভয়েস বাটনে ট্যাপ করে কথা বলুন—দেখুন ওয়েভ বড় হয় কিনা, কথা শেষে বাংলা/ইংরেজি ট্রান্সক্রিপশন ও অ্যাকশন বাটন (Copy/Speak/Retry) ঠিকমতো আসে কিনা। এরপর ফোনের Settings থেকে Mic পারমিশন বন্ধ করে আবার চাপুন।
2. **কালো Background Status Notch ও সোশ্যাল অ্যালার্ট (Step 4.8, 4.9):** সাইন-ইন করা অ্যাকাউন্টে নচ থেকে বড় একটি প্রশ্ন পাঠিয়ে সাথে সাথে নচ প্যানেল কলাপ্স করে অন্য অ্যাপ (যেমন YouTube/Facebook) খুলুন—দেখুন ক্যামেরা কাটআউটের পাশে কালো নচ পিল (`Thinking` -> `Responding` -> `Reply ready`) এবং সোশ্যাল অ্যালার্টের পর ফিরে আসা ঠিক কাজ করে কিনা।
3. **১০টি মেসেজ, ডাবল-ট্যাপ ও Airplane Retry (Step 5.1, 5.3):** লগইন অবস্থায় নচ থেকে পরপর ১০টি মেসেজ (একটি ডাবল-ট্যাপ সহ) পাঠিয়ে অ্যাপের মূল Glory AI চ্যাটে ১০টি আলাদা উত্তর সেভ হয়েছে কিনা দেখুন। মাঝে Airplane mode অন করে Error -> Retry করে দেখুন ডুপ্লিকেট ইউজার মেসেজ তৈরি হয় কিনা।
4. **লক/আনলক, অ্যাপ কিল ও অ্যাকাউন্ট সুইচ (Step 5.2, 5.6, 5.7):** জব চলাকালীন ফোন লক/আনলক করুন, রিসেন্ট থেকে অ্যাপ সরিয়ে আবার খুলুন, এবং জব চলতে চলতে Logout/Switch account করে দেখুন আগের অ্যাকাউন্টের উত্তর নতুন অ্যাকাউন্টে না যায়।
5. **স্ক্রিন শেয়ার চিপ ও রোটেট (Step 5.5):** যেকোনো ল্যান্ডস্কেপ সাপোর্টেড অ্যাপে (যেমন Chrome/YouTube) পেন্সিল দিয়ে আঁকার সময় ফোন রোটেট করুন এবং Android স্ট্যাটাস বারের লাল/সবুজ চিপ থেকে Screen Share বন্ধ করে দেখুন লিসেনিং পিল ও পেন্সিল বাটন সাথে সাথে সরে যায় কিনা।
