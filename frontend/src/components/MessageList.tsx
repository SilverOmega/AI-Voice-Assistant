import { isValidElement, useEffect, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useT } from "../hooks/useLanguage";
import { api } from "../lib/api";
import { describeFile } from "../lib/files";
import type { Action, AutomationInfo, Message } from "../lib/types";
import { ActionCard, KIND_LABELS } from "./ActionCard";
import { AgentTrace } from "./AgentTrace";
import { FileIcon, MicIcon, PlayIcon, TranslateIcon } from "./icons";
import { MessageTranslation, SelectionTranslator } from "./Translate";
import { WebSources } from "./WebSources";

interface Props {
  messages: Message[];
  actions: Action[];
  automation: AutomationInfo | null;
  onApprove: (id: string, payload: Record<string, unknown>) => Promise<unknown>;
  onReject: (id: string) => Promise<void>;
  emptyHint: string;
  /** The language this device's reader translates messages into. */
  translateTo: string;
  onTranslateTo: (language: string) => void;
  /** Ask about a related topic from a web search; undefined while a reply is being written. */
  onAsk?: (topic: string) => void;
  /** Turn a Python code block into a code run to review; undefined when no sandbox is set up. */
  onRunCode?: (code: string, language: string) => void;
}

type Item = { at: string; message: Message } | { at: string; action: Action };

