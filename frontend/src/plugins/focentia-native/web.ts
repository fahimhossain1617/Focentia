import { WebPlugin } from "@capacitor/core";
import type {
  FocentiaNativePlugin,
  FocentiaStubResult,
  ForegroundAppResult,
  PermissionsStatusResult,
  PermissionSettingType,
  ReelsCountResult,
  ShowOverlayOptions,
  StartFocusModeOptions,
  StartReelsCounterOptions,
} from "./definitions";

/**
 * Web fallback implementation for FocentiaNative.
 * Ensures the Next.js website build and browser sessions resolve cleanly without errors.
 */
export class FocentiaNativeWeb extends WebPlugin implements FocentiaNativePlugin {
  async startFocusMode(_options?: StartFocusModeOptions): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async stopFocusMode(): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async enableDoNotDisturb(): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async disableDoNotDisturb(): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async getForegroundApp(): Promise<ForegroundAppResult> {
    return { implemented: false, packageName: null };
  }

  async showOverlay(_options?: ShowOverlayOptions): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async hideOverlay(): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async startReelsCounter(_options?: StartReelsCounterOptions): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async stopReelsCounter(): Promise<FocentiaStubResult> {
    return { implemented: false };
  }

  async getReelsCount(): Promise<ReelsCountResult> {
    return { implemented: false, count: 0 };
  }

  async checkPermissions(): Promise<PermissionsStatusResult> {
    return {
      implemented: false,
      usageStats: false,
      overlay: false,
      dnd: false,
      accessibility: false,
      notifications: false,
      microphone: false,
    };
  }

  async openPermissionSettings(_options: { type: PermissionSettingType }): Promise<FocentiaStubResult> {
    return { implemented: false };
  }
}
