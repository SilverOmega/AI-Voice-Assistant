import { t, tk } from "./i18n";
import type { AgentInfo, AgentMode, AutomationInfo, ChatConfig } from "./types";

export type PluginKind = "connector" | "skill";
export type PluginTab = "all" | PluginKind;

export type PluginIcon =
  | "globe"
  | "repo"
  | "mail"
  | "calendar"
  | "bell"
  | "play"
  | "folder"
  | "bolt"
  | "team"
  | "file"
  | "code"
  | "search";

/** A prompt to try a plugin with, sent as the first message of a new chat. */
export interface PluginExample {
  prompt: string;
  /** Look the question up on the web for this message. */
  search?: boolean;
  /** Let the helpers work on this message. */
  agents?: boolean;
}

/** Something the assistant can reach (a connector) or a helper it can hand work to (a skill). */
export interface Plugin {
  id: string;
  name: string;
  kind: PluginKind;
  /** Who provides it: "Built in", "SearXNG", "GitHub", … */
  by: string;
  description: string;
  /** Set up and usable on this server. */
  ready: boolean;
  /** How it is set up here, e.g. "Saves drafts" or "SMS to +84••••567". */
  detail?: string;
  /** How to turn it on, for one that isn't ready. */
  setup?: string;
  /** Tools a skill can use, in plain words. */
  tools?: string[];
  example?: PluginExample;
  icon: PluginIcon;
}

export interface PluginSources {
  config: ChatConfig;
  automation: AutomationInfo;
  agents: { mode: AgentMode; agents: AgentInfo[] };
}

const BUILT_IN = tk("Built in");

const EMAIL_DELIVERY: Record<AutomationInfo["email_delivery"], string> = {
  smtp: tk("Sends through your mail server"),
  drafts: tk("Saves to your Drafts folder"),
  gmail: tk("Opens a Gmail draft"),
  outlook: tk("Opens an Outlook draft"),
  mail_app: tk("Opens your mail app"),
};

const SEARCH_ENGINES: Record<string, string> = { searxng: "SearXNG", brave: "Brave" };

const SKILL_ICONS: Record<string, PluginIcon> = {
  researcher: "search",
  code_researcher: "repo",
  documents: "file",
  tasks: "calendar",
  coder: "code",
};

/** Example prompts for the helpers. The code researcher's is on the GitHub connector. */
function skillExample(name: string, automation: AutomationInfo): PluginExample | undefined {
  switch (name) {
    case "researcher":
      return { prompt: t("Find out what's new in electric cars this month, with sources."), agents: true, search: true };
    case "tasks":
      return { prompt: t("Add a dentist appointment next Tuesday at 9 am to my schedule."), agents: true };
    case "coder":
      return automation.project
        ? { prompt: t("Look through my project folder and tell me what it does and how it's organized."), agents: true }
        : { prompt: t("Write a Python function that checks whether a word is a palindrome, and test it."), agents: true };
    default:
      return undefined;
  }
}

/** "read_repo_file" -> "read repo file" */
export function toolLabel(tool: string): string {
  return tool.replace(/_/g, " ");
}

