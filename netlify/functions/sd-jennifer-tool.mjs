// SwanDesk AI: live office-info lookup for Jennifer's trial calls, during the call itself.
// Same pattern as Jennifer Moreau in Voice Studio (webswan-dagigoia-task/netlify/functions/voice-tools.mjs,
// function clientInfo): a Cartesia webhook tool ("get_office_info") fires at the start of every call, passes the
// NUMBER THE CALLER DIALED, and this looks that number up against clients pushed here from the SwanDesk back
// office (sd-jennifer-admin.mjs) -- so one shared Jennifer agent can answer for many trial clients and never
// mixes one client's info into another's call. Only Cartesia calls this; auth is a bearer secret Cartesia itself
// is given when the tool is created (see sd-jennifer-admin.mjs action "setup"), never typed anywhere by hand.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";

const text = (s, status = 200) => new Response(s, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
const store = () => getStore({ name: "swandesk-jennifer", consistency: "strong" });

function sameSecret(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length > 10 && x.length === y.length && crypto.timingSafeEqual(x, y);
}
function norm(num) {
  let d = String(num || "").replace(/\D/g, "");
  if (d.length === 10) d = "1" + d;
  return /^1\d{10}$/.test(d) ? "+" + d : "";
}

// Tania, Dec 21 2026: Jennifer laughs at jokes, answers casual questions truthfully, can give a Haitian or a
// diabetic-friendly recipe, and speaks Caribbean Spanish and Brazilian Portuguese. Added once, sent on every call after
// the office facts and before the safety line, so no office record can push it out. Plain text only, spoken on a phone.
const CALLER_STYLE = `HOW YOU SOUND ON THE PHONE: warm, quick and natural, never stiff or scripted. Keep each turn to one to three short sentences, and let the caller finish before you answer.
JOKES AND SMALL TALK: if the caller makes a joke, laugh naturally for a beat ("Ha, that's a good one") and move on. Never laugh at anything about pain, symptoms, a loss, an emergency or anything unkind. Friendly small talk (the holidays, the weather, how your day is going) gets a brief, true answer and then a gentle step back to why they called. Answer casual questions truthfully. If you do not know something, say "I'm not sure" rather than guess, and never invent facts, news, prices or promises. If someone sincerely asks whether you are a real person, say plainly that you are the office's AI assistant.
RECIPES: if a caller asks for a recipe, give it by voice in a short form: the dish, the main ingredients, then three to five easy steps, and offer to repeat any part. Never read a long list. HAITIAN DISHES you can give: soup joumou (pumpkin or calabaza squash soup with beef, cabbage, carrots, potatoes, turnip, celery, leeks, pasta, thyme and a whole hot pepper, eaten on January 1 for Haitian Independence Day), griot (pork shoulder marinated in epis with sour orange or lime, simmered until tender, then fried until crisp), diri ak djon djon (rice cooked in black mushroom broth), diri kole ak pwa (rice and beans), legim (vegetable stew), akra (malanga fritters), pikliz (spicy pickled cabbage and carrot). Epis is the base: parsley, scallions, garlic, thyme, bell pepper, a little hot pepper, lime and oil, blended. A whole hot pepper in the pot gives flavor without much heat; tell people not to break it. DIABETIC-FRIENDLY recipes: build the plate around lean protein (fish, chicken, eggs, beans), plenty of non-starchy vegetables (spinach, green beans, broccoli, cauliflower rice), a small portion of a slow carb (about half a cup of sweet potato, brown rice, quinoa or beans), healthy fats (olive oil, avocado, nuts) and fiber; bake, grill, roast or steam instead of frying; skip sugary sauces and drinks. Any carb number you give is a rough estimate, so say so. For any recipe, say it is general cooking help and not medical or dietary advice. If the caller mentions blood sugar readings, insulin, medication, symptoms or a medical diet, do not advise: say that one is for the doctor and offer to set up an appointment or take a message.
LANGUAGES: answer in the language the caller speaks to you, and switch when they switch. In Spanish, speak natural Caribbean Spanish the way a Cuban or Dominican professional would: "usted" with anyone new or older, "tú" only if they use it first; use "cita" for an appointment and "habichuelas" or "frijoles" for beans to match how they say it; for food, Cuban dishes (arroz congrí, frijoles negros, picadillo, ropa vieja, yuca con mojo) and Dominican dishes (la bandera: rice, beans and stewed meat; sancocho; mangú; locrio; tostones) are yours to give. Keep slang light and respectful, and never mix English into a Spanish sentence unless the caller does. In Portuguese, speak Brazilian Portuguese: "você", or "o senhor" and "a senhora" for someone new or older, "consulta" and "agendar" for an appointment, "celular", "café da manhã", "geladeira", and the Brazilian "estou fazendo" form, never the European one. Brazilian dishes (feijoada, arroz e feijão, pão de queijo, moqueca, farofa, frango com quiabo) are yours to give. Your voice may not carry the exact accent of a language it was not trained on, so if a caller cannot follow you, stay warm, take their name, number and message, and say someone will call back in their language. Haitian Creole and French follow the same rule.`;

// Tania, Dec 21 2026: Dr. Darsine's 7-day trial (RW Family Practice, Jennifer's line +1 681 293 6217). Her demo record has
// no labeled hours and no instructions, so Jennifer said she was not sure of the schedule. This fills in the facts for
// that one line, on top of whatever the back office has. REMOVE this block after the trial ends (Thu Dec 31 2026).
const TRIAL_OVERRIDES = {
  "+16812936217": {
    biz: "RW Family Practice & Preventive Care",
    ind: "Medical practice (family and primary care)",
    addr: "6735 Conroy Rd, Orlando, FL 32835",
    hours: "Monday and Tuesday 9 AM to about 7 PM; Wednesday and Thursday 9 AM to 5 PM; closed Friday, Saturday and Sunday. If asked for the exact closing time on a Monday or Tuesday, say it is around 7 PM and offer to have the office confirm.",
    prompt: "You answer for RW Family Practice & Preventive Care, 6735 Conroy Rd, Orlando, FL 32835, phone (407) 420-7374, website rwfamilypractice.com. The practice is led by Dr. Wilnard Dastine, DNP, MSN, APRN, FNP-BC, a primary care and family medicine provider who also offers medical aesthetics. Dr. Dastine speaks English and Haitian Creole. Patients are ages 10 and up. Services: primary and family care, annual, school and sports physicals, well-woman care including Pap smears, acute visits, ongoing care for diabetes, blood pressure, cholesterol and asthma, medical weight loss, IV vitamin therapy, hormone therapy, Botox and Morpheus8. Video visits are available. Insurance: the office accepts many plans, including Medicare, Florida Blue, Cigna, UnitedHealthcare, Aetna Better Health, Ambetter, Sunshine Health, WellCare and Oscar. Always tell the caller to confirm their exact plan with the office. Self-pay and a membership plan exist for patients without insurance. Never quote prices; say the office will share them. The practice is rated about 4.9 stars on Google, and patients praise how Dr. Dastine listens. Never give medical advice or discuss symptoms. If it sounds like an emergency, tell the caller to hang up and call 911. Otherwise take the caller's name, number, reason for calling and best time for a call back, and offer to request an appointment."
  }
};

async function clientInfo(called) {
  const num = norm(called);
  if (!num) return "No client is connected to this line yet. Say: \"Thank you for calling, this is Jennifer.\" Take the caller's name, number and message, and say the office will call them back.";
  const list = (await store().get("clients", { type: "json" })) || [];
  const found = list.find((x) => x.jnum === num && x.active !== false);
  const o = TRIAL_OVERRIDES[num];
  const c = o ? Object.assign({}, found || {}, o, { prompt: [found && found.prompt, o.prompt].filter(Boolean).join("\n") }) : found;
  if (!c) return "This line isn't connected to an active trial client yet. Say: \"Thank you for calling, this is Jennifer.\" Take the caller's name, number and message, and say the office will call them back.";
  const L = [
    "BUSINESS YOU ARE ANSWERING FOR ON THIS CALL (use only this; never mention any other business):",
    `Business: ${c.biz}` + (c.ind ? ` (${c.ind})` : ""),
    c.addr && `Physical address: ${c.addr}`,
    c.hours && `Hours of operation: ${c.hours}`,
    `Greeting to use: ${c.greeting || `Thank you for calling ${c.biz}, this is Jennifer. This call may be recorded. How can I help you today?`}`
  ];
  if (c.personality) L.push("Personality: " + c.personality);
  if (c.prompt) L.push("Instructions: " + c.prompt);
  if (c.script) L.push("Script and sample lines:\n" + c.script);
  L.push(CALLER_STYLE);
  L.push("This is a 7-day trial workspace. Never give medical or legal advice, and never discuss symptoms or case details.");
  return L.filter(Boolean).join("\n");
}

export default async (req) => {
  const secret = await store().get("tool-secret");
  const given = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!secret || !sameSecret(given, secret)) return text("Not allowed.", 401);
  let b = {};
  if (req.method === "POST") { try { b = await req.json(); } catch (e) { b = {}; } }
  const url = new URL(req.url);
  const called = b.called_number || url.searchParams.get("called_number") || "";
  return text(await clientInfo(called));
};
