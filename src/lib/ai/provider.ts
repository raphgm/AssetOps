// Provider abstraction so the app is not permanently coupled to Groq.
export interface AIProvider {
  readonly name: string;
  available(): boolean;
  completeJSON(args: { system: string; user: string; schema?: object }): Promise<string>;
}

export class AIUnavailableError extends Error {
  constructor(msg = "AssetOps Intelligence is temporarily unavailable.") { super(msg); }
}

export class GroqProvider implements AIProvider {
  readonly name = "groq";
  available() { return !!process.env.GROQ_API_KEY; }
  async completeJSON({ system, user }: { system: string; user: string }) {
    const key = process.env.GROQ_API_KEY;
    if (!key) throw new AIUnavailableError();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30_000);
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST", signal: ctl.signal,
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile", temperature: 0.1, response_format: { type: "json_object" },
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
        }),
      });
      if (!res.ok) throw new AIUnavailableError(`AI provider returned ${res.status}`);
      const json = await res.json();
      return String(json.choices?.[0]?.message?.content ?? "");
    } catch (e) {
      if (e instanceof AIUnavailableError) throw e;
      throw new AIUnavailableError();
    } finally { clearTimeout(timer); }
  }
}

/**
 * Any OpenAI-compatible chat endpoint run on infrastructure you control: Foundry Local on a
 * workstation, a model served inside AKS or AKS on Azure Local, or an Azure AI Foundry deployment.
 * FOUNDRY_ENDPOINT is the base URL ending in /v1 (e.g. http://foundry.assetops.svc:5273/v1).
 * FOUNDRY_API_KEY is optional: in-cluster endpoints usually sit behind a NetworkPolicy instead.
 */
export class FoundryProvider implements AIProvider {
  readonly name = "foundry";
  available() { return !!process.env.FOUNDRY_ENDPOINT && !!process.env.FOUNDRY_MODEL; }
  async completeJSON({ system, user, schema }: { system: string; user: string; schema?: object }) {
    const base = (process.env.FOUNDRY_ENDPOINT || "").replace(/\/+$/, "");
    const model = process.env.FOUNDRY_MODEL;
    if (!base || !model) throw new AIUnavailableError();
    const key = process.env.FOUNDRY_API_KEY;
    const ctl = new AbortController();
    // Small models on CPU nodes are slower than a hosted API; allow more time.
    const timer = setTimeout(() => ctl.abort(), Number(process.env.FOUNDRY_TIMEOUT_MS) || 90_000);
    // FOUNDRY_SCHEMA: "openai" (default) sends response_format json_schema, the OpenAI shape;
    // "inline" sends json_object + schema, the shape llama.cpp-based servers accept; "off" sends plain JSON mode.
    const mode = schema ? (process.env.FOUNDRY_SCHEMA || "openai") : "off";
    const format = (m: string) => m === "openai" ? { type: "json_schema", json_schema: { name: "assetops_ai_response", strict: true, schema } }
      : m === "inline" ? { type: "json_object", schema } : { type: "json_object" };
    const call = (m: string) => fetch(`${base}/chat/completions`, {
      method: "POST", signal: ctl.signal,
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}`, "api-key": key } : {}) },
      body: JSON.stringify({ model, temperature: 0.1, response_format: format(m),
        messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
    });
    try {
      let res = await call(mode);
      // A server that rejects the schema request still answers plain JSON mode; the validator stays the gate.
      if (!res.ok && mode !== "off" && [400, 422, 500].includes(res.status)) res = await call("off");
      if (!res.ok) throw new AIUnavailableError(`AI provider returned ${res.status}`);
      const json = await res.json();
      return String(json.choices?.[0]?.message?.content ?? "");
    } catch (e) {
      if (e instanceof AIUnavailableError) throw e;
      throw new AIUnavailableError();
    } finally { clearTimeout(timer); }
  }
}

let override: AIProvider | null = null;
export const setAIProvider = (p: AIProvider | null) => { override = p; };
/** AI_PROVIDER=foundry|groq picks explicitly; otherwise a configured Foundry endpoint wins, so data stays in-network. */
export const getAIProvider = (): AIProvider => {
  if (override) return override;
  const want = process.env.AI_PROVIDER;
  if (want === "groq") return new GroqProvider();
  if (want === "foundry" || process.env.FOUNDRY_ENDPOINT) return new FoundryProvider();
  return new GroqProvider();
};
