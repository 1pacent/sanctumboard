import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";
import { GET, POST, puzzle, puzzleProblem, read, signedPut } from "../api/contact.mjs";

const SECRET = "x".repeat(40), HOST = "www.sanctumboard.com";
const solve = (p) => { for (let n = 0; ; n++) if (createHash("sha256").update(p.salt + n).digest("hex") === p.goal) return { salt: p.salt, goal: p.goal, sign: p.sign, answer: n }; };
const ask = { name: "Ana Reyes", email: "Ana@Example.org", org: "Hillside", topic: "help", message: "How do I add a meeting?" };
const post = (body, headers = {}) => POST(new Request(`https://${HOST}/api/contact`, { method: "POST", headers: { host: HOST, origin: `https://${HOST}`, "x-vercel-oidc-token": "oidc", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }));
const realFetch = globalThis.fetch, realError = console.error;
let calls, saveStatus, logged;

beforeEach(() => {
  Object.assign(process.env, { CONTACT_FORM_SECRET: SECRET, CONTACT_BUCKET: "sb-hq-support-1", AWS_ROLE_ARN: "arn:aws:iam::1:role/sb-hq-contact-form" });
  calls = []; saveStatus = 200; logged = [];
  console.error = (...a) => logged.push(a.join(" "));
  globalThis.fetch = async (url, o) => {
    calls.push({ url: String(url), ...o });
    if (String(url).startsWith("https://sts.")) return Response.json({ AssumeRoleWithWebIdentityResponse: { AssumeRoleWithWebIdentityResult: { Credentials: { AccessKeyId: "AK", SecretAccessKey: "SK", SessionToken: "ST" } } } });
    return new Response(null, { status: saveStatus });
  };
});
afterEach(() => { globalThis.fetch = realFetch; console.error = realError; });

test("a real message is saved once, in Sydney, under the puzzle's own name", async () => {
  const p = solve(await (await GET()).json());
  const r = await post({ ...ask, puzzle: p });
  assert.equal(r.status, 200);
  assert.match(calls[0].url, /^https:\/\/sts\.ap-southeast-2\./);
  assert.match(calls[1].url, /^https:\/\/sb-hq-support-1\.s3\.ap-southeast-2\.amazonaws\.com\/form\/[0-9a-f]{64}\.json$/);
  assert.equal(calls[1].headers["if-none-match"], "*");
  const { at, ...saved } = JSON.parse(calls[1].body);
  assert.deepEqual(saved, { ...ask, email: "ana@example.org" });
  await post({ ...ask, message: "A different message", puzzle: p });
  assert.equal(calls[3].url, calls[1].url, "the same puzzle can only ever fill the same slot");
});

test("no puzzle, a wrong one, an altered one and an old one are all refused", async () => {
  const p = solve(puzzle(SECRET));
  for (const bad of [undefined, { ...p, answer: (p.answer + 1) % 60000 }, { ...p, sign: "0".repeat(64) }, { ...p, sign: "é".repeat(64) }, solve(puzzle("another secret")), { ...p, answer: "1" }, solve(puzzle(SECRET, Date.now() - 50 * 60_000)), solve(puzzle(SECRET, Date.now() + 60_000))]) {
    const r = await post({ ...ask, puzzle: bad });
    assert.equal(r.status, 400); assert.equal((await r.json()).fix, "robot");
  }
  assert.equal(calls.length, 0);
  assert.equal(puzzleProblem(p, SECRET), null);
});

test("other websites, huge posts and nonsense are refused", async () => {
  assert.equal((await post(ask, { origin: "https://evil.example" })).status, 403);
  assert.equal((await post(ask, { origin: "null" })).status, 403);
  assert.equal((await post(ask, { "content-length": "90000" })).status, 413);
  for (const x of ["{", "null", "7"]) assert.equal((await post(x)).status, 400);
});

test("the hidden box catches a bot without telling it", async () => {
  const r = await post({ ...ask, website: "http://spam.example" });
  assert.deepEqual([r.status, calls.length], [200, 0]);
});

test("each mistake says what to fix", () => {
  assert.equal(read({ ...ask, name: " " }).fix, "name");
  for (const email of ["", "ana", "ana@", "ana@example", "a b@example.org", "a@b.org,c@d.org", "a@example.org\r\nBcc: x@y.org"]) assert.equal(read({ ...ask, email }).fix, "email", email);
  assert.equal(read({ ...ask, message: "hi" }).fix, "message");
  assert.equal(read({ ...ask, message: "x".repeat(5001) }).fix, "message");
  assert.equal(read({ ...ask, topic: "refund!" }).message.topic, "other");
});

test("a failure is honest, and the log never holds their words", async () => {
  saveStatus = 500;
  const r = await post({ ...ask, puzzle: solve(puzzle(SECRET)) });
  assert.equal(r.status, 502); assert.match((await r.json()).error, /didn't go through/);
  assert.deepEqual(logged, ["contact form: save 500"]);
  saveStatus = 412;
  assert.equal((await post({ ...ask, puzzle: solve(puzzle(SECRET)) })).status, 200, "pressed twice: the first was saved");
});

test("before it is set up, it says it isn't working", async () => {
  for (const k of ["CONTACT_FORM_SECRET", "CONTACT_BUCKET", "AWS_ROLE_ARN"]) {
    const was = process.env[k]; process.env[k] = "";
    assert.equal((await GET()).status, 503); assert.equal((await post(ask)).status, 503);
    process.env[k] = was;
  }
});

test("the AWS signature matches Amazon's own library", () => {
  // Made with botocore's S3SigV4Auth from the same inputs.
  const p = signedPut({ bucket: "sb-hq-support-1", key: "form/abc.json", body: '{"a":1}', creds: { AccessKeyId: "AKTEST", SecretAccessKey: "SECRETTEST", SessionToken: "TOKENTEST" }, now: new Date("2027-01-01T00:00:00Z") });
  assert.equal(p.headers.authorization.split("Signature=")[1], "1a8b3d89b48ed8c70cab7b52d1cb97ac36c23d6ff91348800eb7b04d065590cc");
});

test("no page shows an email address, and every page links to the form", () => {
  for (const f of readdirSync(".").filter((x) => x.endsWith(".html"))) {
    const t = readFileSync(f, "utf8");
    assert.doesNotMatch(t, /mailto:|[\w.]+@sanctumboard\.com/, f);
    assert.match(t, /href="\/contact/, f);
  }
});
