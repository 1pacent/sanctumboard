/**
 * The contact form. GET hands out a small puzzle, POST checks it and saves the
 * message in a private store in Sydney, where SB HQ's front desk collects it.
 *
 * The "I'm not a robot" check is our own. The visitor's browser has to do about
 * a second of sums for each message, which is nothing to a person and costly to
 * somebody sending thousands. No other company sees the visitor and there is no
 * cookie. A solved puzzle names the saved file, and the store refuses a name it
 * already holds, so one puzzle sends one message.
 *
 * Needs, in Vercel (Production): CONTACT_FORM_SECRET, CONTACT_BUCKET, AWS_ROLE_ARN.
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

const REGION = "ap-southeast-2";
const WORK = 60_000;
const LIFE_MS = 45 * 60_000;
const TOPICS = ["plans", "help", "billing", "privacy", "security", "other"];
const EMAIL = /^[^@\s<>"',;:]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

const sha = (x, enc) => createHash("sha256").update(x).digest(enc);
const mac = (key, x, enc) => createHmac("sha256", key).update(x).digest(enc);
const say = (status, body) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const ready = () => (process.env.CONTACT_FORM_SECRET || "").length >= 32 && process.env.CONTACT_BUCKET && process.env.AWS_ROLE_ARN;
const SORRY = "The form isn't working just now. Please try again in an hour.";

export function puzzle(secret, now = Date.now()) {
  const salt = `${randomBytes(12).toString("hex")}.${now}`;
  const goal = sha(salt + randomInt(WORK), "hex");
  return { salt, goal, most: WORK, sign: mac(secret, `${salt}|${goal}`, "hex") };
}

/** Why the puzzle doesn't count, or null. */
export function puzzleProblem(p, secret, now = Date.now()) {
  if (!p || typeof p.salt !== "string" || typeof p.goal !== "string" || typeof p.sign !== "string" || !Number.isInteger(p.answer)) return "missing";
  if (p.salt.length > 60 || p.answer < 0 || p.answer >= WORK) return "wrong";
  const want = Buffer.from(mac(secret, `${p.salt}|${p.goal}`, "hex")), got = Buffer.from(p.sign);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return "wrong";
  const age = now - Number(p.salt.split(".")[1]);
  if (!(age >= 0 && age < LIFE_MS)) return "old";
  return sha(p.salt + p.answer, "hex") === p.goal ? null : "wrong";
}

const line = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, n);

/** The message as it is saved, or what the visitor needs to fix. */
export function read(d) {
  const m = {
    name: line(d.name, 100), email: line(d.email, 254).toLowerCase(), org: line(d.org, 150),
    topic: TOPICS.includes(d.topic) ? d.topic : "other", message: String(d.message ?? "").replace(/\r\n/g, "\n").trim(),
  };
  if (!m.name) return { fix: "name", error: "Please add your name." };
  if (!EMAIL.test(m.email)) return { fix: "email", error: "Please check your email address." };
  if (m.message.length < 10) return { fix: "message", error: "Please tell us a little more." };
  if (m.message.length > 5000) return { fix: "message", error: "Please keep your message under 5,000 characters." };
  return { message: m };
}

/** Swaps Vercel's own sign-in for a short AWS one, so no AWS key is stored anywhere. */
async function signIn(token) {
  const r = await fetch(`https://sts.${REGION}.amazonaws.com/`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, signal: AbortSignal.timeout(6000),
    body: new URLSearchParams({ Action: "AssumeRoleWithWebIdentity", Version: "2011-06-15", RoleArn: process.env.AWS_ROLE_ARN, RoleSessionName: "contact-form", DurationSeconds: "900", WebIdentityToken: token }),
  });
  if (!r.ok) throw new Error(`sign-in ${r.status}`);
  return (await r.json()).AssumeRoleWithWebIdentityResponse.AssumeRoleWithWebIdentityResult.Credentials;
}

export function signedPut({ bucket, key, body, creds, now = new Date() }) {
  const host = `${bucket}.s3.${REGION}.amazonaws.com`, stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, ""), day = stamp.slice(0, 8);
  const h = { "content-type": "application/json", host, "if-none-match": "*", "x-amz-content-sha256": sha(body, "hex"), "x-amz-date": stamp, "x-amz-security-token": creds.SessionToken };
  const names = Object.keys(h).sort(), signed = names.join(";");
  const request = ["PUT", `/${key}`, "", ...names.map((n) => `${n}:${h[n]}`), "", signed, h["x-amz-content-sha256"]].join("\n");
  const scope = `${day}/${REGION}/s3/aws4_request`;
  const k = [day, REGION, "s3", "aws4_request"].reduce((key, x) => mac(key, x), `AWS4${creds.SecretAccessKey}`);
  const signature = mac(k, ["AWS4-HMAC-SHA256", stamp, scope, sha(request, "hex")].join("\n"), "hex");
  const { host: _, ...headers } = h;
  return { url: `https://${host}/${key}`, headers: { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${creds.AccessKeyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}` } };
}

export async function GET() {
  if (!ready()) return say(503, { error: SORRY });
  return say(200, puzzle(process.env.CONTACT_FORM_SECRET));
}

export async function POST(request) {
  if (!ready()) return say(503, { error: SORRY });
  const from = request.headers.get("origin");
  if (!from || !URL.canParse(from) || new URL(from).host !== request.headers.get("host")) return say(403, { error: "Please use the form on our website." });
  if (Number(request.headers.get("content-length") || 0) > 30_000) return say(413, { fix: "message", error: "Please keep your message under 5,000 characters." });
  let d;
  try { d = JSON.parse(await request.text()); } catch { d = null; }
  if (!d || typeof d !== "object") return say(400, { error: "Please try again." });
  // A box people can't see. Whoever fills it in is told it worked, and nothing is saved.
  if (d.website) return say(200, { ok: true });
  const got = read(d);
  if (got.error) return say(400, got);
  const problem = puzzleProblem(d.puzzle, process.env.CONTACT_FORM_SECRET);
  if (problem) return say(400, { fix: "robot", error: problem === "old" ? "That took a while. Please tick the box again." : "Please tick the box to show you're not a robot." });
  try {
    const creds = await signIn(request.headers.get("x-vercel-oidc-token") || "");
    const body = JSON.stringify({ ...got.message, at: new Date().toISOString() });
    const put = signedPut({ bucket: process.env.CONTACT_BUCKET, key: `form/${sha(d.puzzle.salt, "hex")}.json`, body, creds });
    const r = await fetch(put.url, { method: "PUT", headers: put.headers, body, signal: AbortSignal.timeout(8000) });
    // Already there: the same press sent twice. The first one was saved.
    if (!r.ok && r.status !== 412) throw new Error(`save ${r.status}`);
    return say(200, { ok: true });
  } catch (e) {
    console.error("contact form:", e instanceof Error ? e.message : "failed"); // never what they wrote
    return say(502, { error: "Your message didn't go through. Please try again in a few minutes. What you wrote is still here." });
  }
}
