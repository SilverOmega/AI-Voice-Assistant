import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchStreamEvent, type StreamHandlers } from "./api";

describe("chat stream events", () => {
  it("routes agent events to their handlers and ignores unknown ones", () => {
    const handlers: StreamHandlers = {
      onToken: vi.fn(),
      onPlan: vi.fn(),
      onAgent: vi.fn(),
      onTool: vi.fn(),
      onAction: vi.fn(),
    };
    dispatchStreamEvent("plan", { steps: [] }, handlers);
    dispatchStreamEvent("agent", { step: 0, status: "running" }, handlers);
    dispatchStreamEvent("tool", { step: 0, index: 0, tool: "web_search" }, handlers);
    dispatchStreamEvent("action", { action: { id: "a1" } }, handlers);
    dispatchStreamEvent("something_new", { x: 1 }, handlers);
    dispatchStreamEvent("token", { text: "Hi" }, handlers);
    expect(handlers.onPlan).toHaveBeenCalledWith({ steps: [] });
    expect(handlers.onAgent).toHaveBeenCalledWith({ step: 0, status: "running" });
    expect(handlers.onTool).toHaveBeenCalledWith({ step: 0, index: 0, tool: "web_search" });
    expect(handlers.onAction).toHaveBeenCalledWith({ id: "a1" });
    expect(handlers.onToken).toHaveBeenCalledTimes(1);
    expect(handlers.onToken).toHaveBeenCalledWith("Hi");
  });
});

describe("interface translation", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("posts the texts and the language, and gives back the translations in order", async () => {
    const { api } = await import("./api");
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ translations: ["Ajustes", null], target: "Spanish" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(api.translateInterface(["Settings", "Open {name}"], "Spanish")).resolves.toEqual(["Ajustes", null]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/chat/api/translate/interface");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ texts: ["Settings", "Open {name}"], target: "Spanish" });
  });

  it("fails with the server's reason when the model can't help", async () => {
    const { api, ApiError } = await import("./api");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ detail: "The model is busy." }), { status: 502 }));
    const error = await api.translateInterface(["Settings"], "Spanish").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as InstanceType<typeof ApiError>).status).toBe(502);
    expect((error as Error).message).toBe("The model is busy.");
  });
});
