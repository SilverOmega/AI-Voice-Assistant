import { useEffect, useRef, useState } from "react";
import { useInterfaceTranslating, useT } from "../hooks/useLanguage";
import { findLanguage, languageLabel, MAX_LANGUAGE_CHARS, searchLanguages, validLanguageName } from "../lib/languages";
import { TranslateIcon } from "./icons";

interface Props {
  /** The reply language, also the app's; "" = the language you write or speak in. */
  value: string;
  onChange: (language: string) => void;
  disabled?: boolean;
}

const tidy = (name: string) => name.trim().replace(/\s+/g, " ");

/**
 * Next to the microphone: shows the language the assistant replies and talks in (and the app is
 * shown in), and opens a searchable list to change it. Any language that isn't listed can be
 * typed into the search.
 */
export function LanguageMenu({ value, onChange, disabled = false }: Props) {
  const t = useT();
  const translating = useInterfaceTranslating();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);

  // Close on a click or tap anywhere else.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  // On opening: an empty search, and the current language in view.
  useEffect(() => {
    if (!open) return;
    setQuery("");
    activeRef.current?.scrollIntoView({ block: "center" });
    // Phones would pop the keyboard over the list: focus the search only with a mouse.
    if (!window.matchMedia?.("(pointer: coarse)").matches) searchRef.current?.focus();
  }, [open]);

  const choose = (language: string) => {
    onChange(language);
    setOpen(false);
  };

  const listed = value ? findLanguage(value) : undefined;
  const short = !value ? t("Auto") : listed ? listed.native : value;
  const label = value ? languageLabel(value) : t("The language you write or speak in");
  const matches = searchLanguages(query);
  const typed = tidy(query);
  // A language that isn't in the list: offer it by the name typed.
  const offerTyped = typed.length > 0 && !findLanguage(typed) && validLanguageName(typed);

  const item = (active: boolean) =>
    `flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-700 ${
      active ? "font-medium text-indigo-600 dark:text-indigo-300" : ""
    }`;
  const check = (active: boolean) => <span className="w-4 shrink-0 text-center">{active ? "✓" : ""}</span>;

  return (
    <div ref={boxRef} className="relative" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t("Language: {language}", { language: label })}
        title={
          disabled
            ? t("Change the language when the reply is done")
            : t("Language: {language}. Click to change.", { language: label })
        }
        className={`flex max-w-[9rem] items-center gap-1 rounded-xl p-2 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800 ${
          value ? "text-indigo-600 dark:text-indigo-300" : "text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
        }`}
      >
        <TranslateIcon className={`shrink-0 ${translating ? "animate-pulse" : ""}`} />
        <span lang={listed?.code} className="hidden truncate text-xs font-medium sm:inline">
          {short}
        </span>
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t("Choose a language")}
          className="absolute bottom-full right-0 z-10 mb-2 flex max-h-[min(26rem,65vh)] w-72 flex-col rounded-xl border border-slate-200 bg-white shadow-lg sm:left-0 sm:right-auto dark:border-slate-700 dark:bg-slate-800"
        >
          <div className="border-b border-slate-100 p-2 dark:border-slate-700">
            <input
              ref={searchRef}
              type="search"
              value={query}
              maxLength={MAX_LANGUAGE_CHARS}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (matches.length > 0 && typed) choose(matches[0].name);
                else if (offerTyped) choose(typed);
              }}
              placeholder={t("Search languages")}
              aria-label={t("Search languages")}
              className="w-full rounded-lg border border-slate-200 bg-transparent px-2.5 py-1.5 text-sm outline-none focus:border-indigo-400 dark:border-slate-600"
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1">
            {!typed && (
              <button
                ref={!value ? activeRef : undefined}
                role="menuitemradio"
                aria-checked={!value}
                onClick={() => choose("")}
                className={item(!value)}
              >
                {check(!value)}
                <span className="min-w-0">
                  <span className="block">{t("Auto")}</span>
                  <span className="block text-xs font-normal text-slate-500">{t("Replies in the language you use")}</span>
                </span>
              </button>
            )}
            {matches.map((l) => {
              const active = listed?.name === l.name;
              return (
                <button
                  key={l.name}
                  ref={active ? activeRef : undefined}
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => choose(l.name)}
                  className={item(active)}
                >
                  {check(active)}
                  <span className="min-w-0 flex-1 truncate">{l.name}</span>
                  {l.native !== l.name && (
                    <span lang={l.code} className="shrink-0 text-xs font-normal text-slate-500">
                      {l.native}
                    </span>
                  )}
                </button>
              );
            })}
            {/* A language picked by hand earlier stays visible so it reads as chosen. */}
            {!typed && value && !listed && (
              <button ref={activeRef} role="menuitemradio" aria-checked onClick={() => choose(value)} className={item(true)}>
                {check(true)}
                <span className="min-w-0 truncate">{value}</span>
              </button>
            )}
            {offerTyped && (
              <button role="menuitem" onClick={() => choose(typed)} className={item(false)}>
                {check(false)}
                <span className="min-w-0 truncate">{t("Use “{language}”", { language: typed })}</span>
              </button>
            )}
            {typed && matches.length === 0 && !offerTyped && (
              <p className="px-3 py-2 text-xs text-slate-500">{t("Use letters only, like “Swiss German” or “Tagalog”.")}</p>
            )}
          </div>
          <p className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-500 dark:border-slate-700">
            {translating
              ? t("Translating the app with your language model… Texts show in English until they're ready.")
              : t(
                  "The app and the assistant's replies use this language on this device. Speaking a language other than English needs a multilingual speech model (see Settings → Language).",
                )}
          </p>
        </div>
      )}
    </div>
  );
}
