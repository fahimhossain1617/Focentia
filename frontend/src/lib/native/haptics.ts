import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";

export async function hapticImpact(
  style: "light" | "medium" | "heavy" = "light"
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const mapped =
      style === "heavy"
        ? ImpactStyle.Heavy
        : style === "medium"
        ? ImpactStyle.Medium
        : ImpactStyle.Light;
    await Haptics.impact({ style: mapped });
  } catch {
    // Ignore on devices without vibrator
  }
}

export async function hapticNotification(
  type: "success" | "warning" | "error" = "success"
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const mapped =
      type === "error"
        ? NotificationType.Error
        : type === "warning"
        ? NotificationType.Warning
        : NotificationType.Success;
    await Haptics.notification({ type: mapped });
  } catch {
    // Ignore on devices without vibrator
  }
}

export async function hapticSelection(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Haptics.selectionStart();
    await Haptics.selectionChanged();
    await Haptics.selectionEnd();
  } catch {
    // Ignore on devices without vibrator
  }
}
