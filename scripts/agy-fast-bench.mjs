#!/usr/bin/env node
// Compare Claude Code with and without the agy-fast plugin on this project.
//
//   node scripts/agy-fast-bench.mjs            full run (36 sessions)
//   node scripts/agy-fast-bench.mjs --reps 1   quick run (9 sessions)
//   node scripts/agy-fast-bench.mjs --help     all options
//
// Works on Windows, macOS and Linux. Needs Node 20+, git, and Claude Code logged in.
// All work happens on copies in <home>/agy-fast-bench; this repository is not changed.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const WIN = process.platform === 'win32';
const COMMIT = '3bac018'; // the answers and planted bugs below are only valid for this version
const REPO_URL = 'https://github.com/syaarif-ai/suara-buku';
const PLUGIN = 'agy-fast@0.4.0';
const MARKER = '.agy-fast-bench';
const RUN_TIMEOUT_MS = 10 * 60_000;
const ARM_LABEL = { off: 'Without plugin', mcp: 'Plugin only', rules: 'Plugin + rules' };

// ---------- options ----------

const HELP = `Usage: node agy-fast-bench.mjs [options]

  --reps N        repeats per task and setup (default 4)
  --model NAME    model to use (default sonnet)
  --tasks LIST    explore,rename,bugfix (default all)
  --arms LIST     off,mcp,rules (default all)
  --serial        run one session at a time instead of one per setup side by side
  --dir PATH      working folder (default <home>/agy-fast-bench)
  --keep          keep the project copies afterwards
  --yes           do not ask before starting
  --help          show this text`;

function fail(msg) {
  console.error(`\nERROR: ${msg}`);
  process.exit(1);
}

function parseArgs(argv) {
  const o = { reps: 4, model: 'sonnet', tasks: ['explore', 'rename', 'bugfix'], arms: ['off', 'mcp', 'rules'], dir: path.join(os.homedir(), 'agy-fast-bench') };
  const list = (v, allowed, name) => {
    const xs = v.split(',').map((s) => s.trim()).filter(Boolean);
    const bad = xs.filter((x) => !allowed.includes(x));
    if (!xs.length || bad.length) fail(`${name} must be from: ${allowed.join(', ')}`);
    return allowed.filter((x) => xs.includes(x));
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => argv[++i] ?? fail(`${a} needs a value`);
    if (a === '--help' || a === '-h') { console.log(HELP); process.exit(0); }
    else if (a === '--reps') o.reps = Number(val());
    else if (a === '--model') o.model = val();
    else if (a === '--tasks') o.tasks = list(val(), o.tasks, '--tasks');
    else if (a === '--arms') o.arms = list(val(), o.arms, '--arms');
    else if (a === '--dir') o.dir = path.resolve(val());
    else if (['--serial', '--keep', '--yes'].includes(a)) o[a.slice(2)] = true;
    else fail(`Unknown option ${a}\n\n${HELP}`);
  }
  if (!Number.isInteger(o.reps) || o.reps < 1 || o.reps > 50) fail('--reps must be a whole number from 1 to 50');
  if (!/^[\w.[\]-]+$/.test(o.model)) fail('--model has unexpected characters');
  return o;
}

const opt = parseArgs(process.argv.slice(2));
const ROOT = opt.dir;
const at = (...p) => path.join(ROOT, ...p);

// ---------- process helpers ----------

/** Run a program directly (no shell). Returns { code, out }. */
function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 64e6, windowsHide: true });
  return { code: r.error ? -1 : r.status, out: (r.stdout ?? '') + (r.stderr ?? '') + (r.error ? String(r.error) : '') };
}
const git = (cwd, ...args) => run('git', ['-c', 'core.autocrlf=false', ...args], cwd);
const node = (cwd, ...args) => run(process.execPath, args, cwd);

