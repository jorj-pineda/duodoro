#!/usr/bin/env node
// Local verification harness for Duodoro. Usage: see ../SKILL.md.
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const CLIENT = path.join(ROOT, "client");
const SERVER = path.join(ROOT, "server");
const BASE = path.join(ROOT, "test-results", "verify-duodoro");
const SCRATCH = path.join(BASE, "scratch"); // credentials, browser profiles, Supabase copy
const STATE = path.join(SCRATCH, "state.json");

// Offset from the repo's own stack (project "duodoro", 553xx) so its data is never touched.
const PROJECT = "duodoro-verify";
const PORTS = { app: 3400, socket: 3401, a: 3402, b: 3403, api: 56321, db: 56322 };
const APP = `http://127.0.0.1:${PORTS.app}`;
const SOCKET = `http://127.0.0.1:${PORTS.socket}`;
const API = `http://127.0.0.1:${PORTS.api}`;
const AUTH_KEY = "sb-127-auth-token";
const UNUSED_SERVICES = "realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor";

const clientRequire = createRequire(path.join(CLIENT, "package.json"));
const fail = (message) => { throw new Error(message); };
const output = (command, args, options = {}) =>
  execFileSync(command, args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }).trim();

const readState = () => fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : null;
const requireState = () => readState() ?? fail("No verification instance. Run `verify.mjs up`.");
const saveState = (state) => fs.writeFileSync(STATE, JSON.stringify(state, null, 2), { mode: 0o600 });
// One file per actor, so `signin a` and `signin b` can run at the same time.
const userFile = (actor) => path.join(SCRATCH, `user-${actor}.json`);
const readUser = (actor) => fs.existsSync(userFile(actor)) ? JSON.parse(fs.readFileSync(userFile(actor), "utf8")) : null;

function record(state, line) {
  fs.appendFileSync(path.join(state.evidence, "actions.log"), `${new Date().toISOString()} ${line}\n`);
  console.log(line);
}

const portOpen = (port) => new Promise((resolve) => {
  const socket = net.connect({ port, host: "127.0.0.1" });
  socket.once("connect", () => { socket.destroy(); resolve(true); });
  socket.once("error", () => resolve(false));
});

async function until(label, probe, seconds) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    if (await probe().catch(() => false)) return;
    await sleep(250);
  }
  fail(`Timed out waiting for ${label}.`);
}

/** PIDs get reused, so a process is ours only when its start time matches too. */
function startedAt(pid) {
  try { return output("ps", ["-o", "lstart=", "-p", String(pid)]); } catch { return ""; }
}
const isOurs = ({ pid, started }) => started !== "" && startedAt(pid) === started;

function dockerNames(kind) {
  const args = kind === "volume" ? ["volume", "ls"] : ["ps", "-a"];
  const format = kind === "volume" ? "{{.Name}}" : "{{.Names}}";
  return output("docker", [...args, "--filter", `label=com.supabase.cli.project=${PROJECT}`, "--format", format])
    .split("\n").filter(Boolean);
}

/** Identifies the app source, so a build made before an edit is reported as stale. */
function sourceFingerprint() {
  const dirs = ["client", "server", "shared", "supabase"];
  const hash = createHash("sha256");
  for (const dir of dirs) hash.update(output("git", ["rev-parse", `HEAD:${dir}`]));
  hash.update(output("git", ["diff", "HEAD", "--binary", "--", ...dirs], { maxBuffer: 1 << 28 }));
  for (const file of output("git", ["ls-files", "-o", "--exclude-standard", "--", ...dirs]).split("\n").filter(Boolean)) {
    hash.update(file).update(fs.readFileSync(path.join(ROOT, file)));
  }
  return hash.digest("hex").slice(0, 16);
}

