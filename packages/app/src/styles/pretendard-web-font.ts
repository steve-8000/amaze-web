import { Platform } from "react-native";

const PRETENDARD_LINK_ID = "amazeweb-pretendard-font";
const PRETENDARD_STYLESHEET_URL =
  "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard-dynamic-subset.min.css";

export function ensurePretendardWebFont(): void {
  if (Platform.OS !== "web" || typeof document === "undefined") {
    return;
  }
  const existing = document.getElementById(PRETENDARD_LINK_ID);
  if (existing) {
    return;
  }
  const link = document.createElement("link");
  link.id = PRETENDARD_LINK_ID;
  link.rel = "stylesheet";
  link.as = "style";
  link.crossOrigin = "anonymous";
  link.href = PRETENDARD_STYLESHEET_URL;
  document.head.appendChild(link);
}
