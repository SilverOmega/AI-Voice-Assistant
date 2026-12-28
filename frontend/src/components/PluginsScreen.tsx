import { useEffect, useRef, useState, type ComponentType, type SVGProps } from "react";
import { useT } from "../hooks/useLanguage";
import { api } from "../lib/api";
import { tk } from "../lib/i18n";
import {
  buildPlugins,
  filterPlugins,
  pluginByline,
  type Plugin,
  type PluginExample,
  type PluginIcon,
  type PluginSources,
  type PluginTab,
} from "../lib/plugins";
import {
  ArrowRightIcon,
  BellIcon,
  BoltIcon,
  CalendarIcon,
  CheckBadgeIcon,
  ChevronDownIcon,
  CodeIcon,
  DotsIcon,
  FileIcon,
  FolderIcon,
  GlobeIcon,
  MailIcon,
  PlayIcon,
  PlusIcon,
  RepoIcon,
  SearchIcon,
  TeamIcon,
  XIcon,
} from "./icons";

const ICONS: Record<PluginIcon, ComponentType<SVGProps<SVGSVGElement>>> = {
  globe: GlobeIcon,
  repo: RepoIcon,
  mail: MailIcon,
  calendar: CalendarIcon,
  bell: BellIcon,
  play: PlayIcon,
  folder: FolderIcon,
  bolt: BoltIcon,
  team: TeamIcon,
  file: FileIcon,
  code: CodeIcon,
  search: SearchIcon,
};

const TABS: { id: PluginTab; label: string }[] = [
  { id: "all", label: tk("All") },
  { id: "connector", label: tk("Connectors") },
  { id: "skill", label: tk("Skills") },
];

/** "Your plugins" shows this many before "Show all". */
const SHORT_LIST = 5;

const MENU =
  "absolute right-0 z-10 mt-1 rounded-xl border border-slate-200 bg-white p-1 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-800";
const MENU_ITEM = "w-full rounded-lg px-3 py-2 text-left hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-700";

interface Props {
  open: boolean;
  onClose: () => void;
  /** A reply is streaming; an example can't start until it ends. */
  busy: boolean;
  /** Start a new chat with an example prompt. */
  onTry: (example: PluginExample) => void;
}

