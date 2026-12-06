import { registerPlugin } from "@capacitor/core";
import type { FocentiaNativePlugin } from "./definitions";

export const FocentiaNative = registerPlugin<FocentiaNativePlugin>("FocentiaNative", {
  web: () => import("./web").then((m) => new m.FocentiaNativeWeb()),
});

export * from "./definitions";
