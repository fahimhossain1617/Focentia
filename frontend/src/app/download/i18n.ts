export type DownloadLang = "en" | "bn";

export interface DownloadCopy {
  nav: {
    backToApp: string;
    switchToBnAria: string;
    switchToEnAria: string;
    toggleThemeToLight: string;
    toggleThemeToDark: string;
  };
  hero: {
    title: string;
    tagline: string;
    description: string;
    downloadLabel: (sizeMB: number) => string;
    metaLine: (
      version: string,
      buildNumber: number,
      sizeMB: number,
      sizeBytes: number,
      minAndroid: string,
      date: string
    ) => string;
  };
  features: {
    heading: string;
    items: Array<{ id: string; text: string }>;
  };
  howItWorks: {
    heading: string;
    steps: string[];
  };
  permissions: {
    heading: string;
    closingNote: string;
  };
  install: {
    heading: string;
    steps: string[];
    playProtectPrefix: string;
    playProtectBold: string;
    playProtectSuffix: string;
    debugNote: string;
  };
  verify: {
    toggleLabel: string;
    apkShaLabel: string;
    certShaLabel: string;
    howToVerify: (fileName: string) => string;
    copyLabel: string;
    copiedLabel: string;
  };
  privacyNote: {
    heading: string;
    body: string;
  };
  footer: {
    privacy: string;
    terms: string;
    copyright: string;
  };
}

