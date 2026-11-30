import { describe, expect, it } from "vitest";
import { buildPlugins, filterPlugins, pluginByline, toolLabel, type PluginSources } from "./plugins";
import type { AutomationInfo, ChatConfig } from "./types";

const config: ChatConfig = {
  provider: "ollama",
  model: "llama3",
  system_prompt: "",
  temperature: 0.7,
  available_providers: ["ollama"],
  provider_status: {},
  web_search: "searxng",
  agent_mode: "toggle",
};

const automation: AutomationInfo = {
  email_delivery: "drafts",
  workflows: [],
  notify_channels: [],
  notify_remind_minutes: 0,
  code_runs: false,
  project: false,
};

const agents: PluginSources["agents"] = {
  mode: "toggle",
  agents: [
    { name: "researcher", title: "Researcher", description: "Looks things up.", tools: ["web_search", "fetch_page"] },
    { name: "code_researcher", title: "Code researcher", description: "Reads GitHub.", tools: ["find_repository"] },
    { name: "coder", title: "Coder", description: "Writes code.", tools: [] },
  ],
};

function build(overrides: Partial<PluginSources> = {}) {
  return buildPlugins({ config, automation, agents, ...overrides });
}

const byId = (list: ReturnType<typeof build>, id: string) => list.find((p) => p.id === id)!;

describe("buildPlugins", () => {
  it("marks connectors ready from the server's settings", () => {
    const list = build();
    expect(byId(list, "web-search")).toMatchObject({ ready: true, by: "SearXNG" });
    expect(byId(list, "github").ready).toBe(true);
    expect(byId(list, "email")).toMatchObject({ ready: true, detail: "Saves to your Drafts folder" });
    expect(byId(list, "phone").ready).toBe(false);
    expect(byId(list, "sandbox").ready).toBe(false);
    expect(byId(list, "project").ready).toBe(false);
    expect(byId(list, "workflows").ready).toBe(false);
  });

  it("shows how each connector is set up", () => {
    const list = build({
      config: { ...config, web_search: "brave" },
      automation: { ...automation, notify_channels: ["SMS to +84••567"], workflows: ["n8n", "zapier"], code_runs: true },
    });
    expect(byId(list, "web-search").by).toBe("Brave");
    expect(byId(list, "phone")).toMatchObject({ ready: true, detail: "SMS to +84••567" });
    expect(byId(list, "workflows")).toMatchObject({ ready: true, detail: "n8n, zapier" });
    expect(byId(list, "sandbox").ready).toBe(true);
  });

  it("turns web search off when the server has none", () => {
    expect(byId(build({ config: { ...config, web_search: "" } }), "web-search").ready).toBe(false);
  });

  it("lists the server's helpers as skills with their tools", () => {
    const skills = build().filter((p) => p.kind === "skill");
    expect(skills.map((s) => s.name)).toEqual(["Researcher", "Code researcher", "Coder"]);
    expect(skills[0]).toMatchObject({ ready: true, tools: ["web search", "fetch page"], icon: "search" });
    expect(skills[0].example).toMatchObject({ agents: true, search: true });
  });

  it("marks helpers and GitHub as not set up when helpers are off", () => {
    const list = build({ agents: { ...agents, mode: "off" } });
    expect(list.filter((p) => p.kind === "skill").every((p) => !p.ready)).toBe(true);
    expect(byId(list, "github")).toMatchObject({ ready: false, setup: expect.stringContaining("AGENT_MODE") });
  });

  it("marks GitHub as not set up without the code researcher", () => {
    const list = build({ agents: { ...agents, agents: agents.agents.filter((a) => a.name !== "code_researcher") } });
    expect(byId(list, "github")).toMatchObject({ ready: false, setup: expect.stringContaining("GITHUB_LOOKUP") });
  });

  it("gives the coder a project example only when a project folder is set up", () => {
    const withProject = byId(build({ automation: { ...automation, project: true } }), "skill-coder");
    expect(withProject.example?.prompt).toMatch(/project folder/);
    expect(byId(build(), "skill-coder").example?.prompt).not.toMatch(/project folder/);
  });
});

describe("filterPlugins", () => {
  const list = build();

  it("filters by tab", () => {
    expect(filterPlugins(list, "", "skill").every((p) => p.kind === "skill")).toBe(true);
    expect(filterPlugins(list, "", "connector").every((p) => p.kind === "connector")).toBe(true);
    expect(filterPlugins(list, "", "all")).toHaveLength(list.length);
  });

  it("matches name, maker and description, ignoring case", () => {
    expect(filterPlugins(list, "GITHUB", "all").map((p) => p.id)).toContain("github");
    expect(filterPlugins(list, "searxng", "all").map((p) => p.id)).toEqual(["web-search"]);
    expect(filterPlugins(list, "  drafts folder ", "all").map((p) => p.id)).toEqual(["email"]);
    expect(filterPlugins(list, "github", "skill").map((p) => p.id)).toEqual(["skill-code_researcher"]);
  });
});

describe("labels", () => {
  it("writes bylines and tool names in plain words", () => {
    const list = build();
    expect(pluginByline(byId(list, "web-search"))).toBe("Connector · By SearXNG");
    expect(pluginByline(byId(list, "email"))).toBe("Connector · Built in");
    expect(pluginByline(byId(list, "skill-coder"))).toBe("Skill · Built in");
    expect(toolLabel("read_repo_file")).toBe("read repo file");
  });
});
