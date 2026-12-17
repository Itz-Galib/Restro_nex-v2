import { useEffect, useRef, useState } from "react";
import { useLang } from "../lib/i18n";
import { playAlert, unlockNow, useSoundSettings, useSoundUnlocked } from "../lib/alertSound";
import { Icon, Switch } from "./ui";

/* "Not now" hides the sound prompt for 10 minutes, then it comes back (a permanently hidden prompt is how devices
   end up silently missing alerts). The old permanent key is migrated once. */
const SKIP_UNTIL = "rnx_sound_gate_until";
const SKIP_MS = 10 * 60 * 1000;
const LEGACY_SKIP = "rnx_sound_gate";

function gateSkipped() {
  try {
    let until = Number(sessionStorage.getItem(SKIP_UNTIL) || 0);
    if (!until && sessionStorage.getItem(LEGACY_SKIP) === "skip") {
      until = Date.now() + SKIP_MS;
      sessionStorage.setItem(SKIP_UNTIL, String(until));
      sessionStorage.removeItem(LEGACY_SKIP);
    }
    return until > Date.now();
  } catch { return false; }
}

export function skipGate() {
  try {
    sessionStorage.setItem(SKIP_UNTIL, String(Date.now() + SKIP_MS));
    sessionStorage.removeItem(LEGACY_SKIP);
  } catch { /* storage blocked: prompt simply returns on the next render */ }
}

function useGateSkipped() {
  const [skipped, setSkipped] = useState(gateSkipped);
  useEffect(() => {
    if (!skipped) return undefined;
    const until = Number(sessionStorage.getItem(SKIP_UNTIL) || 0);
    const t = setTimeout(() => setSkipped(gateSkipped()), Math.max(0, until - Date.now()) + 100);
    return () => clearTimeout(t);
  }, [skipped]);
  return [skipped, setSkipped];
}

/** On/off, volume and test buttons for this device's alert sound. Used in the header popover and in Settings. */
export function SoundSettingsPanel({ compact = false }) {
  const { t } = useLang();
  const [s, set] = useSoundSettings();
  const test = async (kind) => { await unlockNow(); playAlert(kind, { force: true }); };
  return (
    <div className={`sound-panel ${compact ? "compact" : ""}`}>
      <div className="sound-row">
        <span className="sp"><span className="sound-label">{t("snd_alerts")}</span>
          <span className="small muted">{s.enabled ? t("snd_on_sub") : t("snd_off_sub")}</span></span>
        <Switch on={s.enabled} title={t("snd_alerts")} onChange={(v) => { set({ enabled: v }); if (v) test("service"); }} />
      </div>
      <div className={`sound-row ${s.enabled ? "" : "is-dim"}`}>
        <label className="sound-label" htmlFor={compact ? "snd-vol-c" : "snd-vol"}>{t("snd_volume")}</label>
        <span className="sound-vol">
          <input id={compact ? "snd-vol-c" : "snd-vol"} type="range" min="0" max="100" step="5" value={s.volume} disabled={!s.enabled}
            onChange={(e) => set({ volume: Number(e.target.value) })} onPointerUp={() => test("kitchen")} onKeyUp={() => test("kitchen")}
            aria-valuetext={`${s.volume}%`} />
          <span className="num sound-pct">{s.volume}%</span>
        </span>
      </div>
      <div className="sound-tests">
        <button type="button" className="btn sm" onClick={() => test("service")}>{t("al_test_service")}</button>
        <button type="button" className="btn sm" onClick={() => test("kitchen")}>{t("al_test_kitchen")}</button>
      </div>
    </div>
  );
}

/** Header button (owner, manager): shows Muted / volume, opens the panel. */
export function SoundMenu() {
  const { t } = useLang();
  const [s] = useSoundSettings();
  const ready = useSoundUnlocked();
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const state = !s.enabled ? "off" : ready ? "on" : "locked";
  return (
    <div className="sound-menu" ref={box}>
      <button type="button" className={`pill sound-btn is-${state}`} aria-expanded={open} aria-haspopup="dialog"
        aria-label={`${t("snd_alerts")}: ${state === "off" ? t("snd_muted") : state === "locked" ? t("sound_enable") : `${s.volume}%`}`}
        onClick={() => { unlockNow(); setOpen((v) => !v); }}
        title={state === "locked" ? t("sound_enable_hint") : t("snd_alerts")}>
        <Icon k="volume" s={16} />
        {state === "off" ? t("snd_muted") : state === "locked" ? t("sound_enable") : `${s.volume}%`}
      </button>
      {open && (
        <div className="sound-pop card" role="dialog" aria-label={t("snd_alerts")}>
          <SoundSettingsPanel compact />
          <p className="small muted sound-note">{t("snd_device_note")}</p>
        </div>
      )}
    </div>
  );
}

/** Waiter / kitchen screens: browsers block sound until the first tap after a page load. Ask for that tap clearly. */
export function SoundGate() {
  const { t } = useLang();
  const ready = useSoundUnlocked();
  const [s] = useSoundSettings();
  const [skipped, setSkipped] = useGateSkipped();
  if (ready || skipped || !s.enabled) return null;
  return (
    <div className="sound-gate" role="dialog" aria-modal="true" aria-labelledby="sound-gate-t" onClick={() => unlockNow()}>
      <div className="sound-gate-box card">
        <div className="sound-gate-ic" aria-hidden="true"><Icon k="bell" s={28} /></div>
        <h2 id="sound-gate-t">{t("gate_title")}</h2>
        <p className="muted">{t("gate_sub")}</p>
        <button type="button" className="btn primary lg" autoFocus onClick={async () => { await unlockNow(); playAlert("kitchen", { force: true }); }}>
          {t("gate_btn")}
        </button>
        <button type="button" className="btn ghost sm" onClick={(e) => { e.stopPropagation(); skipGate(); setSkipped(true); }}>
          {t("gate_skip")}
        </button>
      </div>
    </div>
  );
}

/** Owners and managers: a non-blocking banner instead of the full-screen gate, so the dashboard stays usable. */
export function SoundBanner() {
  const { t } = useLang();
  const ready = useSoundUnlocked();
  const [s] = useSoundSettings();
  const [skipped, setSkipped] = useGateSkipped();
  if (ready || skipped || !s.enabled) return null;
  return (
    <div className="banner sound-banner" role="status">
      <Icon k="bell" s={16} />
      <span className="sp">{t("snd_banner")}</span>
      <button type="button" className="btn sm" onClick={async () => { await unlockNow(); playAlert("service", { force: true }); }}>
        {t("snd_banner_btn")}
      </button>
      <button type="button" className="btn ghost sm" onClick={() => { skipGate(); setSkipped(true); }}>{t("snd_banner_later")}</button>
    </div>
  );
}