export const downloadDictionary: Record<DownloadLang, DownloadCopy> = {
  en: {
    nav: {
      backToApp: "Web app",
      switchToBnAria: "Switch language to Bengali",
      switchToEnAria: "Switch language to English",
      toggleThemeToLight: "Switch to light mode",
      toggleThemeToDark: "Switch to dark mode",
    },
    hero: {
      title: "Focentia",
      tagline: "Plan. Focus. Grow — privately.",
      description:
        "A calm, local-first study and productivity app for Android — combining your daily planner, focus timer with Distraction Blocker, notes, diary, and Glory AI mentor.",
      downloadLabel: (sizeMB) => `Download APK · ${sizeMB.toFixed(2)} MB`,
      metaLine: (version, buildNumber, sizeMB, sizeBytes, minAndroid, date) =>
        `v${version} (build ${buildNumber}) · ${sizeMB.toFixed(2)} MB (${sizeBytes.toLocaleString("en-US")} bytes) · ${minAndroid} · ${date}`,
    },
    features: {
      heading: "What is Focentia",
      items: [
        { id: "planner", text: "Daily planner and task priorities" },
        { id: "timer", text: "Focus timer and stopwatch tracking" },
        { id: "notes", text: "Block notes and personal diary" },
        { id: "mind", text: "Mind space and learning hub" },
        { id: "ai", text: "Glory AI mentor with Bangla + English voice" },
        { id: "crypto", text: "End-to-end encrypted (AES-256-GCM) on device" },
      ],
    },
    howItWorks: {
      heading: "How it works",
      steps: [
        "Download the APK file",
        "Tap to open the downloaded file",
        "Allow install and enjoy Focentia",
      ],
    },
    permissions: {
      heading: "Permissions",
      closingNote: "No SMS, contacts, call log or screen overlay access.",
    },
    install: {
      heading: "Install",
      steps: [
        "Tap Download APK above and wait for it to finish.",
        "Open the file from your browser downloads or file manager.",
        "If asked about Unknown sources, tap Settings and enable \"Allow from this source\".",
        "Tap Install — future releases update cleanly over this app.",
      ],
      playProtectPrefix: "Play Protect may warn since it's outside the Play Store — tap ",
      playProtectBold: "More details → Install anyway",
      playProtectSuffix: ".",
      debugNote:
        "If you installed an earlier test build, uninstall it first — unsynced local data will be lost.",
    },
    verify: {
      toggleLabel: "Verify download & checksum",
      apkShaLabel: "APK SHA-256",
      certShaLabel: "Signer certificate fingerprint",
      howToVerify: (fileName) =>
        `How to verify: run sha256sum ${fileName} (Linux/macOS/Termux) or Get-FileHash ${fileName} -Algorithm SHA256 (Windows PowerShell) and confirm the output matches the APK SHA-256 above.`,
      copyLabel: "Copy",
      copiedLabel: "Copied",
    },
    privacyNote: {
      heading: "Privacy at a glance",
      body: "Local-first by design: your tasks, notes, diary, mind space, learning logs, and blocker rules live on your device in IndexedDB. Optional cross-device sync is end-to-end encrypted on your device (AES-256-GCM) before anything leaves your phone — our servers store only your account login and opaque encrypted sync blobs, while Glory AI and voice dictation transmit only the prompt or audio clip you actively send.",
    },
    footer: {
      privacy: "Privacy Policy",
      terms: "Terms of Service",
      copyright: "© Focentia",
    },
  },
  bn: {
    nav: {
      backToApp: "ওয়েব অ্যাপ",
      switchToBnAria: "বাংলা ভাষায় দেখুন",
      switchToEnAria: "ইংরেজি ভাষায় দেখুন",
      toggleThemeToLight: "লাইট মোডে যান",
      toggleThemeToDark: "ডার্ক মোডে যান",
    },
    hero: {
      title: "Focentia",
      tagline: "পরিকল্পনা, মনোযোগ ও উন্নতি — সম্পূর্ণ ব্যক্তিগতভাবে।",
      description:
        "পড়াশোনা ও প্রতিদিনের কাজের জন্য শান্ত, লোকাল-ফার্স্ট অ্যান্ড্রয়েড অ্যাপ — যেখানে ডেইলি প্ল্যানার, ডিস্ট্র্যাকশন ব্লকারসহ ফোকাস টাইমার, নোটস, ডায়েরি ও Glory AI একসাথে পাচ্ছেন।",
      downloadLabel: (sizeMB) => `APK ডাউনলোড · ${sizeMB.toFixed(2)} MB`,
      metaLine: (version, buildNumber, sizeMB, sizeBytes, minAndroid, date) =>
        `v${version} (বিল্ড ${buildNumber}) · ${sizeMB.toFixed(2)} MB (${sizeBytes.toLocaleString("en-US")} bytes) · ${minAndroid} · ${date}`,
    },
    features: {
      heading: "Focentia কী",
      items: [
        { id: "planner", text: "ডেইলি প্ল্যানার ও টাস্ক তালিকা" },
        { id: "timer", text: "ফোকাস টাইমার ও স্টপওয়াচ" },
        { id: "notes", text: "ব্লক নোটস ও পার্সোনাল ডায়েরি" },
        { id: "mind", text: "মাইন্ড স্পেস ও লার্নিং হাব" },
        { id: "ai", text: "বাংলা ও ইংরেজি ভয়েসসহ Glory AI মেন্টর" },
        { id: "crypto", text: "ডিভাইসেই AES-256-GCM এন্ড-টু-এন্ড এনক্রিপশন" },
      ],
    },
    howItWorks: {
      heading: "কীভাবে শুরু করবেন",
      steps: [
        "APK ফাইলটি ডাউনলোড করুন",
        "ফাইলটিতে ট্যাপ করে খুলুন",
        "ইনস্টল অনুমতি দিয়ে ব্যবহার শুরু করুন",
      ],
    },
    permissions: {
      heading: "পারমিশন",
      closingNote: "কোনো SMS, কন্টাক্ট, কল লগ বা স্ক্রিন ওভারলে অ্যাক্সেস নেই।",
    },
    install: {
      heading: "ইনস্টল",
      steps: [
        "উপরের APK ডাউনলোড বাটনে ট্যাপ করে ফাইলটি নামিয়ে নিন।",
        "নোটিফিকেশন বা ফাইল ম্যানেজার থেকে ফাইলটি খুলুন।",
        "প্রথমবার Unknown sources চাইলে Settings-এ গিয়ে \"Allow from this source\" চালু করে দিন।",
        "Install চাপুন — পরের আপডেটগুলো আনইনস্টল ছাড়াই ইনস্টল হবে।",
      ],
      playProtectPrefix: "Play Store-এর বাইরের অ্যাপ বলে Play Protect সতর্কতা দেখালে ",
      playProtectBold: "More details → Install anyway",
      playProtectSuffix: " চাপুন।",
      debugNote:
        "আগে কোনো টেস্ট বা ডিবাগ বিল্ড ইনস্টল করা থাকলে সেটি আগে আনইনস্টল করুন — সিঙ্ক না করা লোকাল ডেটা মুছে যাবে।",
    },
    verify: {
      toggleLabel: "ফাইল ও চেকসাম যাচাই করুন",
      apkShaLabel: "APK SHA-256",
      certShaLabel: "সাইনার সার্টিফিকেট ফিঙ্গারপ্রিন্ট",
      howToVerify: (fileName) =>
        `চেকসাম মিলিয়ে দেখার নিয়ম: টার্মিনালে sha256sum ${fileName} (Linux/macOS/Termux) অথবা Get-FileHash ${fileName} -Algorithm SHA256 (Windows PowerShell) চালিয়ে উপরের APK SHA-256 হ্যাশের সাথে মিলিয়ে নিন।`,
      copyLabel: "কপি",
      copiedLabel: "কপি হয়েছে",
    },
    privacyNote: {
      heading: "প্রাইভেসি নোট",
      body: "লোকাল-ফার্স্ট ডিজাইন: আপনার টাস্ক, নোটস, ডায়েরি, মাইন্ড স্পেস, টাইম লগ ও ব্লকার সেটিংস আপনার ফোনের ভেতরেই (IndexedDB) সেভ থাকে। ক্রস-ডিভাইস সিঙ্ক চালু করলে সব ডেটা ফোনেই AES-256-GCM এন্ড-টু-এন্ড এনক্রিপ্ট হয়ে সার্ভারে যায় — সার্ভারে শুধু অ্যাকাউন্ট লগইন তথ্য ও এনক্রিপ্টেড ব্লব থাকে, আর Glory AI বা ভয়েস টাইপিং ব্যবহার করলে শুধু আপনার পাঠানো প্রম্পট বা ভয়েস ক্লিপ প্রসেস হয়।",
    },
    footer: {
      privacy: "প্রাইভেসি পলিসি",
      terms: "শর্তাবলি",
      copyright: "© Focentia",
    },
  },
};
