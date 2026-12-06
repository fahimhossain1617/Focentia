import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  Download,
  FileCheck2,
  Globe,
  Lock,
  Mic,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wifi,
} from "lucide-react";
import releaseManifest from "../../data/release-manifest.json";
import CopyHashButton from "./CopyHashButton";

export const metadata: Metadata = {
  title: `Download Focentia v${releaseManifest.versionName} for Android (APK)`,
  description:
    "Focentia অফিশিয়াল Android APK সরাসরি ডাউনলোড করুন — প্ল্যানার, ফোকাস টাইমার, নোটস, ডায়েরি, এবং Glory AI মেন্টর সহ নিরাপদ অফলাইন-ফার্স্ট ও এন্ড-টু-এন্ড এনক্রিপ্টেড অ্যাপ।",
  alternates: {
    canonical: "/download",
  },
  robots: {
    index: true,
    follow: true,
  },
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(2)} MB`;
}

interface PermissionMeta {
  title: string;
  reason: string;
  category: "core" | "helper";
}

const PERMISSION_EXPLANATIONS: Record<string, PermissionMeta> = {
  "android.permission.INTERNET": {
    title: "ইন্টারনেট অ্যাক্সেস (INTERNET)",
    reason: "অ্যাকাউন্ট লগইন, এনক্রিপ্টেড ক্লাউড সিঙ্ক এবং Glory AI-এর সাথে কথা বলার জন্য প্রয়োজন। অফলাইন নোট ও টাইমার ইন্টারনেট ছাড়াই চলে।",
    category: "core",
  },
  "android.permission.RECORD_AUDIO": {
    title: "মাইক্রোফোন (RECORD_AUDIO)",
    reason: "নোট, ডায়েরি বা Glory AI চ্যাটে বাংলা ও ইংরেজিতে ভয়েস ডিক্টেশন (মুখে বলে লেখা) ব্যবহারের জন্য—শুধু আপনি মাইক বাটনে চাপলেই ব্যবহার হয়।",
    category: "core",
  },
  "android.permission.POST_NOTIFICATIONS": {
    title: "নোটিফিকেশন (POST_NOTIFICATIONS)",
    reason: "নির্ধারিত সময়ে স্টাডি সেশন, টাস্ক ও ডেইলি প্ল্যান রিমাইন্ডার পাঠানোর জন্য।",
    category: "core",
  },
  "android.permission.SCHEDULE_EXACT_ALARM": {
    title: "সঠিক সময়ে রিমাইন্ডার অ্যালার্ম (SCHEDULE_EXACT_ALARM)",
    reason: "ফোন স্লিপ বা আইডল মোডে থাকলেও ঠিক সময়ে স্টাডি ও টাস্ক রিমাইন্ডার দেখানোর জন্য (@capacitor/local-notifications প্লাগইন থেকে যুক্ত)।",
    category: "helper",
  },
  "android.permission.RECEIVE_BOOT_COMPLETED": {
    title: "ফোন রিস্টার্টের পর রিমাইন্ডার চালু রাখা (RECEIVE_BOOT_COMPLETED)",
    reason: "ফোন বন্ধ করে আবার চালু করলে আপনার আগে থেকে সেট করা টাস্ক রিমাইন্ডারগুলো পুনরায় শিডিউল করার জন্য।",
    category: "helper",
  },
  "android.permission.WAKE_LOCK": {
    title: "অ্যালার্ম ডেলিভারি নিশ্চিত করা (WAKE_LOCK)",
    reason: "শিডিউল করা নোটিফিকেশন ট্রিগার হওয়ার মুহূর্তে ডিভাইসটি কয়েক মিলিসেকেন্ড সজাগ রেখে রিমাইন্ডার দেখানোর জন্য।",
    category: "helper",
  },
  "android.permission.VIBRATE": {
    title: "হ্যাপটিক ও ভাইব্রেশন (VIBRATE)",
    reason: "ফোকাস টাইমার শেষ হলে বা বাটনে হালকা স্পর্শ প্রতিক্রিয়া (haptic feedback) দেওয়ার জন্য।",
    category: "helper",
  },
};

function renderPermissionIcon(perm: string) {
  if (perm.includes("INTERNET")) return <Wifi className="w-4 h-4 text-blue-400 shrink-0" />;
  if (perm.includes("RECORD_AUDIO")) return <Mic className="w-4 h-4 text-emerald-400 shrink-0" />;
  if (perm.includes("POST_NOTIFICATIONS") || perm.includes("ALARM"))
    return <Bell className="w-4 h-4 text-amber-400 shrink-0" />;
  return <Smartphone className="w-4 h-4 text-slate-400 shrink-0" />;
}

export default function DownloadPage() {
  const formattedSize = formatBytes(releaseManifest.sizeBytes);
  const exactBytesFormatted = releaseManifest.sizeBytes.toLocaleString("en-US");

  return (
    <div className="auth-frame font-bengali min-h-screen py-8 sm:py-12 px-4 sm:px-6 flex flex-col items-center">
      <div className="w-full max-w-4xl space-y-6 pb-10">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-blue-400 hover:text-blue-300 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ওয়েব অ্যাপে ফিরে যান</span>
          </Link>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>অফিশিয়াল রিলিজ • রিলিজ কী দিয়ে স্বাক্ষরিত</span>
          </div>
        </div>

        {/* Hero Download Card */}
        <section className="rounded-3xl border border-white/15 bg-[#03081e]/90 p-6 sm:p-9 backdrop-blur-2xl">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div className="space-y-3 max-w-2xl">
              <div className="inline-flex items-center gap-2.5">
                <span className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-blue-500/15 border border-blue-400/30">
                  <Sparkles className="w-5 h-5 text-blue-400" />
                </span>
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold font-['Sora'] text-white tracking-tight">
                    {releaseManifest.appName} for Android
                  </h1>
                  <p className="text-xs text-slate-400 font-mono">
                    {releaseManifest.packageName} • v{releaseManifest.versionName} (Build {releaseManifest.versionCode})
                  </p>
                </div>
              </div>

              <p className="text-sm sm:text-[15px] text-slate-300 leading-relaxed">
                <strong>Focentia</strong> হলো আপনার পড়াশোনা ও দৈনন্দিন কাজের একটি পূর্ণাঙ্গ লোকাল-ফার্স্ট প্রোডাক্টিভিটি অ্যাপ—যাতে রয়েছে ডেইলি প্ল্যানার, ফোকাস টাইমার, ব্লক নোটস, পার্সোনাল ডায়েরি, মাইন্ড স্পেস, লার্নিং হাব এবং বাংলা ও ইংরেজি ভয়েস ইনপুটসহ <strong>Glory AI মেন্টর</strong>। আপনার সব ব্যক্তিগত ডেটা ডিভাইসেই <strong>AES-256-GCM</strong> এনক্রিপশনে সুরক্ষিত থাকে।
              </p>

              {/* Metadata Pills */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2">
                  <div className="text-[11px] text-slate-400">ভার্সন</div>
                  <div className="text-sm font-semibold text-white">v{releaseManifest.versionName}</div>
                </div>
                <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2">
                  <div className="text-[11px] text-slate-400">ফাইল সাইজ</div>
                  <div className="text-sm font-semibold text-white">{formattedSize}</div>
                </div>
                <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2">
                  <div className="text-[11px] text-slate-400">রিলিজ তারিখ</div>
                  <div className="text-sm font-semibold text-white">{releaseManifest.releaseDate}</div>
                </div>
                <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2">
                  <div className="text-[11px] text-slate-400">ন্যূনতম Android</div>
                  <div className="text-sm font-semibold text-white">{releaseManifest.minAndroidVersion}</div>
                </div>
              </div>
            </div>

            <div className="flex flex-col items-stretch md:items-end gap-2.5 shrink-0">
              <a
                href={releaseManifest.downloadPath}
                download={releaseManifest.fileName}
                className="inline-flex items-center justify-center gap-2.5 px-7 py-4 rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.99] text-white font-bold text-base transition-all shadow-lg shadow-blue-950/50"
              >
                <Download className="w-5 h-5" />
                <span>Download APK ({formattedSize})</span>
              </a>
              <span className="text-xs text-slate-400 text-center md:text-right font-mono">
                {releaseManifest.fileName} • {exactBytesFormatted} bytes
              </span>
            </div>
          </div>
        </section>

        {/* Required Permissions */}
        <section className="rounded-3xl border border-white/15 bg-[#03081e]/90 p-6 sm:p-8 backdrop-blur-2xl space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-blue-400" />
              <span>অ্যাপটির প্রয়োজনীয় পারমিশন ও কারণ</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              এই রিলিজ APK-তে অপ্রয়োজনীয় কোনো ঝুঁকিপূর্ণ পারমিশন (যেমন SMS, Call Log, Contacts, Accessibility Service বা Screen Overlay) রাখা হয়নি। নিচের তালিকাটি সরাসরি বিল্ড করা APK থেকে পঠিত:
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {releaseManifest.permissions.map((perm) => {
              const info = PERMISSION_EXPLANATIONS[perm] || {
                title: perm,
                reason: "অ্যাপের মূল ফাংশনালিটি সচল রাখতে সিস্টেম পারমিশন হিসেবে ব্যবহৃত হয়।",
                category: "helper" as const,
              };
              return (
                <div
                  key={perm}
                  className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 flex items-start gap-3"
                >
                  <div className="mt-0.5">{renderPermissionIcon(perm)}</div>
                  <div className="space-y-1 min-w-0">
                    <div className="text-sm font-semibold text-white">{info.title}</div>
                    <p className="text-xs text-slate-300 leading-relaxed">{info.reason}</p>
                    <div className="text-[11px] font-mono text-slate-500 break-all">{perm}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* SHA-256 Checksum & Verification */}
        <section className="rounded-3xl border border-white/15 bg-[#03081e]/90 p-6 sm:p-8 backdrop-blur-2xl space-y-4">
          <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <FileCheck2 className="w-5 h-5 text-emerald-400" />
            <span>SHA-256 চেকসাম ও ফাইল যাচাই</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            ডাউনলোড করা APK ফাইলটি আসল ও অবিকৃত কি না তা নিশ্চিত হতে নিচের SHA-256 হ্যাশ মিলিয়ে দেখতে পারেন:
          </p>

          <div className="space-y-3">
            <div className="rounded-2xl border border-white/10 bg-black/30 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-300">APK File SHA-256</span>
                <CopyHashButton value={releaseManifest.sha256} label="SHA-256 কপি" />
              </div>
              <code className="block text-xs font-mono text-emerald-300 break-all select-all">
                {releaseManifest.sha256}
              </code>
            </div>

            <div className="rounded-2xl border border-white/10 bg-black/30 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-300">
                  Signer Certificate SHA-256 Fingerprint
                </span>
                <CopyHashButton value={releaseManifest.signerCertSha256} label="সার্টিফিকেট কপি" />
              </div>
              <code className="block text-xs font-mono text-blue-300 break-all select-all">
                {releaseManifest.signerCertSha256}
              </code>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 text-xs text-slate-300 space-y-2">
            <div className="font-semibold text-white">কীভাবে যাচাই করবেন?</div>
            <p>
              <strong>Windows (PowerShell):</strong>{" "}
              <code className="px-1.5 py-0.5 rounded bg-black/40 text-blue-300 font-mono">
                Get-FileHash .\Focentia-{releaseManifest.versionName}.apk -Algorithm SHA256
              </code>
            </p>
            <p>
              <strong>Android ফোনে:</strong> Termux অ্যাপে{" "}
              <code className="px-1.5 py-0.5 rounded bg-black/40 text-blue-300 font-mono">
                sha256sum ~/storage/downloads/{releaseManifest.fileName}
              </code>{" "}
              অথবা Play Store-এর যেকোনো SHA-256 Hash Checker অ্যাপ দিয়ে উপরের মানের সাথে মিলিয়ে নিন।
            </p>
          </div>
        </section>

        {/* Installation & Update Instructions + Debug Warning */}
        <section className="rounded-3xl border border-white/15 bg-[#03081e]/90 p-6 sm:p-8 backdrop-blur-2xl space-y-5">
          <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-blue-400" />
            <span>ইনস্টল ও আপডেট করার নিয়ম</span>
          </h2>

          {/* Warning about previous debug/test build */}
          <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-amber-100 leading-relaxed space-y-1">
              <div className="font-bold text-amber-300">গুরুত্বপূর্ণ সতর্কতা (আগের Debug/Test ভার্সন থাকলে)</div>
              <p>
                আপনার ফোনে যদি আগে থেকে Focentia-এর কোনো <strong>Debug / Test ভার্সন</strong> ইনস্টল করা থাকে, তবে প্রথমে সেটি <strong>Uninstall</strong> করুন (কারণ Debug ও Release অ্যাপের সাইনিং সার্টিফিকেট আলাদা)। Debug ভার্সন আনইনস্টল করলে ফোনে থাকা সেই টেস্ট ভার্সনের লোকাল ডেটা (যা ক্লাউডে সিঙ্ক করা হয়নি) মুছে যাবে।
              </p>
            </div>
          </div>

          <ol className="space-y-3 text-sm text-slate-300 leading-relaxed list-decimal list-inside">
            <li>
              উপরের <strong>Download APK</strong> বাটনে ট্যাপ করে{" "}
              <code className="text-xs font-mono text-blue-300">{releaseManifest.fileName}</code> ফাইলটি ডাউনলোড করুন।
            </li>
            <li>
              ডাউনলোড শেষ হলে নোটিফিকেশন বা ফাইল ম্যানেজার থেকে APK ফাইলটিতে ট্যাপ করুন।
            </li>
            <li>
              <strong>Android 8+ অনুমতি:</strong> প্রথমবার ইনস্টলের সময় ব্রাউজার বা ফাইল ম্যানেজারের জন্য{" "}
              <em>&quot;Allow from this source / Install unknown apps&quot;</em> অনুমতি চাইলে তা চালু করে দিন।
            </li>
            <li>
              <strong>Google Play Protect সতর্কতা এলে:</strong> যেহেতু অ্যাপটি সরাসরি ওয়েবসাইট থেকে ডাউনলোড হচ্ছে (Play Store থেকে নয়), তাই Play Protect{" "}
              <em>&quot;App not scanned&quot;</em> বা <em>&quot;Unrecognized app&quot;</em> দেখাতে পারে। এর মানে অ্যাপে ভাইরাস আছে তা নয়—এখনো Play Store-এ স্ক্যান হয়নি। আপনি{" "}
              <strong>More details &gt; Install anyway</strong> অথবা <strong>Scan app</strong> চাপুন।
            </li>
            <li>
              <strong>ভবিষ্যতে আপডেট:</strong> একবার এই অফিশিয়াল Release APK ইনস্টল করলে, পরবর্তীতে নতুন ভার্সন এলে আগের অ্যাপ আনইনস্টল না করেই সরাসরি উপরে আপডেট করতে পারবেন (সব রিলিজ একই কী দিয়ে স্বাক্ষরিত হবে এবং আপনার লোকাল ডেটা অক্ষুণ্ণ থাকবে)।
            </li>
          </ol>
        </section>

        {/* Privacy Summary */}
        <section className="rounded-3xl border border-white/15 bg-[#03081e]/90 p-6 sm:p-8 backdrop-blur-2xl space-y-3">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Lock className="w-5 h-5 text-emerald-400" />
            <span>প্রাইভেসি ও ডেটা সুরক্ষা</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            আপনার টাস্ক, নোট, ডায়েরি, মাইন্ড স্পেস ও ফোকাস রেকর্ড প্রথমেই ডিভাইসের লোকাল IndexedDB-তে সংরক্ষিত হয় এবং ক্লাউড সিঙ্ক চালু করলে তা আপনার রিকভারি কী দিয়ে <strong>AES-256-GCM এন্ড-টু-এন্ড এনক্রিপ্ট</strong> হয়ে সার্ভারে যায়—ফলে সার্ভার বা অন্য কেউ আপনার ব্যক্তিগত লেখা পড়তে পারে না। শুধুমাত্র অ্যাকাউন্ট অথেনটিকেশন, এনক্রিপ্টেড সিঙ্ক ব্লব এবং আপনি AI ব্যবহার করলে সেই রিকোয়েস্ট সার্ভারে যায়।
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-semibold">
            <Link href="/privacy" className="inline-flex items-center gap-1.5 text-blue-400 hover:underline">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>পূর্ণাঙ্গ Privacy Policy পড়ুন</span>
            </Link>
            <Link href="/terms" className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white hover:underline">
              <Globe className="w-3.5 h-3.5" />
              <span>Terms of Service</span>
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
