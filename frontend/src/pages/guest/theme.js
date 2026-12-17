/* Guest look: unified RestoNex blue, slate and white surfaces.
   The colour tokens live in guest.css; this module only decides the browser chrome colour and
   whether real glass (backdrop-filter) is affordable on this device.
   Frontend-only by design: the API has no branding fields yet (see docs 04 §4.2). */

export const THEME_COLOR = "#ffffff";

/**
 * Real blur is GPU work on every scrolled frame. Low-memory / few-core phones (Android Go class)
 * and people who ask for reduced transparency get solid tints instead. `?glass=on|off` overrides
 * for testing.
 */
export function glassMode(search = "") {
  const q = new URLSearchParams(search).get("glass");
  if (q === "on" || q === "off") return q === "on" ? "full" : "lite";
  if (typeof window === "undefined") return "full";
  const supports = window.CSS?.supports?.("backdrop-filter", "blur(2px)") || window.CSS?.supports?.("-webkit-backdrop-filter", "blur(2px)");
  if (!supports) return "lite";
  if (matchMedia("(prefers-reduced-transparency: reduce)").matches) return "lite";
  const mem = navigator.deviceMemory;
  const cores = navigator.hardwareConcurrency;
  if ((mem && mem <= 2) || (cores && cores <= 4)) return "lite";
  return "full";
}

/* Latin faces (Fraunces + DM Sans) are bundled in ./assets/fonts and declared in guest.css.
   Bangla display face loads only on the guest route; Hind Siliguri (Bangla UI) is already global. */
let fontsRequested = false;
export function loadGuestFonts() {
  if (fontsRequested || typeof document === "undefined") return;
  fontsRequested = true;
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = "https://fonts.googleapis.com/css2?family=Tiro+Bangla&display=swap";
  document.head.appendChild(l);
}
