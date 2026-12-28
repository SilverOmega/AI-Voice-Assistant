import { useState } from "react";
import type { HealthState } from "../hooks/useHealth";
import { useT } from "../hooks/useLanguage";
import { api } from "../lib/api";
import { formatWhen } from "../lib/notify";
import { PLAN_TEMPLATES, type PlanTemplate } from "../lib/plans";
import type { CalendarEvent, Session } from "../lib/types";
import { ChevronDownIcon, DownloadIcon, GearIcon, PencilIcon, PlusIcon, PuzzleIcon, TrashIcon, XIcon } from "./icons";

interface Props {
  sessions: Session[];
  activeId: string | null;
  health: HealthState;
  open: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onPlan: (plan: PlanTemplate) => void;
  onPlugins: () => void;
  /** The Plugins screen is open. */
  pluginsOpen: boolean;
  /** A reply is streaming; a plan can't start until it ends. */
  busy: boolean;
  /** Sessions with a drafted task waiting for review. */
  needsReview: Set<string>;
  events: CalendarEvent[];
  onDeleteEvent: (id: string) => Promise<void>;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onSettings: () => void;
  /** On wide screens the sidebar stays on the left instead of being a drawer. */
  docked: boolean;
}

export function Sidebar(props: Props) {
  const { sessions, activeId, health, open, docked } = props;
  const t = useT();
  return (
    <>
      {open && <div className={`fixed inset-0 z-20 bg-black/40 ${docked ? "md:hidden" : ""}`} onClick={props.onClose} />}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-72 max-w-[85vw] flex-col border-r pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] border-slate-200 bg-slate-50 shadow-xl transition-[translate,visibility] dark:border-slate-800 dark:bg-slate-900 ${
          open ? "translate-x-0" : "invisible -translate-x-full"
        } ${docked ? "md:visible md:static md:z-auto md:max-w-none md:shrink-0 md:translate-x-0 md:shadow-none" : ""}`}
      >
        <div className="flex items-center justify-between px-4 py-4">
          <h1 className="text-base font-semibold tracking-tight">{t("Local Assistant")}</h1>
          <button
            className={`-mr-1 rounded p-2 ${docked ? "md:hidden" : ""}`}
            onClick={props.onClose}
            aria-label={t("Close sidebar")}
          >
            <XIcon />
          </button>
        </div>
        <div className="px-3">
          <button
            onClick={props.onNew}
            className="flex w-full items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-white dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <PlusIcon width={16} height={16} /> {t("New chat")}
          </button>
          <PlanMenu onPick={props.onPlan} busy={props.busy} />
          <button
            onClick={props.onPlugins}
            aria-pressed={props.pluginsOpen}
            className={`mt-2 flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${
              props.pluginsOpen
                ? "border-indigo-300 bg-indigo-100 dark:border-indigo-500/40 dark:bg-indigo-500/20"
                : "border-slate-300 hover:bg-white dark:border-slate-700 dark:hover:bg-slate-800"
            }`}
          >
            <PuzzleIcon width={16} height={16} /> {t("Plugins")}
          </button>
        </div>
        <nav className="mt-3 flex-1 space-y-0.5 overflow-y-auto px-2 pb-4" aria-label={t("Conversations")}>
          {sessions.length === 0 && (
            <p className="px-3 py-2 text-sm text-slate-500">{t("No conversations yet.")}</p>
          )}
          {sessions.map((s) => (
            <SessionRow
              key={s.id}
              session={s}
              active={s.id === activeId}
              needsReview={props.needsReview.has(s.id)}
              onSelect={() => props.onSelect(s.id)}
              onRename={(title) => props.onRename(s.id, title)}
              onDelete={() => props.onDelete(s.id)}
            />
          ))}
        </nav>
        {props.events.length > 0 && <Upcoming events={props.events} onDelete={props.onDeleteEvent} />}
        <div className="border-t border-slate-200 p-3 dark:border-slate-800">
          <div className="mb-2 space-y-1">
            <StatusDot label={t("Chat")} status={health.chat} />
            <StatusDot label={t("Voice")} status={health.voice} />
            <StatusDot label={t("Wake word")} status={health.wakeword} />
          </div>
          <button
            onClick={props.onSettings}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-slate-200 dark:hover:bg-slate-800"
          >
            <GearIcon width={16} height={16} /> {t("Settings")}
          </button>
        </div>
      </aside>
    </>
  );
}

function PlanMenu({ onPick, busy }: { onPick: (plan: PlanTemplate) => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const t = useT();
  return (
    <div className="mt-2" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="plan-suggestions"
        className="flex w-full items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-white dark:border-slate-700 dark:hover:bg-slate-800"
      >
        <PlusIcon width={16} height={16} /> {t("Plan")}
        <ChevronDownIcon width={14} height={14} className={`ml-auto text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul
          id="plan-suggestions"
          aria-label={t("Plan suggestions")}
          className="mt-1 space-y-0.5 rounded-lg border border-slate-200 bg-white p-1 shadow-sm dark:border-slate-700 dark:bg-slate-800"
        >
          {PLAN_TEMPLATES.map((plan) => (
            <li key={plan.id}>
              <button
                onClick={() => {
                  setOpen(false);
                  onPick(plan);
                }}
                disabled={busy}
                title={busy ? t("Wait for the current reply to finish, or stop it") : undefined}
                className="w-full rounded-md px-2.5 py-1.5 text-left hover:bg-slate-100 disabled:opacity-50 disabled:hover:bg-transparent dark:hover:bg-slate-700"
              >
                <span className="block text-sm">{t(plan.title)}</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">{t(plan.description)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Upcoming({ events, onDelete }: { events: CalendarEvent[]; onDelete: (id: string) => Promise<void> }) {
  const t = useT();
  return (
    <section className="border-t border-slate-200 px-2 py-2 dark:border-slate-800" aria-label={t("Upcoming events")}>
      <h2 className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Upcoming")}</h2>
      <ul className="max-h-40 space-y-0.5 overflow-y-auto">
        {events.slice(0, 6).map((e) => (
          <li key={e.id} className="group flex items-center rounded-lg px-3 py-1 text-sm hover:bg-slate-200/70 dark:hover:bg-slate-800">
            <div className="min-w-0 flex-1">
              <p className="truncate">{e.title}</p>
              <p className="text-xs text-slate-500">{formatWhen(e.start)}</p>
            </div>
            <div className="flex shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
              <a
                href={api.chatUrl(`/api/events/${e.id}/ics`)}
                className="rounded p-1 pointer-coarse:p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                aria-label={t("Add “{title}” to your calendar app", { title: e.title })}
                title={t("Add to calendar app (.ics)")}
              >
                <DownloadIcon width={14} height={14} />
              </a>
              <button
                className="rounded p-1 pointer-coarse:p-2 text-slate-500 hover:text-red-600"
                onClick={() => {
                  if (confirm(t("Remove “{title}” from your schedule?", { title: e.title }))) void onDelete(e.id);
                }}
                aria-label={t("Remove “{title}”", { title: e.title })}
              >
                <TrashIcon width={14} height={14} />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function StatusDot({ label, status }: { label: string; status: { ok: boolean; detail: string } | null }) {
  const t = useT();
  const color = status === null ? "bg-slate-400" : status.ok ? "bg-emerald-500" : "bg-amber-500";
  return (
    <div className="flex items-center gap-2 px-3 text-xs text-slate-600 dark:text-slate-400" title={status?.detail}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${color}`} />
      <span className="shrink-0">{label}</span>
      <span className="truncate opacity-70">{status?.detail ?? t("checking…")}</span>
    </div>
  );
}

function SessionRow(props: {
  session: Session;
  active: boolean;
  needsReview: boolean;
  onSelect: () => void;
  onRename: (title: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(props.session.title);

  const commit = async () => {
    setEditing(false);
    const next = title.trim();
    if (next && next !== props.session.title) await props.onRename(next);
    else setTitle(props.session.title);
  };

  if (editing) {
    return (
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") void commit();
          if (e.key === "Escape") {
            setTitle(props.session.title);
            setEditing(false);
          }
        }}
        className="w-full rounded-lg border border-indigo-400 bg-white px-3 py-2 text-sm outline-none dark:bg-slate-800"
      />
    );
  }

  return (
    <div
      className={`group flex items-center rounded-lg text-sm ${
        props.active ? "bg-indigo-100 dark:bg-indigo-500/20" : "hover:bg-slate-200/70 dark:hover:bg-slate-800"
      }`}
    >
      <button onClick={props.onSelect} className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left">
        <span className="truncate">{props.session.title === "New chat" ? t("New chat") : props.session.title}</span>
        {props.needsReview && (
          <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" title={t("A task is waiting for your review")} />
        )}
      </button>
      <div className="flex shrink-0 pr-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
        <button
          className="rounded p-1 pointer-coarse:p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white"
          onClick={() => {
            setTitle(props.session.title);
            setEditing(true);
          }}
          aria-label={t("Rename conversation")}
        >
          <PencilIcon width={14} height={14} />
        </button>
        <button
          className="rounded p-1 pointer-coarse:p-2 text-slate-500 hover:text-red-600"
          onClick={() => {
            if (confirm(t("Delete “{title}”?", { title: props.session.title }))) void props.onDelete();
          }}
          aria-label={t("Delete conversation")}
        >
          <TrashIcon width={14} height={14} />
        </button>
      </div>
    </div>
  );
}