function runLogged(name, command, args, options) {
  return new Promise((resolve, reject) => {
    const log = path.join(SCRATCH, `${name}.log`);
    const fd = fs.openSync(log, "a");
    const child = spawn(command, args, { ...options, stdio: ["ignore", fd, fd] });
    fs.closeSync(fd);
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${name} failed. Read ${log}`)));
  });
}

function startProcess(state, name, command, args, options, logDir) {
  const fd = fs.openSync(path.join(logDir, `${name}.log`), "a");
  const child = spawn(command, args, { ...options, detached: true, stdio: ["ignore", fd, fd] });
  fs.closeSync(fd);
  child.on("error", () => {}); // The readiness wait reports it.
  child.unref();
  state.processes[name] = { pid: child.pid, started: startedAt(child.pid) };
  saveState(state);
}

async function up() {
  if (readState()) fail("An instance already exists. Run `doctor` to reuse it or `down` to remove it.");
  try { output("docker", ["info"]); } catch { fail("Docker is not running. Start Docker Desktop first."); }
  for (const [name, port] of Object.entries(PORTS)) {
    if (await portOpen(port)) fail(`Port ${port} (${name}) is in use by something this run did not start.`);
  }
  const leftovers = [...dockerNames("container"), ...dockerNames("volume")];
  if (leftovers.length) fail(`Another checkout owns the ${PROJECT} stack: ${leftovers.join(", ")}`);

  const runId = new Date().toISOString().replace(/[:.]/g, "-");
  const state = { runId, evidence: path.join(BASE, "evidence", runId), processes: {}, fingerprint: sourceFingerprint() };
  fs.rmSync(SCRATCH, { recursive: true, force: true });
  fs.mkdirSync(SCRATCH, { recursive: true, mode: 0o700 });
  fs.mkdirSync(state.evidence, { recursive: true });
  saveState(state); // From here on, `down` can clean up a failed launch.

  const supabaseDir = path.join(SCRATCH, "supabase");
  fs.cpSync(path.join(ROOT, "supabase", "migrations"), path.join(supabaseDir, "migrations"), { recursive: true });
  const config = fs.readFileSync(path.join(ROOT, "supabase", "config.toml"), "utf8")
    .replace(/^project_id = .*$/m, `project_id = "${PROJECT}"`)
    .replace(/\b55(3\d\d)\b/g, "56$1")
    .replace(/^inspector_port = .*$/m, "inspector_port = 8193");
  fs.writeFileSync(path.join(supabaseDir, "config.toml"), config);

  console.log("Starting an empty Supabase and applying every migration...");
  const install = (name, cwd) => fs.existsSync(path.join(cwd, "node_modules"))
    ? null : runLogged(`install-${name}`, "npm", ["ci", "--no-audit", "--no-fund"], { cwd });
  // Settle all of them: `down` must not race a `supabase start` still in flight.
  const setup = await Promise.allSettled([
    runLogged("supabase-start", "supabase", ["start", "--workdir", SCRATCH, "-x", UNUSED_SERVICES], { cwd: SCRATCH }),
    install("client", CLIENT),
    install("server", SERVER),
  ]);
  const broken = setup.find((result) => result.status === "rejected");
  if (broken) throw broken.reason;

  const local = JSON.parse(output("supabase", ["status", "--workdir", SCRATCH, "--output", "json"]));
  if (local.API_URL !== API) fail("Supabase did not start on the verification port.");
  state.keys = { anon: local.ANON_KEY, service: local.SERVICE_ROLE_KEY };
  saveState(state);

  const { chromium } = clientRequire("@playwright/test");
  if (!fs.existsSync(chromium.executablePath())) fail("Chromium is missing. Run `npx playwright install chromium` in client/.");

  // Explicit values win over any .env file, so no deployment setting is ever used.
  const env = {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: API,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: state.keys.anon,
    NEXT_PUBLIC_SOCKET_URL: SOCKET,
    NEXT_TELEMETRY_DISABLED: "1",
  };
  console.log("Building the client against the local stack...");
  await runLogged("build", "npm", ["run", "build"], { cwd: CLIENT, env });

  startProcess(state, "server", process.execPath, ["index.js"], {
    cwd: SERVER,
    env: { ...process.env, PORT: String(PORTS.socket), NODE_ENV: "development", ALLOWED_ORIGIN: APP,
      SUPABASE_URL: API, SUPABASE_SERVICE_KEY: state.keys.service, FOCUS_QUEUE_URL: "",
      RECONNECT_GRACE_MS: "", ABUSE_TRUSTED_PROXY_CIDRS: "" },
  }, state.evidence);
  startProcess(state, "client", process.execPath,
    [clientRequire.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(PORTS.app)],
    { cwd: CLIENT, env }, state.evidence);
  for (const actor of ["a", "b"]) {
    startProcess(state, `browser-${actor}`, chromium.executablePath(), [
      "--headless", `--remote-debugging-port=${PORTS[actor]}`, `--user-data-dir=${path.join(SCRATCH, `profile-${actor}`)}`,
      "--window-size=1280,900", "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
      "--use-mock-keychain", "--mute-audio", "about:blank",
    ], {}, SCRATCH);
  }
  await until("the socket server", async () => (await fetch(`${SOCKET}/ready`)).ok, 30);
  await until("the client", async () => (await fetch(APP)).ok, 30);
  for (const actor of ["a", "b"]) {
    await until(`browser ${actor}`, async () => (await fetch(`http://127.0.0.1:${PORTS[actor]}/json/version`)).ok, 30);
  }
  await doctor();
  console.log(`Evidence: ${state.evidence}`);
}

async function doctor() {
  const state = requireState();
  const checks = [];
  const check = async (name, probe) => {
    let ok = false;
    try { ok = Boolean(await probe()); } catch { /* reported as a failed check */ }
    checks.push(ok);
    console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
  };
  for (const [name, port] of [["server", PORTS.socket], ["client", PORTS.app], ["browser-a", PORTS.a], ["browser-b", PORTS.b]]) {
    await check(`${name} is ours and owns port ${port}`, () => {
      const owned = state.processes[name];
      return owned && isOurs(owned) &&
        output("lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"]).split("\n").includes(String(owned.pid));
    });
  }
  await check("build matches the current source", () => state.fingerprint === sourceFingerprint());
  await check("socket server reports the database ready", async () => {
    const body = await (await fetch(`${SOCKET}/ready`)).json();
    return body.ok && body.dependencies?.database === "ready";
  });
  await check("client serves Duodoro", async () => (await (await fetch(APP)).text()).includes("Duodoro"));
  await check("Supabase Auth is healthy", async () =>
    (await fetch(`${API}/auth/v1/health`, { headers: { apikey: state.keys.anon } })).ok);
  await check("every migration is applied", () => {
    const expected = fs.readdirSync(path.join(ROOT, "supabase", "migrations")).filter((file) => file.endsWith(".sql")).length;
    return Number(query("select count(*) from supabase_migrations.schema_migrations", ["-tA"])) === expected;
  });
  for (const actor of ["a", "b"]) {
    const user = readUser(actor);
    if (!user) continue;
    await check(`actor ${actor} has a valid session`, () => withPage(actor, async (page) => {
      const token = await page.evaluate((key) => JSON.parse(localStorage.getItem(key))?.access_token, AUTH_KEY);
      const response = await fetch(`${API}/auth/v1/user`, { headers: { apikey: state.keys.anon, Authorization: `Bearer ${token}` } });
      return (await response.json()).id === user.id;
    }));
  }
  if (checks.includes(false)) fail("This instance is not worth driving. Run `down`, then `up`.");
}

