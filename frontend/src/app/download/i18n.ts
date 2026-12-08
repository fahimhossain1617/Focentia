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
    metaLine: (version: string, sizeMB: number, minAndroid: string, date: string) => string;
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
    copyLabel: string;
    copiedLabel: string;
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
        "A calm, local-first study and productivity companion for Android with Glory AI.",
      downloadLabel: (sizeMB) => `Download APK · ${sizeMB.toFixed(2)} MB`,
      metaLine: (version, sizeMB, minAndroid, date) =>
        `v${version} · ${sizeMB.toFixed(2)} MB · ${minAndroid} · ${date}`,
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
      toggleLabel: "Verify download",
      apkShaLabel: "APK SHA-256",
      certShaLabel: "Signer certificate fingerprint",
      copyLabel: "Copy",
      copiedLabel: "Copied",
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
        "পড়াশোনা ও দৈনন্দিন কাজের জন্য Glory AI-সমৃদ্ধ শান্ত, লোকাল-ফার্স্ট অ্যান্ড্রয়েড অ্যাপ।",
      downloadLabel: (sizeMB) => `APK ডাউনলোড · ${sizeMB.toFixed(2)} MB`,
      metaLine: (version, sizeMB, minAndroid, date) =>
        `v${version} · ${sizeMB.toFixed(2)} MB · ${minAndroid} · ${date}`,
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
      toggleLabel: "ফাইল যাচাই করুন",
      apkShaLabel: "APK SHA-256",
      certShaLabel: "সাইনার সার্টিফিকেট ফিঙ্গারপ্রিন্ট",
      copyLabel: "কপি",
      copiedLabel: "কপি হয়েছে",
    },
    footer: {
      privacy: "প্রাইভেসি পলিসি",
      terms: "শর্তাবলি",
      copyright: "© Focentia",
    },
  },
};