/** The connectors and skills set up on this server, opened from the sidebar's Plugins button. */
export function PluginsScreen({ open, onClose, busy, onTry }: Props) {
  const t = useT();
  const [sources, setSources] = useState<PluginSources | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<PluginTab>("all");
  const [showAll, setShowAll] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  /** The open menu: "add", or a plugin's id for its ⋯ menu. */
  const [menu, setMenu] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setError(null);
    Promise.all([api.getConfig(), api.automationInfo(), api.listAgents()]).then(
      ([config, automation, agents]) => live && setSources({ config, automation, agents }),
      (err: Error) => live && setError(t("Could not load plugins: {message}", { message: err.message })),
    );
    return () => {
      live = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (menu) setMenu(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, menu, onClose]);

  // Close the open menu on a click or tap anywhere else (its own button toggles it).
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [menu]);

  if (!open) return null;

  // Built on every render, so the texts follow the app's language.
  const plugins: Plugin[] | null = sources ? buildPlugins(sources) : null;
  const matching = plugins ? filterPlugins(plugins, query, tab) : [];
  const ready = matching.filter((p) => p.ready);
  const listed = showAll ? [...ready, ...matching.filter((p) => !p.ready)] : ready.slice(0, SHORT_LIST);
  const hidden = matching.length - listed.length;
  const notSetUp = plugins?.filter((p) => !p.ready) ?? [];
  const examples = ready.filter((p) => p.example);

  const toggleMenu = (id: string) => setMenu((m) => (m === id ? null : id));
  const tryExample = (p: Plugin) => {
    setMenu(null);
    if (p.example) onTry(p.example);
  };
  const reveal = (p: Plugin) => {
    setMenu(null);
    setQuery("");
    setTab("all");
    setShowAll(true);
    setExpanded(p.id);
    requestAnimationFrame(() => document.getElementById(`plugin-${p.id}`)?.scrollIntoView({ block: "center" }));
  };

  return (
    <section
      aria-label={t("Plugins")}
      className="absolute inset-0 z-20 overflow-y-auto overscroll-contain bg-white dark:bg-slate-900"
    >
      <div className="mx-auto w-full max-w-4xl px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 font-serif text-3xl tracking-tight">{t("Plugins")}</h2>
          <button
            onClick={onClose}
            autoFocus
            aria-label={t("Close plugins")}
            title={t("Back to the chat")}
            className="-mr-1 rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <XIcon />
          </button>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <label className="flex min-w-48 flex-1 items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-500 focus-within:ring-2 focus-within:ring-sky-300 dark:bg-slate-800">
            <SearchIcon width={16} height={16} className="shrink-0" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Search")}
              aria-label={t("Search plugins")}
              className="min-w-0 flex-1 bg-transparent text-slate-900 outline-none placeholder:text-slate-500 dark:text-slate-100"
            />
          </label>
          <div role="tablist" aria-label={t("Kind")} className="flex rounded-lg border border-slate-200 p-0.5 text-sm dark:border-slate-700">
            {TABS.map((item) => (
              <button
                key={item.id}
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={`rounded-md px-3 py-1 ${
                  tab === item.id
                    ? "bg-slate-100 font-medium dark:bg-slate-800"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                {t(item.label)}
              </button>
            ))}
          </div>
          <div ref={menu === "add" ? menuRef : undefined} className="relative">
            <button
              onClick={() => toggleMenu("add")}
              aria-expanded={menu === "add"}
              aria-haspopup="menu"
              className="flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
            >
              {t("Add")} <ChevronDownIcon width={14} height={14} />
            </button>
            {menu === "add" && (
              <div role="menu" className={`${MENU} w-80`}>
                <p className="px-3 pt-2 pb-1 text-xs text-slate-500 dark:text-slate-400">
                  {notSetUp.length
                    ? t("Not set up yet. They're turned on in the server's settings.")
                    : t("Everything this assistant offers is set up.")}
                </p>
                {notSetUp.map((p) => (
                  <button key={p.id} role="menuitem" onClick={() => reveal(p)} className={`${MENU_ITEM} flex items-start gap-3`}>
                    <PluginTile plugin={p} small />
                    <span className="min-w-0">
                      <span className="block font-medium">{p.name}</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">{p.setup}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {error && <p className="mt-6 text-sm text-amber-600 dark:text-amber-400">{error}</p>}
        {!plugins && !error && <p className="mt-6 text-sm text-slate-500">{t("Loading…")}</p>}

        {plugins && (
          <>
            <div className="mt-8 flex items-center justify-between">
              <h3 className="font-medium">{showAll ? t("All plugins") : t("Your plugins")}</h3>
              {(hidden > 0 || showAll) && (
                <button
                  onClick={() => setShowAll((s) => !s)}
                  className="flex items-center gap-1 text-sm text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
                >
                  {showAll ? t("Show yours") : t("Show all")} <ArrowRightIcon width={14} height={14} />
                </button>
              )}
            </div>
            {listed.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                {query.trim()
                  ? t("No plugins match “{query}”.", { query: query.trim() })
                  : t("None set up yet. Use Add to see what's available.")}
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
                {listed.map((p) => (
                  <li key={p.id} id={`plugin-${p.id}`} className="py-3">
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => setExpanded((id) => (id === p.id ? null : p.id))}
                        aria-expanded={expanded === p.id}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <PluginTile plugin={p} />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate font-medium">{p.name}</span>
                            <ReadyMark plugin={p} />
                          </span>
                          <span className="block truncate text-sm text-slate-500 dark:text-slate-400">{pluginByline(p)}</span>
                        </span>
                      </button>
                      <div ref={menu === p.id ? menuRef : undefined} className="relative shrink-0">
                        <button
                          onClick={() => toggleMenu(p.id)}
                          aria-expanded={menu === p.id}
                          aria-haspopup="menu"
                          aria-label={t("More for {name}", { name: p.name })}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          <DotsIcon width={18} height={18} />
                        </button>
                        {menu === p.id && (
                          <div role="menu" className={`${MENU} w-48`}>
                            {p.ready && p.example && (
                              <button
                                role="menuitem"
                                onClick={() => tryExample(p)}
                                disabled={busy}
                                title={busy ? t("Wait for the current reply to finish, or stop it") : undefined}
                                className={MENU_ITEM}
                              >
                                {t("Try it in a new chat")}
                              </button>
                            )}
                            <button
                              role="menuitem"
                              onClick={() => {
                                setMenu(null);
                                setExpanded((id) => (id === p.id ? null : p.id));
                              }}
                              className={MENU_ITEM}
                            >
                              {expanded === p.id ? t("Hide details") : t("Details")}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    {expanded === p.id && <Details plugin={p} />}
                  </li>
                ))}
              </ul>
            )}

            {examples.length > 0 && (
              <>
                <h3 className="mt-10 font-medium">{t("Example prompts")}</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {examples.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-col rounded-xl border border-slate-200 p-4 dark:border-slate-800"
                    >
                      <p className="text-sm leading-relaxed">“{p.example!.prompt}”</p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t("From {name}", { name: p.name })}</p>
                      <div className="mt-auto flex items-center gap-2 pt-4">
                        <PluginTile plugin={p} small />
                        <span className="truncate text-sm font-medium">{p.name}</span>
                        <ReadyMark plugin={p} />
                        <button
                          onClick={() => tryExample(p)}
                          disabled={busy}
                          aria-label={t("Try “{prompt}” in a new chat", { prompt: p.example!.prompt })}
                          title={busy ? t("Wait for the current reply to finish, or stop it") : t("Try it in a new chat")}
                          className="ml-auto rounded-lg bg-slate-100 p-1.5 text-slate-700 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          <PlusIcon width={16} height={16} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function PluginTile({ plugin, small = false }: { plugin: Plugin; small?: boolean }) {
  const Icon = ICONS[plugin.icon];
  const size = small ? 14 : 18;
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-lg ${small ? "h-6 w-6" : "h-9 w-9"} ${
        plugin.kind === "connector"
          ? "bg-sky-50 text-sky-500 dark:bg-sky-500/15 dark:text-sky-300"
          : "bg-indigo-50 text-indigo-500 dark:bg-indigo-500/15 dark:text-indigo-300"
      } ${plugin.ready ? "" : "opacity-60"}`}
    >
      <Icon width={size} height={size} />
    </span>
  );
}

function ReadyMark({ plugin }: { plugin: Plugin }) {
  const t = useT();
  return plugin.ready ? (
    <span className="shrink-0 text-slate-500" title={t("Set up")}>
      <CheckBadgeIcon width={15} height={15} />
      <span className="sr-only">{t("Set up")}</span>
    </span>
  ) : (
    <span className="shrink-0 rounded-full bg-amber-100 px-1.5 text-xs text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
      {t("Not set up")}
    </span>
  );
}

function Details({ plugin }: { plugin: Plugin }) {
  const t = useT();
  return (
    <div className="mt-2 ml-12 space-y-1 text-sm text-slate-600 dark:text-slate-300">
      <p>{plugin.description}</p>
      {plugin.detail && <p className="text-slate-500 dark:text-slate-400">{t("Here: {detail}", { detail: plugin.detail })}</p>}
      {plugin.tools && plugin.tools.length > 0 && (
        <p className="text-slate-500 dark:text-slate-400">{t("Can use: {tools}", { tools: plugin.tools.join(", ") })}</p>
      )}
      {!plugin.ready && plugin.setup && <p className="text-amber-700 dark:text-amber-400">{t("To set it up: {steps}", { steps: plugin.setup })}</p>}
    </div>
  );
}