export function MessageList({
  messages,
  actions,
  automation,
  onApprove,
  onReject,
  emptyHint,
  translateTo,
  onTranslateTo,
  onAsk,
  onRunCode,
}: Props) {
  const t = useT();
  const endRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const last = messages[messages.length - 1];
  const items: Item[] = [
    ...messages.map((message) => ({ at: message.created_at, message })),
    ...actions.map((action) => ({ at: action.created_at, action })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const lastAction = actions[actions.length - 1];

  // Follow the stream, but don't yank the view if the user scrolled up to read.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (nearBottom || last?.role === "user") endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, last?.content, last?.role, last?.searching, last?.web, last?.agent, actions.length, lastAction?.status]);
  // A helper's draft carries the user's message as its instruction: don't show that message twice.
  const said = new Set(messages.filter((m) => m.role === "user").map((m) => m.content.trim()));

  if (items.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center text-slate-500">
        <div>
          <p className="text-lg font-medium text-slate-700 dark:text-slate-300">{t("How can I help?")}</p>
          <p className="mt-1 text-sm">{emptyHint}</p>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="flex-1 overflow-y-auto" aria-live="polite">
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-6">
        {items.map((item) =>
          "message" in item ? (
            <MessageBubble
              key={item.message.id}
              message={item.message}
              translateTo={translateTo}
              onAsk={onAsk}
              onRunCode={onRunCode}
            />
          ) : (
            <div key={item.action.id} className="space-y-2">
              {!said.has(item.action.instruction.trim()) && <TaskRequest action={item.action} />}
              <ActionCard
                key={`${item.action.id}:${item.action.status}`}
                action={item.action}
                info={automation}
                onApprove={onApprove}
                onReject={onReject}
              />
            </div>
          ),
        )}
        <div ref={endRef} />
      </div>
      <SelectionTranslator containerRef={containerRef} target={translateTo} onTarget={onTranslateTo} />
    </div>
  );
}

function MessageBubble({
  message,
  translateTo,
  onAsk,
  onRunCode,
}: {
  message: Message;
  translateTo: string;
  onAsk?: (topic: string) => void;
  onRunCode?: (code: string, language: string) => void;
}) {
  const t = useT();
  const isUser = message.role === "user";
  const thinking = message.pending && !message.content && !message.error;
  const [translated, setTranslated] = useState(false);
  const canTranslate = !message.pending && message.content.trim().length > 0;
  return (
    <div className={`group flex flex-col ${isUser ? "items-end" : "items-start"}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${
          isUser
            ? "bg-sky-500 text-white"
            : "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100"
        }`}
      >
        {message.source === "voice" && (
          <div className={`mb-1 flex items-center gap-1 text-[11px] ${isUser ? "text-sky-100" : "text-slate-500"}`}>
            <MicIcon width={11} height={11} /> {t("voice")}
          </div>
        )}
        <MessageImages message={message} />
        <MessageFiles message={message} />
        {thinking ? (
          <TypingDots />
        ) : isUser ? (
          message.content && <p className="whitespace-pre-wrap break-words">{message.content}</p>
        ) : (
          <div className="markdown break-words">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={onRunCode && !message.pending ? runnableBlocks(onRunCode, t) : undefined}
            >
              {message.content}
            </ReactMarkdown>
            {message.pending && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-current align-middle" />}
          </div>
        )}
        {message.error && (
          <p className="mt-2 rounded-md bg-red-100 px-2 py-1 text-sm text-red-700 dark:bg-red-900/40 dark:text-red-300">
            {message.error}
          </p>
        )}
        {canTranslate && (
          <MessageTranslation
            text={message.content}
            target={translateTo}
            markdown={!isUser}
            tone={isUser ? "user" : "assistant"}
            open={translated}
          />
        )}
      </div>
      {canTranslate && (
        <button
          onClick={() => setTranslated((on) => !on)}
          aria-pressed={translated}
          title={translated ? t("Hide the translation") : t("Translate into {language}", { language: translateTo })}
          className={`mt-0.5 flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:opacity-100 pointer-coarse:py-1 pointer-coarse:text-xs pointer-coarse:opacity-100 dark:hover:bg-slate-800 dark:hover:text-slate-200 ${
            translated ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
        >
          <TranslateIcon width={11} height={11} />
          {translated ? t("Show original only") : t("Translate")}
        </button>
      )}
      {!isUser && <AgentTrace trace={message.agent} pending={message.pending} />}
      {!isUser && <WebSources web={message.web} searching={message.searching} onAsk={onAsk} />}
    </div>
  );
}

const RUNNABLE = new Set(["python", "py", "python3"]);

/** Code blocks in replies; Python ones get a Run button that drafts a code run for review. */
function runnableBlocks(onRun: (code: string, language: string) => void, t: (text: string) => string): Components {
  return {
    pre({ children, node: _node, ...rest }) {
      const code = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children.props : null;
      const language = /language-(\w+)/.exec(code?.className ?? "")?.[1]?.toLowerCase() ?? "";
      const text = typeof code?.children === "string" ? code.children.replace(/\n$/, "") : "";
      return (
        <div className="group/code relative">
          <pre {...rest}>{children}</pre>
          {RUNNABLE.has(language) && text && (
            <button
              onClick={() => onRun(text, "python")}
              title={t("Run this code in the sandbox (you'll review it first)")}
              className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-md bg-slate-700/80 px-2 py-0.5 text-[11px] text-white opacity-0 hover:bg-slate-600 focus-visible:opacity-100 group-hover/code:opacity-100 pointer-coarse:opacity-100"
            >
              <PlayIcon width={10} height={10} /> {t("Run")}
            </button>
          )}
        </div>
      );
    },
  };
}

/** What the user asked for, shown like their message. */
function TaskRequest({ action }: { action: Action }) {
  const t = useT();
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl bg-sky-500 px-4 py-2.5 text-white">
        <div className="mb-1 text-[11px] text-sky-100">{t("Task")} · {t(KIND_LABELS[action.kind].title).toLowerCase()}</div>
        <p className="whitespace-pre-wrap break-words">{action.instruction}</p>
      </div>
    </div>
  );
}

function MessageImages({ message }: { message: Message }) {
  const t = useT();
  const urls = message.previews ?? (message.images ?? []).map((img) => api.imageUrl(img.id));
  if (urls.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-2 ${message.content ? "mb-2" : ""} ${urls.length === 1 ? "" : "max-w-sm"}`}>
      {urls.map((url, i) => (
        <a key={url} href={url} target="_blank" rel="noreferrer" title={t("Open full size")}>
          <img
            src={url}
            alt={t("Attached picture {number}", { number: i + 1 })}
            loading="lazy"
            className={`rounded-lg object-cover ${urls.length === 1 ? "max-h-64 max-w-full" : "h-32 w-32"}`}
          />
        </a>
      ))}
    </div>
  );
}

/** Attached documents, as chips that download the original file. */
function MessageFiles({ message }: { message: Message }) {
  const t = useT();
  const files = message.files ?? [];
  if (files.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-2 ${message.content ? "mb-2" : ""}`}>
      {files.map((f) => (
        <a
          key={f.id}
          href={api.fileUrl(f)}
          download={f.name}
          title={t("Download {name}", { name: f.name })}
          className="flex max-w-[16rem] items-center gap-2 rounded-lg bg-white/15 px-2.5 py-1.5 hover:bg-white/25"
        >
          <FileIcon width={18} height={18} className="shrink-0" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{f.name}</span>
            <span className="block truncate text-xs text-sky-100">{describeFile(f)}</span>
          </span>
        </a>
      ))}
    </div>
  );
}

function TypingDots() {
  const t = useT();
  return (
    <span className="flex gap-1 py-2" aria-label={t("Assistant is thinking")}>
      {[0, 150, 300].map((d) => (
        <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: `${d}ms` }} />
      ))}
    </span>
  );
}
