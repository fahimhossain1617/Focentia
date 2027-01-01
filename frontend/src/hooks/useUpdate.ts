"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useAppContext } from "../context/AppContext";
import { updateService, type SimulationScenario } from "../services/update/UpdateService";

/**
 * Shared React hook for the GitHub-driven in-app OTA update system.
 * Subscribes to the singleton UpdateService state machine without introducing
 * another context provider or touching AppContext.
 */
export function useUpdate() {
  const { showToast } = useAppContext();
  const snapshot = useSyncExternalStore(
    updateService.subscribe,
    updateService.getSnapshot,
    updateService.getSnapshot
  );

  useEffect(() => {
    updateService.setToastHandler(showToast);
    void updateService.initialize();
    return () => {
      updateService.setToastHandler(null);
    };
  }, [showToast]);

  return {
    ...snapshot,
    shouldShowNavButton:
      Boolean(snapshot.manifest) &&
      (snapshot.status === "postponed" ||
        (snapshot.isBackgrounded &&
          (snapshot.status === "downloading" ||
            snapshot.status === "verifying" ||
            snapshot.status === "installing" ||
            snapshot.status === "finalizing"))),
    checkForUpdate: (manual: boolean = true) =>
      updateService.checkForUpdate({ manual }),
    startUpdate: () => updateService.startUpdate(),
    postponeUpdate: () => updateService.postponeUpdate(),
    runInBackground: () => updateService.runInBackground(),
    applyAndRestart: () => updateService.applyAndRestart(),
    retryInstallStagedApk: () => updateService.retryInstallStagedApk(),
    reopenFromNavbar: () => updateService.reopenFromNavbar(),
    openAndStartFromNavbar: () => updateService.openAndStartFromNavbar(),
    openApkDownload: () => updateService.openApkDownload(),
    simulateScenario: (scenario: SimulationScenario) =>
      updateService.simulateScenario(scenario),
    simulateDemoUpdate: () => updateService.simulateDemoUpdate(),
  };
}
