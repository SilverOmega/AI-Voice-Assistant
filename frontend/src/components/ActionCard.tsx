import { useState, type ReactNode } from "react";
import { useT } from "../hooks/useLanguage";
import { api } from "../lib/api";
import { tk, type Vars } from "../lib/i18n";
import type { Action, ActionKind, AutomationInfo, FileEdit } from "../lib/types";
import { BoltIcon, CalendarIcon, CodeIcon, DownloadIcon, FileIcon, MailIcon, PencilIcon } from "./icons";

export const KIND_LABELS: Record<ActionKind, { title: string; icon: typeof MailIcon }> = {
  email: { title: tk("Email"), icon: MailIcon },
  event: { title: tk("Calendar event"), icon: CalendarIcon },
  document: { title: tk("Document"), icon: FileIcon },
  workflow: { title: tk("Workflow"), icon: BoltIcon },
  code: { title: tk("Code run"), icon: CodeIcon },
  file_edit: { title: tk("File change"), icon: PencilIcon },
};

interface Props {
  action: Action;
  info: AutomationInfo | null;
  onApprove: (id: string, payload: Record<string, unknown>) => Promise<unknown>;
  onReject: (id: string) => Promise<void>;
}

type Fields = Record<string, string>;

/** Editable form values: address lists become comma-separated text. */
function toFields(payload: Record<string, unknown>): Fields {
  return Object.fromEntries(
    Object.entries(payload).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v ?? "")]),
  );
}

function toPayload(kind: ActionKind, fields: Fields, edits: FileEdit[]): Record<string, unknown> {
  if (kind === "file_edit") return { edits };
  if (kind !== "email") return fields;
  const list = (s = "") => s.split(/[,;\s]+/).filter(Boolean);
  return { ...fields, to: list(fields.to), cc: list(fields.cc) };
}

const COMPOSE_LABELS: Record<string, string> = { gmail: "Gmail", outlook: "Outlook", mail_app: tk("mail app") };

type T = (text: string, vars?: Vars) => string;

function approveLabel(kind: ActionKind, info: AutomationInfo | null, t: T): string {
  if (kind === "email") {
    const where = info?.email_delivery ?? "gmail";
    if (where === "smtp") return t("Approve & send");
    if (where === "drafts") return t("Approve & save to Drafts");
    return t("Approve & open in {app}", { app: t(COMPOSE_LABELS[where]) });
  }
  if (kind === "event") return t("Approve & add to schedule");
  if (kind === "document") return t("Approve & save");
  if (kind === "file_edit") return t("Approve & write the file");
  return t("Approve & run");
}