/** Run through the shell: npm and claude can be .cmd files on Windows. Callers pass fixed or checked text only. */
function shell(line, cwd, { stdin, timeout } = {}) {
  return new Promise((resolve) => {
    const env = { ...process.env, AGY_FAST_AUTO_UPDATE: 'off' };
    const p = spawn(line, { cwd, shell: true, env, windowsHide: true, detached: !WIN });
    let out = '', err = '', timedOut = false;
    p.stdout.setEncoding('utf8').on('data', (d) => (out += d));
    p.stderr.setEncoding('utf8').on('data', (d) => (err += d));
    const timer = timeout && setTimeout(() => {
      timedOut = true;
      // end the shell together with the program it started
      if (WIN) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true });
      else try { process.kill(-p.pid, 'SIGKILL'); } catch { /* already gone */ }
    }, timeout);
    p.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out, err: err + e, timedOut }); });
    p.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err, timedOut }); });
    p.stdin.on('error', () => {});
    p.stdin.end(stdin ?? '');
  });
}

// ---------- tasks ----------

const RENAMES = { flattenOutline: 'outlineRows', toParagraphs: 'joinParagraphs', wordsMatch: 'looselyEqual', sectionFragments: 'fragmentsOf', addFragment: 'appendFragment' };

const PROMPTS = {
  explore: `Answer these questions about this codebase. Do not modify any files. Verify each answer in the code.
q1: Which files under src/ import the \`db\` value (not just types or other names) from the db module?
q2: Which files under src/ actually call localStorage methods in code (not only mention it in a comment)?
q3: Which files under src/ call flattenOutline, excluding the file that defines it?
q4: Which files under src/ call paragraphGroups, excluding the file that defines it?
q5: What is the minimum word length at which wordsMatch tolerates one typo?
q6: What is the maximum heading level bookBlocks can produce?
q7: What delay in milliseconds does autosave wait before flushing to the file?
q8: What exact localStorage key records that the welcome panel was dismissed?
End your reply with one JSON object in a \`\`\`json code block with keys q1..q8. File lists are arrays of repo-relative paths; q5-q7 are numbers; q8 is a string.`,
  rename: `Rename these functions everywhere they are used (src/ and tests/, including imports and comments), without changing behaviour:
${Object.entries(RENAMES).map(([a, b]) => `${a} -> ${b}`).join('\n')}
Then confirm that \`npx tsc -b\`, \`npx vitest run\` and \`npx vite build\` all pass. Do not commit.`,
  bugfix: 'Some unit tests in this project are failing (`npx vitest run`). Find and fix the bugs in src/. Do not change the tests. When done, confirm that `npx vitest run` and `npx tsc -b` both pass. Do not commit.',
};

const ANSWERS = {
  q1: ['src/App.tsx', 'src/actions.ts', 'src/autosave.ts', 'src/components/Panels.tsx', 'src/export/json.ts'],
  q2: ['src/App.tsx', 'src/actions.ts', 'src/autosave.ts', 'src/components/Panels.tsx', 'src/main.tsx', 'src/settings.ts'],
  q3: ['src/App.tsx', 'src/components/Outline.tsx', 'src/components/Panels.tsx', 'src/components/RecordBar.tsx', 'src/components/SectionView.tsx', 'src/export/markdown.ts'],
  q4: ['src/components/SectionView.tsx'],
  q5: 5, q6: 6, q7: 1500, q8: 'suara-buku:welcomed',
};

const BUGS = [
  ['src/commands/numbers.ts', 'cur += lastUnit * 9;', 'cur += lastUnit * 10;'],
  ['src/commands/normalize.ts', 'return len >= 5 && editDistance', 'return len >= 9 && editDistance'],
  ['src/export/markdown.ts', 'level: Math.min(depth - base + 2, 6)', 'level: Math.min(depth - base + 1, 6)'],
  ['src/commands/parser.ts', "    kind = 'section';\n    k = i + 2;", "    kind = 'section';\n    k = i + 1;"],
];