/** The connectors and skills on this server, from its settings and its list of helpers. */
export function buildPlugins({ config, automation, agents }: PluginSources): Plugin[] {
  const helpersOn = agents.mode !== "off";
  const helperNames = new Set(agents.agents.map((a) => a.name));
  const search = config.web_search;
  const channels = automation.notify_channels;
  const workflows = automation.workflows;

  const connectors: Plugin[] = [
    {
      id: "web-search",
      name: t("Web search"),
      kind: "connector",
      by: SEARCH_ENGINES[search] ?? (search || "SearXNG"),
      description: t("Looks questions up on the web before answering, with links to read more."),
      ready: search !== "",
      setup: t("Turn on web search in the server's .env file (WEB_SEARCH)."),
      example: { prompt: t("What are today's top technology news stories?"), search: true },
      icon: "globe",
    },
    {
      id: "github",
      name: "GitHub",
      kind: "connector",
      by: "GitHub",
      description: t("Reads public code repositories: recent commits, what changed, and source files."),
      ready: helpersOn && helperNames.has("code_researcher"),
      setup: helpersOn
        ? t("Turn on GitHub lookups in the server's .env file (GITHUB_LOOKUP).")
        : t("Turn on helpers in the server's .env file (AGENT_MODE)."),
      example: { prompt: t("What changed in the latest commit of the fastapi/fastapi repository?"), agents: true },
      icon: "repo",
    },
    {
      id: "email",
      name: t("Email"),
      kind: "connector",
      by: BUILT_IN,
      description: t("Drafts emails for you to review. Nothing is sent until you approve it."),
      ready: true,
      detail: t(EMAIL_DELIVERY[automation.email_delivery]),
      icon: "mail",
    },
    {
      id: "schedule",
      name: t("Schedule"),
      kind: "connector",
      by: BUILT_IN,
      description: t("Keeps your events, reminds you before they start, and exports them to your calendar app."),
      ready: true,
      icon: "calendar",
    },
    {
      id: "phone",
      name: t("Phone notifications"),
      kind: "connector",
      by: "ntfy · Twilio",
      description: t("Sends reminders and review requests to your phone."),
      ready: channels.length > 0,
      detail: channels.join(", ") || undefined,
      setup: t("Add an ntfy topic or a Twilio account in the server's .env file (NTFY_TOPIC or TWILIO_*)."),
      icon: "bell",
    },
    {
      id: "sandbox",
      name: t("Code sandbox"),
      kind: "connector",
      by: BUILT_IN,
      description: t("Runs Python you approve in a locked-down sandbox and shows the result."),
      ready: automation.code_runs,
      setup: t("Run the app with Docker, or set SANDBOX_URL on Linux or macOS."),
      icon: "play",
    },
    {
      id: "project",
      name: t("Project folder"),
      kind: "connector",
      by: BUILT_IN,
      description: t("Lets the coder read a folder of yours and change files after you approve each change."),
      ready: automation.project,
      setup: t("Choose a folder in the server's .env file (PROJECT_DIR)."),
      icon: "folder",
    },
    {
      id: "workflows",
      name: t("Workflows"),
      kind: "connector",
      by: "Webhooks",
      description: t("Starts your own automations, such as n8n or Zapier flows, after you approve each run."),
      ready: workflows.length > 0,
      detail: workflows.join(", ") || undefined,
      setup: t("List your webhooks in the server's .env file (WORKFLOWS)."),
      icon: "bolt",
    },
  ];

  const skills: Plugin[] = agents.agents.map((a) => ({
    id: `skill-${a.name}`,
    name: t(a.title),
    kind: "skill",
    by: BUILT_IN,
    description: t(a.description),
    ready: helpersOn,
    setup: t("Turn on helpers in the server's .env file (AGENT_MODE)."),
    tools: a.tools.map(toolLabel),
    example: skillExample(a.name, automation),
    icon: SKILL_ICONS[a.name] ?? "team",
  }));

  return [...connectors, ...skills];
}

/** The plugins on a tab whose name, maker or description contains the query. */
export function filterPlugins(plugins: Plugin[], query: string, tab: PluginTab): Plugin[] {
  const q = query.trim().toLowerCase();
  return plugins.filter(
    (p) =>
      (tab === "all" || p.kind === tab) &&
      (!q || [p.name, p.by, p.description, p.detail ?? ""].some((s) => s.toLowerCase().includes(q))),
  );
}

// The helpers' descriptions come from the chat service (agents/specialists.py) and show translated.
tk("Looks things up on the web and reads web pages. Use for current events, facts to check, prices, or anything the conversation and documents don't cover.");
tk("Looks inside public code repositories on GitHub: finds a project's repository (also from a PyPI or npm package name), lists recent commits, shows what a commit changed, and reads source files. Use for questions about a repository, its commits, releases, changes or code.");
tk("Reads the documents the user attached in this chat and finds, quotes or summarizes what is in them; can also translate passages.");
tk("Drafts emails, calendar events, saved documents and workflow runs for the user to approve, and checks the schedule and earlier tasks.");
tk("Writes, explains, reviews and fixes code. Can read the user's project folder and propose changes to its files, and propose running Python in a sandbox to test it.");

/** "Connector · By SearXNG", "Skill · Built in", in the app's language. */
export function pluginByline(p: Plugin): string {
  const kind = p.kind === "connector" ? t("Connector") : t("Skill");
  return `${kind} · ${p.by === BUILT_IN ? t(BUILT_IN) : t("By {maker}", { maker: p.by })}`;
}