async function withPage(actor, use) {
  if (!["a", "b"].includes(actor)) fail("Actor must be a or b.");
  const { chromium } = clientRequire("@playwright/test");
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORTS[actor]}`);
  try {
    const page = browser.contexts()[0].pages()[0];
    return await use(page);
  } finally {
    await browser.close(); // Disconnects only; the browser keeps running.
  }
}

async function signin(actor) {
  const state = requireState();
  if (!["a", "b"].includes(actor)) fail("Actor must be a or b.");
  const { createClient } = clientRequire("@supabase/supabase-js");
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  let user = readUser(actor);
  if (!user) {
    const email = `verify-${randomUUID()}@example.com`;
    const password = randomUUID();
    const admin = createClient(API, state.keys.service, options);
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) fail(`Could not create the disposable user: ${created.error.message}`);
    user = { id: created.data.user.id, email, password };
    fs.writeFileSync(userFile(actor), JSON.stringify(user), { mode: 0o600 });
  }
  const signedIn = await createClient(API, state.keys.anon, options).auth
    .signInWithPassword({ email: user.email, password: user.password });
  if (signedIn.error) fail(`Could not sign in: ${signedIn.error.message}`);
  await withPage(actor, async (page) => {
    if (!page.url().startsWith(APP)) await page.goto(APP);
    await page.evaluate(([key, session]) => localStorage.setItem(key, session), [AUTH_KEY, JSON.stringify(signedIn.data.session)]);
    await page.reload();
  });
  record(state, `signin ${actor}: user ${user.id}`);
}

const textMatcher = (value) => /^\/.+\/$/.test(value) ? new RegExp(value.slice(1, -1)) : value;
const byRole = (scope, role, name) =>
  scope.getByRole(role, name === undefined ? {} : { name: textMatcher(name), exact: true });

async function capture(state, page, actor, label) {
  if (!/^[\w-]+$/.test(label ?? "")) fail("Give the capture a label made of letters, digits, - or _.");
  const file = path.join(state.evidence, `${label}-${actor}`);
  await page.screenshot({ path: `${file}.png` });
  fs.writeFileSync(`${file}.aria.txt`, `${page.url()}\n${await page.title()}\n${await page.locator("body").ariaSnapshot()}\n`);
  return `${file}.png`;
}

const VERBS = {
  goto: async ({ page }, target) => {
    const url = new URL(target, APP);
    if (url.origin !== APP) fail(`Only ${APP} may be driven.`);
    await page.goto(url.href);
  },
  reload: ({ page }) => page.reload(),
  click: ({ scope }, role, name) => byRole(scope, role, name).click(),
  fill: ({ scope }, role, name, value) => byRole(scope, role, name).fill(value ?? fail("fill needs a value.")),
  press: ({ page }, key) => page.keyboard.press(key),
  see: ({ scope, timeout }, role, name) => byRole(scope, role, name).waitFor({ state: "visible", timeout }),
  gone: ({ scope, timeout }, role, name) => byRole(scope, role, name).waitFor({ state: "hidden", timeout }),
  text: ({ scope, timeout }, value) => scope.getByText(textMatcher(value), { exact: true }).waitFor({ state: "visible", timeout }),
  read: ({ scope }, role, name) => byRole(scope, role, name).innerText(),
  aria: ({ scope, page }) => (scope === page ? page.locator("body") : scope).ariaSnapshot(),
  storage: ({ page }, key) => page.evaluate((item) => localStorage.getItem(item), key),
  clipboard: async ({ page }) => {
    await page.context().grantPermissions(["clipboard-read"], { origin: APP });
    return page.evaluate(() => navigator.clipboard.readText());
  },
  shot: ({ state, page, actor }, label) => capture(state, page, actor, label),
};

async function act(actor, verb, ...rest) {
  const state = requireState();
  const run = Object.hasOwn(VERBS, verb ?? "") ? VERBS[verb] : fail(`Unknown verb. Use one of: ${Object.keys(VERBS).join(", ")}`);
  const flag = (name) => {
    const index = rest.indexOf(name);
    return index < 0 ? undefined : rest.splice(index, 2)[1];
  };
  const within = flag("--in");
  const timeout = Number(flag("--timeout") ?? 15) * 1000;
  const line = `act ${actor} ${verb} ${rest.map((part) => JSON.stringify(part)).join(" ")}${within ? ` --in ${JSON.stringify(within)}` : ""}`;
  await withPage(actor, async (page) => {
    page.setDefaultTimeout(timeout);
    page.on("pageerror", (error) => record(state, `PAGE ERROR ${actor}: ${error.message}`));
    const [role, ...name] = (within ?? "").split(":");
    const scope = within ? byRole(page, role, name.length ? name.join(":") : undefined) : page;
    try {
      const result = await run({ state, page, scope, actor, timeout }, ...rest);
      record(state, `ok   ${line}${typeof result === "string" ? `\n${result}` : ""}`);
    } catch (error) {
      record(state, `FAIL ${line}\n${error.message}`);
      const shot = await capture(state, page, actor, `failure-${Date.now()}`).catch(() => "no screenshot");
      fail(`Action failed. ${shot}`);
    }
  });
}

/** Reads the verification database as a superuser in a read-only transaction. */
function query(statement, flags = []) {
  return output("docker", ["exec", "-e", "PGOPTIONS=-c default_transaction_read_only=on",
    `supabase_db_${PROJECT}`, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", ...flags, "-c", statement]);
}

function sql(statement) {
  const state = requireState();
  record(state, `sql ${statement}\n${query(statement ?? fail("sql needs a statement."))}`);
}

async function down() {
  const state = requireState();
  await Promise.all(Object.entries(state.processes).map(async ([name, owned]) => {
    if (!isOurs(owned)) return console.log(`${name} already stopped`);
    process.kill(owned.pid, "SIGTERM");
    // The server drains focus writes for up to 25 seconds.
    await until(`${name} to stop`, async () => !isOurs(owned), 30).catch(() => process.kill(owned.pid, "SIGKILL"));
  }));
  if (fs.existsSync(path.join(SCRATCH, "supabase"))) {
    output("supabase", ["stop", "--no-backup", "--project-id", PROJECT, "--workdir", SCRATCH]);
  }
  const remaining = [...dockerNames("container"), ...dockerNames("volume")];
  if (remaining.length) fail(`Supabase left ${remaining.join(", ")}. State kept; run \`down\` again.`);
  fs.rmSync(SCRATCH, { recursive: true, force: true });
  for (const port of Object.values(PORTS)) if (await portOpen(port)) fail(`Port ${port} is still open.`);
  console.log(`Clean. Evidence kept: ${state.evidence}`);
  console.log(fs.readdirSync(state.evidence).map((file) => `  ${file}`).join("\n"));
}

const COMMANDS = { up, doctor, signin, act, sql, down };
const [command, ...args] = process.argv.slice(2);
try {
  if (!Object.hasOwn(COMMANDS, command ?? "")) fail(`Usage: verify.mjs <${Object.keys(COMMANDS).join("|")}> ...`);
  await COMMANDS[command](...args);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
