import { t, tk } from "./i18n";
import type { AgentStatus, AgentStepTrace, AgentTrace, ToolTrace } from "./types";

/** `plan` event: the helpers the lead assistant picked, in order. */
export interface PlanEvent {
  steps: { agent: string; title: string; task: string }[];
}

/** `agent` event: one helper started or finished. */
export interface AgentEvent {
  step: number;
  agent: string;
  title: string;
  task: string;
  status: AgentStatus;
  summary: string;
}

/** `tool` event: a helper started or finished using a tool. */
export interface ToolEvent extends ToolTrace {
  step: number;
  index: number;
  agent: string;
}

const empty = (): AgentTrace => ({ steps: [], note: "" });

export function applyPlan(_trace: AgentTrace | null | undefined, event: PlanEvent): AgentTrace {
  return {
    note: "",
    steps: event.steps.map((s) => ({ ...s, status: "waiting", summary: "", tools: [] })),
  };
}

function withStep(
  trace: AgentTrace | null | undefined,
  index: number,
  fallback: Omit<AgentStepTrace, "status" | "summary" | "tools">,
  fn: (step: AgentStepTrace) => AgentStepTrace,
): AgentTrace {
  const base = trace ?? empty();
  const steps = base.steps.slice();
  while (steps.length <= index) {
    steps.push({ ...fallback, status: "waiting", summary: "", tools: [] });
  }
  steps[index] = fn(steps[index]);
  return { ...base, steps };
}

export function applyAgent(trace: AgentTrace | null | undefined, e: AgentEvent): AgentTrace {
  return withStep(trace, e.step, e, (step) => ({
    ...step,
    status: e.status,
    summary: e.summary || step.summary,
  }));
}

export function applyTool(trace: AgentTrace | null | undefined, e: ToolEvent): AgentTrace {
  const fallback = { agent: e.agent, title: e.agent, task: "" };
  return withStep(trace, e.step, fallback, (step) => {
    const tools = step.tools.slice();
    const { tool, input, output, status, action_id } = e;
    tools[e.index] = { tool, input, output, status, action_id };
    return { ...step, tools: tools.map((t) => t ?? { tool: "", input: "", output: "", status: "waiting" }) };
  });
}

// The helpers' names come from the chat service (agents/specialists.py) and show translated.
tk("Researcher");
tk("Code researcher");
tk("Document reader");
tk("Task planner");
tk("Coder");

/** "Researcher, Coder · 4 tool uses", in the app's language. */
export function traceSummary(trace: AgentTrace): string {
  const names = [...new Set(trace.steps.map((s) => t(s.title)))];
  const uses = trace.steps.reduce((n, s) => n + s.tools.length, 0);
  const tools = uses ? ` · ${t(uses === 1 ? "{count} tool use" : "{count} tool uses", { count: uses })}` : "";
  return `${names.join(", ")}${tools}`;
}

/** The step a still-running trace is on, for a live status line. */
export function activeStep(trace: AgentTrace): AgentStepTrace | undefined {
  return trace.steps.find((s) => s.status === "running");
}

const TOOL_LABELS: Record<string, string> = {
  web_search: tk("Searched the web"),
  fetch_page: tk("Read a web page"),
  find_repository: tk("Found the repository"),
  list_commits: tk("Listed commits"),
  show_commit: tk("Read a commit"),
  list_repo_files: tk("Listed repository files"),
  read_repo_file: tk("Read a repository file"),
  list_documents: tk("Listed documents"),
  read_document: tk("Read a document"),
  translate: tk("Translated"),
  list_events: tk("Checked the schedule"),
  list_actions: tk("Checked earlier tasks"),
  get_action_result: tk("Checked a task's result"),
  propose_email: tk("Drafted an email"),
  propose_event: tk("Drafted an event"),
  propose_document: tk("Drafted a document"),
  propose_workflow: tk("Drafted a workflow run"),
  list_project_files: tk("Listed project files"),
  read_project_file: tk("Read a project file"),
  search_project: tk("Searched the project"),
  propose_file_edit: tk("Proposed a file change"),
  propose_code_run: tk("Proposed a code run"),
};

export function toolLabel(name: string): string {
  const label = TOOL_LABELS[name];
  return label ? t(label) : name.replace(/_/g, " ");
}
