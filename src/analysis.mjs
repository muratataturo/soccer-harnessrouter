import { lstatSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { basename, delimiter, dirname, isAbsolute, relative, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isDigest, planAnalysis, RouterError, schemas, selectAnalysis } from './router.mjs';
import { directory, probe, request, safeGitEnv } from './transport.mjs';

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function runArgs(skill, root, options) {
  const args = ['run', skill, '--playground', root, '--team', options.team];
  for (const key of ['game', 'input', 'opponent', 'player', 'review-bundle']) {
    if (options[key] !== undefined) args.push('--' + key, options[key]);
  }
  for (const video of options.video ?? []) args.push('--video', video);
  return args;
}

function engineEnvironment(env, runner) {
  const keys = ['PATH', 'HOME', 'LANG', 'TMPDIR', 'XDG_CONFIG_HOME'];
  if (runner === 'adk') {
    keys.push('CLOUDSDK_CONFIG', 'GOOGLE_APPLICATION_CREDENTIALS', 'GOOGLE_CLOUD_PROJECT',
      'GOOGLE_CLOUD_LOCATION', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'YOUTUBE_API_KEY');
  }
  const out = { ...safeGitEnv };
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const val = env[key];
    if (typeof val !== 'string' || !val || /[\u0000-\u001f]/.test(val)) continue;
    if (key === 'PATH') {
      const parts = val.split(delimiter);
      const abs = [];
      for (let j = 0; j < parts.length; j++) if (parts[j] && isAbsolute(parts[j])) abs.push(parts[j]);
      if (abs.length) out.PATH = abs.join(delimiter);
      continue;
    }
    out[key] = val;
  }
  return out;
}

const MAX_INVOKE_BYTES = 32768;

// An analysis can outlive a short capability probe. Drain stdout without
// buffering engine logs, imposing the probe timeout or retrying on failure.
async function invoke(path, args, env) {
  const child = spawn(process.execPath, ['--', path, ...args], {
    shell: false, env, stdio: ['ignore', 'pipe', 'ignore']
  });
  let size = 0;
  let termSignal = null;
  const chunks = [];
  const code = await new Promise((resolve, reject) => {
    let settled = false;
    const fail = error => {
      if (settled) return;
      settled = true;
      chunks.length = 0;
      reject(error);
    };
    child.once('error', fail);
    child.stdout.once('error', fail);
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size <= MAX_INVOKE_BYTES) chunks.push(chunk);
      else if (chunks.length) chunks.length = 0; // Release oversized buffer immediately (orca #73843).
    });
    child.once('close', (exitCode, sig) => {
      if (settled) return;
      settled = true;
      termSignal = sig ?? null;
      resolve(exitCode);
    });
  });
  if (termSignal || code !== 0 || size > MAX_INVOKE_BYTES) {
    chunks.length = 0;
    throw new Error();
  }
  const buf = Buffer.concat(chunks);
  chunks.length = 0;
  return JSON.parse(utf8Decoder.decode(buf));
}

function checkRun(options, plan, preview, run, root) {
  if (run?.schema !== 1 || run.status !== 'completed' || !isDigest(run.run_sha256)
    || !isDigest(run.report_sha256) || !isDigest(run.evidence_sha256)
    || typeof run.run_id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(run.run_id)
    || !isDeepStrictEqual(preview, planAnalysis(options, { ...run, schema: schemas.analysis }, preview.code_version))) {
    throw new Error();
  }
  const output = directory(run.directory);
  if (lstatSync(output).isSymbolicLink()) throw new Error();
  const subpath = relative(root, output);
  // Only ask the verifier to read a native generation below the selected
  // playground. Do not pass through arbitrary filenames from a child.
  if (!isAbsolute(run.directory) || output !== run.directory || dirname(output) !== plan.report_parent
    || !subpath || (subpath.includes('..') && subpath.split(sep).includes('..')) || isAbsolute(subpath)
    || !/^[a-zA-Z0-9_-]+$/.test(basename(output))) throw new Error();
  for (const [file, suffix] of [[run.report, '.html'], [run.evidence, '.json']]) {
    if (typeof file !== 'string' || !file.endsWith(suffix)
      || !/^engine[/\\](?:[a-zA-Z0-9_-]+[/\\])?[a-z-]+\.(?:html|json)$/.test(file)) throw new Error();
  }
  return output;
}

export async function analyze(options, env) {
  const skill = selectAnalysis(options);
  const root = directory(options.playground);
  const source = probe('code', options.code, 'analyze');
  const args = runArgs(skill, root, options);
  const plan = request(source.executable, [...args, '--dry-run'], undefined, env);
  const preview = planAnalysis(options, plan, source.info.version);
  if (options.execute === undefined) return preview;
  if (options.execute !== preview.plan_sha256) {
    throw new RouterError('ANALYSIS_PLAN_CHANGED', '計画が変更されました。--execute を外し、新しい対象と計画を確認してください。');
  }
  try {
    const run = await invoke(source.executable, [...args, '--expected-plan-sha256', options.execute],
      engineEnvironment(env, preview.runner));
    const output = checkRun(options, plan, preview, run, root);
    const verified = await invoke(source.executable,
      ['reports', 'verify', '--directory', output, '--expected-run-sha256', run.run_sha256], { PATH: '', LANG: 'C', ...safeGitEnv });
    const fields = ['code_version', 'skill_id', 'run_id', 'plan_sha256', 'run_sha256', 'report_sha256', 'evidence_sha256'];
    if (verified?.schema !== schemas.verified || verified.status !== 'verified' || verified.pinned !== true
      || fields.some(key => verified[key] !== run[key])) throw new Error();
    return {
      ...preview, status: 'verified', run_id: run.run_id, run_sha256: run.run_sha256,
      directory: output, report: run.report, evidence: run.evidence,
      report_sha256: run.report_sha256, evidence_sha256: run.evidence_sha256
    };
  } catch {
    throw new RouterError('ANALYSIS_UNCONFIRMED',
      '分析の完了を確認できません。再実行の前に Code の出力先と engine.log を確認してください。');
  }
}