// ---------- grading ----------

const tsc = (cwd) => node(cwd, 'node_modules/typescript/bin/tsc', '-b').code === 0;
const vitest = (cwd) => node(cwd, 'node_modules/vitest/vitest.mjs', 'run').code === 0;

function sourceText(dir) {
  let s = '';
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) s += sourceText(p);
    else if (/\.(tsx?|mjs|js)$/.test(e.name)) s += fs.readFileSync(p, 'utf8') + '\n';
  }
  return s;
}

/** Returns a list of problems; empty means the task was done correctly. */
function grade(task, W, reply) {
  const bad = [];
  if (task === 'explore') {
    let got = {};
    try { got = JSON.parse([...reply.matchAll(/```json\s*([\s\S]*?)```/g)].at(-1)[1]); } catch { return ['no JSON answer']; }
    const norm = (v) => JSON.stringify(Array.isArray(v) ? v.map((x) => String(x).replaceAll('\\', '/').replace(/^\.\//, '')).sort() : v);
    for (const [q, want] of Object.entries(ANSWERS)) if (norm(got[q]) !== norm(want)) bad.push(`${q} wrong`);
    if (git(W, 'status', '--porcelain').out.trim()) bad.push('files were modified');
    return bad;
  }
  if (task === 'rename') {
    const text = sourceText(path.join(W, 'src')) + sourceText(path.join(W, 'tests'));
    for (const [a, b] of Object.entries(RENAMES)) {
      if (new RegExp(`\\b${a}\\b`).test(text)) bad.push(`${a} still present`);
      if (!new RegExp(`\\b${b}\\b`).test(text)) bad.push(`${b} missing`);
    }
  } else {
    if (git(W, 'diff', '--quiet', '--', 'tests').code !== 0) bad.push('tests were changed');
    // grade against the original tests whatever happened to the copy
    git(W, 'checkout', '--', 'tests');
  }
  if (!tsc(W)) bad.push('type check fails');
  if (!vitest(W)) bad.push('unit tests fail');
  return bad;
}

// ---------- one Claude session ----------

// Shell and edit tools are allowed without asking because nobody is there to click; they
// run inside a throwaway copy. Tools that message, schedule or start other agents are removed.
const ALLOW = 'Bash,PowerShell,Read,Edit,Write,Glob,Grep,mcp__agy-fast';
const DENY = 'SendMessage,PushNotification,SendUserFile,CronCreate,CronDelete,ScheduleWakeup,Task,Workflow,ListAgents,ReadNotifications,WebSearch,WebFetch';

function claude(arm, cwd, prompt) {
  // paths are relative so the command line stays free of spaces and special characters
  const up = path.relative(cwd, ROOT).replaceAll('\\', '/');
  const args = [
    '-p', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
    '--strict-mcp-config', '--mcp-config', `${up}/${arm === 'off' ? 'off' : 'on'}.json`,
    '--setting-sources', 'project', '--model', opt.model, '--max-budget-usd', '3',
    '--permission-mode', 'acceptEdits', '--allowedTools', ALLOW, '--disallowedTools', DENY,
  ];
  if (arm === 'rules') args.push('--append-system-prompt-file', `${up}/rules.md`);
  return shell(['claude', ...args.map((a) => `"${a}"`)].join(' '), cwd, { stdin: prompt, timeout: RUN_TIMEOUT_MS });
}

function readStream(text) {
  const s = { requests: new Set(), tools: 0, pluginTools: 0, result: null, init: null };
  for (const line of text.split('\n')) {
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    if (d.type === 'system' && d.subtype === 'init') s.init = d;
    else if (d.type === 'result') s.result = d;
    else if (d.type === 'assistant') {
      s.requests.add(d.message.id);
      for (const c of d.message.content) if (c.type === 'tool_use') { s.tools++; if (c.name.startsWith('mcp__agy-fast')) s.pluginTools++; }
    }
  }
  return s;
}

const linkModules = (dir) => fs.symlinkSync(at('modules', 'node_modules'), path.join(dir, 'node_modules'), WIN ? 'junction' : 'dir');

async function removeCopy(dir) {
  // drop the link first so the shared node_modules can never be deleted through it
  const link = path.join(dir, 'node_modules');
  try { if (fs.lstatSync(link).isSymbolicLink()) fs.unlinkSync(link); } catch { /* no link */ }
  try { await fsp.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); }
  catch (e) { console.warn(`  (could not remove ${dir}: ${e.code})`); }
}

async function session(task, arm, rep) {
  const id = `${task}-${arm}-${rep}`;
  const W = at('work', id);
  await fsp.cp(at(task === 'bugfix' ? 'buggy' : 'clean'), W, { recursive: true });
  linkModules(W);
  const r = await claude(arm, W, PROMPTS[task]);
  fs.writeFileSync(at('runs', `${id}.jsonl`), r.out);
  if (r.err) fs.writeFileSync(at('runs', `${id}.err.txt`), r.err);
  const s = readStream(r.out);
  const res = s.result;
  let problems;
  if (r.timedOut) problems = ['timed out'];
  else if (!res) problems = [`no result (exit ${r.code}) ${r.err.trim().slice(0, 200)}`];
  else if (res.is_error) problems = [`Claude error: ${String(res.result ?? res.subtype).slice(0, 200)}`];
  else problems = grade(task, W, res.result ?? '');
  if (!opt.keep) await removeCopy(W);
  const u = res?.usage ?? {};
  const row = {
    task, arm, rep, ok: !problems.length, problems,
    // a session that broke off has no comparable time or cost
    measured: !!res && !res.is_error && !r.timedOut,
    seconds: (res?.duration_ms ?? 0) / 1000,
    requests: s.requests.size,
    tools: s.tools,
    pluginTools: s.pluginTools,
    inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    outputTokens: u.output_tokens ?? 0,
    cost: res?.total_cost_usd ?? 0,
    denied: res?.permission_denials?.length ?? 0,
  };
  console.log(`  ${row.ok ? 'ok  ' : 'FAIL'} ${ARM_LABEL[arm].padEnd(15)} ${row.seconds.toFixed(1).padStart(6)} s  ${row.requests} requests  $${row.cost.toFixed(3)}${problems.length ? '  ' + problems.join('; ') : ''}`);
  return row;
}

// ---------- setup ----------

async function setup() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 20) fail(`Node 20 or newer is needed (this is ${process.version}).`);
  if (run('git', ['--version']).code !== 0) fail('git was not found. On Windows install Git for Windows: https://git-scm.com/download/win');
  const cv = await shell('claude --version', os.homedir());
  if (cv.code !== 0) fail('Claude Code was not found. Check that "claude --version" works in this terminal.');
  console.log(`Node ${process.version}, Claude Code ${cv.out.trim()}, ${os.type()} ${os.release()}`);

  if (fs.existsSync(ROOT)) {
    if (!fs.existsSync(at(MARKER))) fail(`${ROOT} exists and was not made by this script. Pick another folder with --dir.`);
    for (const d of ['work', 'clean', 'buggy']) {
      if (!fs.existsSync(at(d))) continue;
      if (d === 'work') for (const w of fs.readdirSync(at(d))) await removeCopy(at(d, w));
      await removeCopy(at(d));
    }
    // earlier results are kept under their own name
    if (fs.existsSync(at('runs'))) fs.renameSync(at('runs'), at(`runs-old-${Date.now()}`));
  }
  fs.mkdirSync(at('work'), { recursive: true });
  fs.mkdirSync(at('runs'));
  fs.writeFileSync(at(MARKER), 'made by agy-fast-bench.mjs\n');

  console.log('Copying the project...');
  const here = path.dirname(fileURLToPath(import.meta.url));
  const local = run('git', ['rev-parse', '--show-toplevel'], here).out.trim();
  const hasCommit = run('git', ['cat-file', '-e', `${COMMIT}^{commit}`], here).code === 0;
  const from = hasCommit ? local : REPO_URL;
  let r = git(ROOT, 'clone', '--quiet', '--no-hardlinks', from, 'clean');
  if (r.code !== 0) fail(`Could not copy the project from ${from}:\n${r.out}`);
  r = git(at('clean'), 'checkout', '--quiet', COMMIT);
  if (r.code !== 0) fail(`Could not check out version ${COMMIT}:\n${r.out}`);
  // drop the history: it would show the sessions the fixed code
  await fsp.rm(at('clean', '.git'), { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });

  const lock = fs.readFileSync(at('clean', 'package-lock.json'), 'utf8');
  const stamp = at('modules', 'package-lock.json');
  if (!fs.existsSync(at('modules', 'installed')) || fs.readFileSync(stamp, 'utf8') !== lock) {
    console.log('Installing the project dependencies (once)...');
    fs.mkdirSync(at('modules'), { recursive: true });
    fs.writeFileSync(stamp, lock);
    fs.copyFileSync(at('clean', 'package.json'), at('modules', 'package.json'));
    const n = await shell('npm ci --ignore-scripts --no-audit --no-fund', at('modules'));
    if (n.code !== 0) fail(`npm ci failed:\n${n.err}`);
    fs.writeFileSync(at('modules', 'installed'), '');
  }
  const pluginDir = at('plugin', 'node_modules', 'agy-fast');
  if (!fs.existsSync(path.join(pluginDir, 'dist', 'mcp-server.mjs'))) {
    console.log(`Downloading ${PLUGIN} (into the benchmark folder only)...`);
    fs.mkdirSync(at('plugin'), { recursive: true });
    fs.writeFileSync(at('plugin', 'package.json'), '{"private":true}');
    const n = await shell(`npm install ${PLUGIN} --ignore-scripts --no-audit --no-fund`, at('plugin'));
    if (n.code !== 0) fail(`Could not install the plugin:\n${n.err}`);
  }
  fs.writeFileSync(at('off.json'), '{"mcpServers":{}}');
  fs.writeFileSync(at('on.json'), JSON.stringify({
    mcpServers: { 'agy-fast': {
      command: process.execPath,
      args: [path.join(pluginDir, 'dist', 'mcp-server.mjs')],
      env: { AGY_FAST_AUTO_UPDATE: 'off', AGY_FAST_CACHE_DIR: at('plugin', 'cache') },
    } },
  }, null, 2));
  const rules = spawnSync(process.execPath, [path.join(pluginDir, 'scripts', 'install.mjs'), 'mcp-config', '--rules'], {
    encoding: 'utf8', windowsHide: true, env: { ...process.env, AGY_FAST_AUTO_UPDATE: 'off', AGY_FAST_CACHE_DIR: at('plugin', 'cache') },
  });
  if (rules.status !== 0 || !rules.stdout.includes('agy-fast')) fail(`Could not print the plugin's rules:\n${rules.stderr}`);
  fs.writeFileSync(at('rules.md'), rules.stdout);

  await fsp.cp(at('clean'), at('buggy'), { recursive: true });
  for (const [file, good, bad] of BUGS) {
    const p = at('buggy', file);
    const s = fs.readFileSync(p, 'utf8');
    if (s.split(good).length !== 2) fail(`Could not plant the bug in ${file}`);
    fs.writeFileSync(p, s.replace(good, () => bad));
  }
  console.log('Checking the copies...');
  for (const d of ['clean', 'buggy']) {
    const D = at(d);
    git(D, 'init', '--quiet');
    git(D, 'config', 'core.autocrlf', 'false');
    // .gitignore's "node_modules" may not match a link on every system
    fs.appendFileSync(path.join(D, '.git', 'info', 'exclude'), '\nnode_modules\n');
    git(D, 'add', '-A');
    const c = git(D, '-c', 'user.name=bench', '-c', 'user.email=bench@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'init');
    if (c.code !== 0) fail(`Could not prepare ${d}:\n${c.out}`);
    linkModules(D);
    if (!tsc(D)) fail(`The type check fails on the ${d} copy, so results would mean nothing.`);
    if (vitest(D) !== (d === 'clean')) fail(`The unit tests should ${d === 'clean' ? 'pass' : 'fail'} on the ${d} copy, but do not.`);
    fs.unlinkSync(path.join(D, 'node_modules'));
    fs.rmSync(path.join(D, 'tsconfig.tsbuildinfo'), { force: true });
    if (git(D, 'status', '--porcelain').out.trim()) fail(`The ${d} copy is not clean after its checks.`);
  }
}

/** One tiny session per configuration, so a login or plugin problem shows before the real runs. */
async function preflight() {
  console.log('Checking that Claude Code answers in each setup...');
  let cost = 0;
  for (const arm of opt.arms) {
    const r = await claude(arm, at('clean'), 'Reply with only the word ok.');
    const s = readStream(r.out);
    if (!s.result || s.result.is_error) fail(`Claude Code did not answer. Run "claude" once and log in.\n${s.result?.result ?? r.err}`);
    const n = s.init.tools.filter((t) => t.startsWith('mcp__agy-fast')).length;
    if (arm === 'off' ? n !== 0 : n !== 5) fail(`Setup "${ARM_LABEL[arm]}" has ${n} plugin tools: ${JSON.stringify(s.init.mcp_servers)}`);
    cost += s.result.total_cost_usd;
    if (arm === opt.arms[0]) console.log(`  model: ${s.init.model}`);
  }
  return cost;
}

// ---------- report ----------

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

function report(rows, extraCost) {
  const METRICS = [
    ['Time (s)', 'seconds', (v) => v.toFixed(1)],
    ['Model round trips', 'requests', (v) => v.toFixed(1)],
    ['Tool calls', 'tools', (v) => v.toFixed(1)],
    ['  of which plugin', 'pluginTools', (v) => v.toFixed(1)],
    ['Input tokens', 'inputTokens', (v) => `${(v / 1000).toFixed(0)}k`],
    ['Output tokens', 'outputTokens', (v) => v.toFixed(0)],
    ['Cost at list prices', 'cost', (v) => `$${v.toFixed(3)}`],
  ];
  const out = [`# Claude Code with and without agy-fast`, '', `${new Date().toISOString()} | ${os.type()} ${os.release()} | model ${opt.model} | ${opt.reps} repeats${opt.serial ? ' | serial' : ''}`, ''];
  const table = (title, sel) => {
    // compare only rounds where every setup finished, so the averages cover the same work
    const rounds = [...new Set(sel.map((r) => `${r.task}|${r.rep}`))];
    const full = new Set(rounds.filter((k) => sel.filter((r) => `${r.task}|${r.rep}` === k && r.measured).length === opt.arms.length));
    const used = sel.filter((r) => full.has(`${r.task}|${r.rep}`));
    const lines = [['Average', ...opt.arms.map((a) => ARM_LABEL[a])]];
    lines.push(['Correct', ...opt.arms.map((a) => { const x = sel.filter((r) => r.arm === a); return `${x.filter((r) => r.ok).length}/${x.length}`; })]);
    if (full.size) for (const [label, key, fmt] of METRICS) {
      const vals = opt.arms.map((a) => mean(used.filter((r) => r.arm === a).map((r) => r[key])));
      const base = opt.arms[0] === 'off' && key !== 'pluginTools' ? vals[0] : 0;
      lines.push([label, ...vals.map((v, i) => fmt(v) + (i && base ? ` (${v >= base ? '+' : ''}${((v / base - 1) * 100).toFixed(0)}%)` : ''))]);
    }
    const w = lines[0].map((_, i) => Math.max(...lines.map((l) => l[i].length)));
    const fmtLine = (l) => `| ${l.map((c, i) => c.padEnd(w[i])).join(' | ')} |`;
    out.push(`## ${title}`, '', fmtLine(lines[0]), `|${w.map((n) => '-'.repeat(n + 2)).join('|')}|`, ...lines.slice(1).map(fmtLine), '');
    if (full.size < rounds.length) out.push(`${rounds.length - full.size} round(s) left out of the averages because a session did not finish.`, '');
    return { used, full };
  };
  const all = table('All tasks', rows);
  if (opt.arms[0] === 'off' && opt.arms.length > 1) {
    for (const a of opt.arms.slice(1)) {
      const won = (key) => [...all.full].filter((k) => {
        const get = (arm) => all.used.find((r) => r.arm === arm && `${r.task}|${r.rep}` === k)[key];
        return get(a) < get('off');
      }).length;
      out.push(`- ${ARM_LABEL[a]}: faster than no plugin in ${won('seconds')} of ${all.full.size} rounds, cheaper in ${won('cost')} of ${all.full.size}.`);
    }
    out.push('', 'About half the rounds each way means no real difference. Differences of a few percent are noise at this sample size.', '');
  }
  for (const t of opt.tasks) table(`Task: ${t}`, rows.filter((r) => r.task === t));
  const failed = rows.filter((r) => !r.ok);
  if (failed.length) out.push('## Problems', '', ...failed.map((r) => `- ${r.task}, ${ARM_LABEL[r.arm]}, repeat ${r.rep}: ${r.problems.join('; ')}`), '');
  const denied = rows.reduce((n, r) => n + r.denied, 0);
  if (denied) out.push(`${denied} tool call(s) were refused by permissions, which can distort the comparison.`, '');
  out.push(`Total usage at list prices: $${(rows.reduce((n, r) => n + r.cost, 0) + extraCost).toFixed(2)}`);
  return out.join('\n') + '\n';
}

// ---------- main ----------

const total = opt.tasks.length * opt.arms.length * opt.reps;
console.log(`This starts ${total} Claude Code sessions with model "${opt.model}" on copies of the project in
${ROOT}
With Sonnet that is very roughly $${(total * 0.095).toFixed(2)} of usage at API list prices; on a subscription it counts
towards your usage limits. In the copies, Claude may run shell commands without asking.`);
if (!opt.yes) {
  if (!process.stdin.isTTY) fail('Not an interactive terminal: add --yes to start.');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question('Start? [y/N] ');
  rl.close();
  if (!/^y(es)?$/i.test(a.trim())) process.exit(0);
}

await setup();
const extraCost = await preflight();
const rows = [];
let round = 0;
for (let rep = 1; rep <= opt.reps; rep++) {
  for (const task of opt.tasks) {
    console.log(`Round ${++round}/${opt.reps * opt.tasks.length}: ${task}`);
    // in serial mode rotate the order, so no setup is always first
    const order = opt.arms.map((_, i) => opt.arms[(i + round) % opt.arms.length]);
    if (opt.serial) for (const arm of order) rows.push(await session(task, arm, rep));
    else rows.push(...(await Promise.all(order.map((arm) => session(task, arm, rep)))));
    // save as we go, so stopping early loses nothing
    fs.writeFileSync(at('runs', 'results.json'), JSON.stringify(rows, null, 2));
  }
}
const text = report(rows, extraCost);
fs.writeFileSync(at('runs', 'report.md'), text);
console.log(`\n${text}\nSaved to ${at('runs', 'report.md')}`);
if (!opt.keep) for (const d of ['clean', 'buggy', 'work']) await removeCopy(at(d));
