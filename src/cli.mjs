import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isDigest, planReview, RouterError } from './router.mjs';
import { diagnose, review } from './transport.mjs';
import { analyze } from './analysis.mjs';

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
const help = `Usage: soccer-harnessrouter
  --version
  doctor [--code PATH] [--harness PATH] [--playground DIR]
  analyze --playground DIR --team ID [--opponent ID | --player ID] [--code PATH]
          (--game ID --input FILE | --video SOURCE [--video SOURCE ...] [--review-bundle DIR])
          [--execute PLAN_SHA256]
  plan < candidate.json
  review --candidate ID --playground DIR [--code PATH] [--harness PATH]
         [--apply --project DIR --state-dir DIR]

Use absolute CLI paths or set SOCCER_CODE_CLI and SOCCER_HARNESS_CLI.
Analyze previews a plan. Only --execute with its exact digest can start the engine.
Review previews a candidate. Only --apply imports it into a local workspace.`;

function usage() {
  throw new RouterError('INVALID_ARGUMENTS', '引数を確認してください。soccer-harnessrouter --help で使用例を表示します。');
}

function options(command, flags) {
  const allowed = { doctor: ['code', 'harness', 'playground'], plan: [],
    analyze: ['code', 'playground', 'team', 'opponent', 'player', 'game', 'input', 'video', 'review-bundle', 'execute'],
    review: ['code', 'harness', 'candidate', 'playground', 'apply', 'project', 'state-dir'] };
  if (!Object.hasOwn(allowed, command)) usage();
  const keys = allowed[command];
  const definitions = {};
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    definitions[key] = { type: key === 'apply' ? 'boolean' : 'string', multiple: key === 'video' };
  }
  try {
    const { tokens, values } = parseArgs({ args: flags, tokens: true, options: definitions });
    const seen = new Set();
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.kind !== 'option' || t.value === '' || (typeof t.value === 'string' && !t.value.trim())) usage();
      if (t.name !== 'video') {
        if (seen.has(t.name)) usage();
        seen.add(t.name);
      }
    }
    return values;
  } catch { usage(); }
}

async function readCandidate(stdin) {
  if (stdin.isTTY) usage();
  try {
    let size = 0;
    const chunks = [];
    for await (const chunk of stdin) {
      size += chunk.length;
      if (size > 4096) {
        chunks.length = 0; // Release oversized buffer immediately (orca #73843).
        throw new Error();
      }
      chunks.push(chunk);
    }
    const buf = Buffer.concat(chunks);
    chunks.length = 0;
    const parsed = JSON.parse(utf8Decoder.decode(buf));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch { throw new RouterError('INVALID_INPUT', 'UTF-8 JSON の候補を 4096 バイト以内で 1 件渡してください。'); }
}

export async function main([command, ...flags], { env = process.env, stdin = process.stdin, out = console.log, err = console.error } = {}) {
  try {
    if (!command || (command === '--help' && !flags.length)) { out(help); return 0; }
    if (command === '--version' && !flags.length) { out(`${pkg.name} ${pkg.version}`); return 0; }
    const values = options(command, flags);
    const code = values.code ?? env.SOCCER_CODE_CLI;
    const harness = values.harness ?? env.SOCCER_HARNESS_CLI;
    let result;
    if (command === 'plan') {
      result = planReview(await readCandidate(stdin));
    } else if (command === 'analyze') {
      if (!values.playground?.trim() || (values.execute !== undefined && !isDigest(values.execute))) usage();
      result = await analyze({ ...values, code }, env);
    } else if (command === 'doctor') {
      if ((!code && !harness) || (values.playground !== undefined && (!code || !values.playground.trim()))) usage();
      result = { router: pkg.version, ...diagnose({ code, harness, playground: values.playground }, env) };
    } else {
      const { candidate, playground, apply, project, 'state-dir': stateDir } = values;
      if (!isDigest(candidate) || !playground || (apply ? !project || !stateDir : project || stateDir)) usage();
      result = review({ code, harness, candidate, playground, apply, project, stateDir });
    }
    out(JSON.stringify(result, null, 2));
    return 0;
  } catch (error) {
    const failure = error instanceof RouterError ? error : new RouterError('ROUTING_FAILED', '連携処理に失敗しました。');
    err(JSON.stringify({ error: failure.code, message: failure.message }));
    return failure.code === 'INVALID_ARGUMENTS' ? 2 : 1;
  }
}