/** A drafted task. Nothing happens until the user presses Approve. */
export function ActionCard({ action, info, onApprove, onReject }: Props) {
  const t = useT();
  const [fields, setFields] = useState<Fields>(() => toFields(action.payload));
  const [edits, setEdits] = useState<FileEdit[]>(() => (action.payload.edits as FileEdit[] | undefined) ?? []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { icon: Icon } = KIND_LABELS[action.kind];
  const title = t(KIND_LABELS[action.kind].title);
  const editable = action.status === "pending" && !busy;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const field = (name: string, label: string, opts: { multiline?: boolean; type?: string; rows?: number } = {}) => {
    const common = {
      id: `${action.id}-${name}`,
      value: fields[name] ?? "",
      disabled: !editable,
      onChange: (e: { target: { value: string } }) => setFields((f) => ({ ...f, [name]: e.target.value })),
      className:
        "w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-indigo-400 disabled:bg-slate-50 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-300",
    };
    return (
      <label key={name} htmlFor={common.id} className="block">
        <span className="mb-0.5 block text-xs font-medium text-slate-500">{label}</span>
        {opts.multiline ? (
          <textarea {...common} rows={opts.rows ?? 5} className={`${common.className} resize-y`} />
        ) : (
          <input {...common} type={opts.type ?? "text"} />
        )}
      </label>
    );
  };

  let form: ReactNode = null;
  if (action.kind === "email") {
    form = [
      field("to", t("To (comma separated)")),
      field("cc", t("Cc")),
      field("subject", t("Subject")),
      field("body", t("Message"), { multiline: true, rows: 7 }),
    ];
  } else if (action.kind === "event") {
    form = [
      field("title", t("Title")),
      <div key="when" className="grid grid-cols-2 gap-2">
        {field("start", t("Starts"), { type: "datetime-local" })}
        {field("end", t("Ends (empty = 1 hour)"), { type: "datetime-local" })}
      </div>,
      field("location", t("Location")),
      field("notes", t("Notes"), { multiline: true, rows: 2 }),
    ];
  } else if (action.kind === "document") {
    form = [field("title", t("Title")), field("content", t("Content (Markdown)"), { multiline: true, rows: 12 })];
  } else if (action.kind === "code") {
    form = [
      fields.purpose ? (
        <p key="purpose" className="text-sm text-slate-600 dark:text-slate-300">
          {fields.purpose}
        </p>
      ) : null,
      field("code", t("Python code (runs in a sandbox: no internet, none of your files)"), { multiline: true, rows: 10 }),
      field("stdin", t("Input for the program (optional)"), { multiline: true, rows: 2 }),
    ];
  } else if (action.kind === "file_edit") {
    const path = String(action.payload.path ?? "");
    form = [
      <p key="path" className="font-mono text-sm">
        {action.payload.create ? `${t("New file")} ` : ""}
        {path}
      </p>,
      <Diff key="diff" text={String(action.payload.diff ?? "")} />,
      action.status === "pending" &&
        edits.map((edit, i) => (
          <label key={`edit-${i}`} className="block">
            <span className="mb-0.5 block text-xs font-medium text-slate-500">
              {edits.length > 1
                ? t("Change {number}: new text (edit before approving if you like)", { number: i + 1 })
                : t("New text (edit before approving if you like)")}
            </span>
            <textarea
              value={edit.new}
              disabled={!editable}
              rows={Math.min(12, edit.new.split("\n").length + 1)}
              onChange={(e) => setEdits((list) => list.map((x, j) => (j === i ? { ...x, new: e.target.value } : x)))}
              className="w-full resize-y rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-900"
            />
          </label>
        )),
    ];
  } else {
    form = [
      <label key="workflow" className="block">
        <span className="mb-0.5 block text-xs font-medium text-slate-500">{t("Workflow")}</span>
        <select
          value={fields.workflow ?? ""}
          disabled={!editable}
          onChange={(e) => setFields((f) => ({ ...f, workflow: e.target.value }))}
          className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
        >
          {(info?.workflows ?? [fields.workflow]).map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>
      </label>,
      field("input", t("Input"), { multiline: true, rows: 3 }),
    ];
  }

  return (
    <div className="flex justify-start">
      <section
        aria-label={t("{task} for review", { task: title })}
        className={`w-full max-w-[85%] rounded-2xl border px-4 py-3 ${
          action.status === "pending"
            ? "border-amber-300 bg-amber-50/60 dark:border-amber-500/40 dark:bg-amber-500/5"
            : "border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50"
        }`}
      >
        <header className="mb-2 flex items-center gap-2 text-sm font-medium">
          <Icon width={16} height={16} />
          {title}
          <StatusBadge status={action.status} />
        </header>

        {action.status === "drafting" ? (
          <p className="flex items-center gap-2 py-2 text-sm text-slate-600 dark:text-slate-400">
            <span className="block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
            {t("Drafting… you'll review it before anything is sent or saved.")}
          </p>
        ) : action.status === "rejected" ? (
          <p className="text-sm text-slate-500">{t("Rejected. Nothing was sent or saved.")}</p>
        ) : (
          <div className="space-y-2">{form}</div>
        )}

        {(problem || (action.status === "pending" && action.error)) && (
          <p role="alert" className="mt-2 rounded-md bg-red-100 px-2 py-1 text-sm text-red-700 dark:bg-red-900/40 dark:text-red-300">
            {problem ?? action.error}
          </p>
        )}

        {action.status === "pending" && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              onClick={() => run(() => onApprove(action.id, toPayload(action.kind, fields, edits)))}
              disabled={busy}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {busy ? t("Working…") : approveLabel(action.kind, info, t)}
            </button>
            <button
              onClick={() => run(() => onReject(action.id))}
              disabled={busy}
              className="rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-200 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              {t("Reject")}
            </button>
            <span className="text-xs text-slate-500">{t("Nothing happens until you approve.")}</span>
          </div>
        )}

        {action.status === "done" && action.kind === "code" && action.result && <RunOutput result={action.result} />}

        {action.status === "done" && action.result && (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
            <span className="text-emerald-700 dark:text-emerald-400">✓ {action.result.message}</span>
            {action.result.download_url && (
              <a
                href={api.chatUrl(action.result.download_url)}
                className="inline-flex items-center gap-1 text-indigo-600 hover:underline dark:text-indigo-400"
              >
                <DownloadIcon width={14} height={14} />
                {action.kind === "event" ? t("Add to calendar app (.ics)") : t("Download .md")}
              </a>
            )}
            {action.result.drafts_url && (
              <a
                href={action.result.drafts_url}
                target="_blank"
                rel="noreferrer"
                className="text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {t("Open Gmail Drafts")}
              </a>
            )}
            {Object.entries(action.result.compose_urls ?? (action.result.open_url ? { mail_app: action.result.open_url } : {})).map(
              ([where, url]) => (
                <a
                  key={where}
                  href={url}
                  target={url.startsWith("mailto:") ? undefined : "_blank"}
                  rel="noreferrer"
                  className="text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {t("Open in {app}", { app: t(COMPOSE_LABELS[where] ?? where) })}
                </a>
              ),
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function StatusBadge({ status }: { status: Action["status"] }) {
  const t = useT();
  const styles: Record<Action["status"], [string, string]> = {
    drafting: [t("Drafting"), "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200"],
    pending: [t("Needs your review"), "bg-amber-200 text-amber-900 dark:bg-amber-500/30 dark:text-amber-200"],
    running: [t("Running"), "bg-indigo-100 text-indigo-800 dark:bg-indigo-500/30 dark:text-indigo-200"],
    done: [t("Done"), "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"],
    rejected: [t("Rejected"), "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"],
  };
  const [label, cls] = styles[status];
  return <span className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>{label}</span>;
}

/** A unified diff, with added and removed lines coloured. */
function Diff({ text }: { text: string }) {
  if (!text) return null;
  const lines = text.split("\n").filter((line) => !line.startsWith("---") && !line.startsWith("+++"));
  return (
    <pre className="max-h-80 overflow-auto rounded-md bg-white p-2 font-mono text-xs leading-5 dark:bg-slate-900">
      {lines.map((line, i) => (
        <div
          key={i}
          className={
            line.startsWith("+")
              ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300"
              : line.startsWith("-")
                ? "bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300"
                : line.startsWith("@@")
                  ? "text-slate-400"
                  : ""
          }
        >
          {line || " "}
        </div>
      ))}
    </pre>
  );
}

/** What an approved code run printed. */
function RunOutput({ result }: { result: NonNullable<Action["result"]> }) {
  const t = useT();
  const out = result.stdout ?? "";
  const err = result.stderr ?? "";
  return (
    <div className="mt-3 space-y-1.5">
      <pre className="max-h-72 overflow-auto rounded-md bg-slate-900 p-2 font-mono text-xs text-slate-100">
        {out || (err ? "" : t("(no output)"))}
        {err && <span className="text-red-300">{out ? "\n" : ""}{err}</span>}
      </pre>
      {result.truncated && <p className="text-xs text-slate-500">{t("The output was cut off: it was too long.")}</p>}
    </div>
  );
}
