import { releaseConfig } from "@/config/release.config";
import { SUPPORT_EMAIL } from "@/config";

export const siteConfig = {
  apkUrl: releaseConfig.apkUrl,
  apkFileName: releaseConfig.apkFileName,
  webAppUrl: "/app",
  version: releaseConfig.version,
  sizeLabel: `${Number(releaseConfig.sizeMB).toFixed(2)} MB`,
  minAndroid: releaseConfig.minAndroid || "Android 7.0+",
  releaseDate: releaseConfig.releaseDate,
  apkSha256: releaseConfig.sha256,
  contactEmail: SUPPORT_EMAIL,
};
