import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { i18n, t } from "../lib/i18n";
import { browserLanguage, findLanguage } from "../lib/languages";

export interface LanguagePrefs {
  /** The language the assistant replies (and talks) in; "" = the same language as the user. */
  reply: string;
  /** The language "Translate" turns messages into, for whoever reads them on this device. */
  translateTo: string;
}

const LANGUAGE_KEY = "assistant.language";

/** The app shows in the reply language; with "Auto" (no reply language) in the browser's. */
export function interfaceLanguage(reply: string, browser: () => string = browserLanguage): string {
  const value = reply.trim();
  if (!value) return browser();
  return findLanguage(value)?.name ?? value;
}

/** Shows the app in the language that goes with this reply language. */
export function applyInterfaceLanguage(reply: string) {
  const language = interfaceLanguage(reply);
  i18n.setLanguage(language);
  const code = findLanguage(language)?.code;
  if (code) document.documentElement.lang = code;
}

/** The reply language saved on this device, before any component runs (the sign-in screen). */
export function savedReplyLanguage(): string {
  try {
    const saved = JSON.parse(localStorage.getItem(LANGUAGE_KEY) ?? "{}");
    return typeof saved.reply === "string" ? saved.reply : "";
  } catch {
    return "";
  }
}

/** `t` for a component: it shows again when the language changes or translations arrive. */
export function useT() {
  const version = () => i18n.version;
  useSyncExternalStore(i18n.subscribe, version, version);
  return t;
}

/** The model is still translating some of the app's texts. */
export function useInterfaceTranslating(): boolean {
  const busy = () => i18n.busy;
  return useSyncExternalStore(i18n.subscribe, busy, busy);
}

/** Kept per device: two people following the same chat can each read it in their own language. */
export function useLanguagePrefs() {
  const [prefs, setPrefs] = useState<LanguagePrefs>(() => {
    const defaults: LanguagePrefs = { reply: "", translateTo: browserLanguage() };
    try {
      const saved = JSON.parse(localStorage.getItem(LANGUAGE_KEY) ?? "{}");
      return {
        reply: typeof saved.reply === "string" ? saved.reply : defaults.reply,
        translateTo: typeof saved.translateTo === "string" && saved.translateTo ? saved.translateTo : defaults.translateTo,
      };
    } catch {
      return defaults;
    }
  });
  const update = useCallback((changes: Partial<LanguagePrefs>) => {
    setPrefs((p) => {
      const next = { ...p, ...changes };
      try {
        localStorage.setItem(LANGUAGE_KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable: the choice just won't persist */
      }
      return next;
    });
  }, []);
  useEffect(() => applyInterfaceLanguage(prefs.reply), [prefs.reply]);
  return [prefs, update] as const;
}
