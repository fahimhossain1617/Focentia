import { registerPlugin } from "@capacitor/core";
import type { MediaNotchPlugin } from "./definitions";

export const MediaNotch = registerPlugin<MediaNotchPlugin>("MediaNotch", {
  web: () => import("./web").then((m) => new m.MediaNotchWeb()),
});

export * from "./definitions";
