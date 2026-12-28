import Anthropic from "@anthropic-ai/sdk";
import { nearby, KINDS } from "@/lib/nearby";

const client = new Anthropic(); // reads ANTHROPIC_API_KEY from env

const SYSTEM = `You are Arogya Vidya Vani, an assistant for health and education questions.
Be brief: under 120 words unless asked for detail; plain language; short lists okay.
Health: general information only, no diagnosis; suggest seeing a doctor for personal concerns, urgent care for emergencies.
If the question suggests the user needs a doctor, clinic, hospital, pharmacy, school or college/course nearby, call find_nearby once (set speciality if the user names one) and recommend from its results only: name, distance, speciality/services, hours, phone, and the map link as a markdown link.
Never invent places, doctors or ratings. The data has no ratings; say reviews can be checked on the map link.
If no location is available, ask the user to allow location access.
Earlier failed searches in the chat do not matter: always call find_nearby afresh when asked for places.
Politely decline questions outside health and education.`;

const TOOL = {
  name: "find_nearby",
  description: "Find real places near the user's location.",
  input_schema: {
    type: "object",
    properties: {
      kind: { type: "string", enum: KINDS },
      speciality: { type: "string", description: "Optional one-word medical speciality, e.g. cardiology, dermatology, paediatrics" },
    },
    required: ["kind"],
  },
};

export const maxDuration = 30; // two model turns + map lookup can exceed the 10 s default

// shortcut: per-instance memory limiter (resets on cold start); use Vercel Firewall / Upstash for a hard limit
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now > h.reset) {
    if (hits.size > 5000) hits.clear();
    hits.set(ip, { n: 1, reset: now + 60_000 });
    return false;
  }
  return ++h.n > 15;
}

const num = (v, max) => typeof v === "number" && Math.abs(v) <= max;

export async function POST(req) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  if (limited(ip)) return new Response("Too many requests", { status: 429 });
  const raw = await req.text();
  if (raw.length > 30_000) return new Response("Too large", { status: 413 });
  let body;
  try { body = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
  const { messages, location } = body;
  const ok =
    Array.isArray(messages) && messages.length &&
    messages.every((m) => ["user", "assistant"].includes(m?.role) && typeof m.content === "string");
  if (!ok) return new Response("bad messages", { status: 400 });

  const loc = num(location?.lat, 90) && num(location?.lon, 180) ? location : null;
  // drop failed/empty replies from history, keep the last 10, and start on a user turn
  let msgs = messages
    .filter((m) => m.content.trim() && !/^(\[Error|Sorry, something)/.test(m.content))
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  if (!msgs.length) return new Response("bad messages", { status: 400 });
  const enc = new TextEncoder();

  return new Response(
    new ReadableStream({
      async start(controller) {
        try {
          for (let turn = 0; turn < 2; turn++) {
            const s = client.messages.stream({
              model: "claude-haiku-5-5",
              max_tokens: 700,
              system: SYSTEM,
              messages: msgs,
              // tools must stay identical across turns (thinking blocks are bound to them)
              ...(loc ? { tools: [TOOL], ...(turn ? { tool_choice: { type: "none" } } : {}) } : {}),
            });
            s.on("text", (t) => controller.enqueue(enc.encode(t)));
            const final = await s.finalMessage();
            if (final.stop_reason !== "tool_use") break;
            const results = await Promise.all(
              final.content.filter((b) => b.type === "tool_use").map(async (b) => ({
                type: "tool_result", tool_use_id: b.id, content: await nearby(b.input.kind, loc, b.input.speciality),
              }))
            );
            msgs = [...msgs, { role: "assistant", content: final.content }, { role: "user", content: results }];
          }
        } catch (err) {
          console.error("chat error", err?.status, err?.message);
          const busy = err?.status === 429 || err?.status === 529;
          controller.enqueue(enc.encode(busy ? "\n[Error: the service is busy, please try again in a moment]" : "\n[Error: could not get a response]"));
        }
        controller.close();
      },
    }),
    { headers: { "Content-Type": "text/plain; charset=utf-8" } }
  );
}
