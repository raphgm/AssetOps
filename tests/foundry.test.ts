import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { FoundryProvider, getAIProvider, AIUnavailableError } from "@/lib/ai/provider";

let server: http.Server; let base = ""; let last: { url?: string; headers?: http.IncomingHttpHeaders; body?: any } = {}; let status = 200;
beforeAll(async () => {
  server = http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    last = { url: req.url, headers: req.headers, body: JSON.parse(b || "{}") };
    res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify({ choices: [{ message: { content: '{"summary":"ok"}' } }] }));
  }); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/`;
});
afterAll(() => server.close());
const ENV = ["AI_PROVIDER", "FOUNDRY_ENDPOINT", "FOUNDRY_MODEL", "FOUNDRY_API_KEY", "GROQ_API_KEY"];
afterEach(() => { ENV.forEach((k) => delete process.env[k]); status = 200; });

describe("FoundryProvider", () => {
  it("is selected when an in-network endpoint is configured, even if a Groq key exists", () => {
    process.env.GROQ_API_KEY = "x"; expect(getAIProvider().name).toBe("groq");
    process.env.FOUNDRY_ENDPOINT = base; expect(getAIProvider().name).toBe("foundry");
    process.env.AI_PROVIDER = "groq"; expect(getAIProvider().name).toBe("groq");
  });
  it("needs both endpoint and model to report available", () => {
    process.env.FOUNDRY_ENDPOINT = base; expect(new FoundryProvider().available()).toBe(false);
    process.env.FOUNDRY_MODEL = "phi-4-mini"; expect(new FoundryProvider().available()).toBe(true);
  });
  it("speaks the OpenAI chat-completions protocol with JSON mode", async () => {
    process.env.FOUNDRY_ENDPOINT = base; process.env.FOUNDRY_MODEL = "phi-4-mini";
    expect(await new FoundryProvider().completeJSON({ system: "s", user: "u" })).toBe('{"summary":"ok"}');
    expect(last.url).toBe("/v1/chat/completions");
    expect(last.body).toMatchObject({ model: "phi-4-mini", response_format: { type: "json_object" }, messages: [{ role: "system" }, { role: "user" }] });
    expect(last.headers?.authorization).toBeUndefined();
  });
  it("sends the key only when one is set", async () => {
    process.env.FOUNDRY_ENDPOINT = base; process.env.FOUNDRY_MODEL = "m"; process.env.FOUNDRY_API_KEY = "k";
    await new FoundryProvider().completeJSON({ system: "s", user: "u" });
    expect(last.headers?.authorization).toBe("Bearer k"); expect(last.headers?.["api-key"]).toBe("k");
  });
  it("turns an endpoint error or an unreachable host into AIUnavailableError", async () => {
    process.env.FOUNDRY_MODEL = "m"; process.env.FOUNDRY_ENDPOINT = base; status = 503;
    await expect(new FoundryProvider().completeJSON({ system: "s", user: "u" })).rejects.toBeInstanceOf(AIUnavailableError);
    process.env.FOUNDRY_ENDPOINT = "http://127.0.0.1:1/v1";
    await expect(new FoundryProvider().completeJSON({ system: "s", user: "u" })).rejects.toBeInstanceOf(AIUnavailableError);
  });
});

import { ungroundedNumbers } from "@/lib/ai/schema";
describe("number grounding", () => {
  const ev = [{ id: "E1", tool: "get_maintenance_debt", title: "t", data: { estimated_exposure: 112966600, overdue_work_orders: 46, assumptions: { agingAssetFraction: 0.03 }, rows: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] } }];
  it("rejects the real local-model answer: wrong currency, 100x off", () => {
    expect(ungroundedNumbers("The maintenance debt is estimated at $1,129,666.00.", ev)).toEqual(["$1,129,666.00"]);
  });
  it("accepts figures that are in the evidence, list counts, percentages and compact forms", () => {
    expect(ungroundedNumbers("Exposure ₦112,966,600 (₦113.0M) from 46 overdue work orders; 15 assets; 3% aging.", ev)).toEqual([]);
  });
});
