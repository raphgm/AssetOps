// Runs the real AssetOps Intelligence pipeline (plan → evidence → model → validation) against the
// seeded database and whatever FOUNDRY_ENDPOINT points at. Prints timings and the validated result.
import { db } from "../src/lib/db";
import { planQuestion, buildEvidence, askModel } from "../src/lib/ai/engine";
import { getAIProvider } from "../src/lib/ai/provider";
import type { Session } from "../src/lib/auth";

const QUESTIONS = ["Which warranties expire soon?", "What is our maintenance debt?", "Show assets with more than 3 repairs."];

(async () => {
  const u = await db.user.findFirstOrThrow({ where: { email: "manager@assetops.local" } });
  const s: Session = { userId: u.id, orgId: u.orgId, role: u.role, name: u.name, email: u.email, departmentId: u.departmentId };
  console.log("provider:", getAIProvider().name, process.env.FOUNDRY_MODEL);
  for (const q of QUESTIONS) {
    const plan = planQuestion(q);
    const ev = await buildEvidence(s, plan);
    const t = Date.now();
    const out = await askModel(q, ev);
    const ms = Date.now() - t;
    const bytes = JSON.stringify(ev).length;
    console.log(JSON.stringify({ q, intent: plan.intent, evidenceItems: ev.length, evidenceBytes: bytes, ms, status: out.status, result: out.status === "ok" ? out.result : out.message }, null, 1));
  }
  await db.$disconnect();
})();
