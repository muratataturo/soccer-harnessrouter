import { spawnSync } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { checkCapabilities, checkReceipt, planReview, RouterError } from './router.mjs';

export function cliPath(value, role) {
  try {
    if (typeof value !== 'string' || !isAbsolute(value)) throw new Error();
    const path = realpathSync(value);
    if (path.endsWith('.mjs') && statSync(path).isFile()) return path;
  } catch { /* Never echo a private filename. */ }
  throw new RouterError('CLI_PATH_REQUIRED', `--${role} に信頼できる CLI の絶対パスを指定してください。`);
}

function directory(value) {
  try {
    const path = realpathSync(resolve(value));
    if (statSync(path).isDirectory()) return path;
  } catch { /* Report a fixed message below. */ }
  throw new RouterError('DIRECTORY_REQUIRED', '対象のディレクトリを確認してください。取り込み先は先に初期化してください。');
}

const unconfirmed = () => new RouterError('RECEIPT_UNCONFIRMED',
  '受付結果が不明です。取り込み先を確認し、同じ候補と保存先で再試行してください。');

function request(path, args, input) {
  // No shell, ambient credentials, Node flags or PATH-based dispatch. Each
  // child receives one fixed operation and at most one validated JSON object.
  const result = spawnSync(process.execPath, ['--', path, ...args], {
    shell: false, timeout: 15_000, killSignal: 'SIGKILL', maxBuffer: 16_384,
    env: { PATH: '', LANG: 'C' }, input: input ? JSON.stringify(input) : ''
  });
  if (!result.error && result.status === 0) {
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(result.stdout)); }
    catch { /* Do not print an untrusted response. */ }
  }
  if (input) {
    let code;
    try { code = JSON.parse(result.stderr).error; } catch { /* Unknown after a possible write. */ }
    if (code === 'SKILL_CANDIDATE_CONFLICT') throw new RouterError(code, '同じ候補 ID に異なる登録内容があります。');
    if (code === 'WORKSPACE_NOT_INITIALIZED') throw new RouterError(code, '先に Harness で対象 workspace を初期化してください。');
    throw unconfirmed();
  }
  if (args[0] === 'improve') throw new RouterError('EXPORT_FAILED', '候補 ID と Playground を確認し、Code で再検証してください。');
  throw new RouterError('PROBE_FAILED', 'CLI の場所、対応バージョン、Node.js の版を確認してください。');
}

function probe(role, path) {
  const executable = cliPath(path, role);
  try {
    return { executable, info: checkCapabilities(role, request(executable, ['capabilities'])) };
  } catch (error) {
    if (error.code !== 'PROBE_FAILED') throw error;
    throw new RouterError('PROBE_FAILED', `${role} の対応バージョンと Node.js の版を確認してください。`);
  }
}

export function diagnose({ code, harness }) {
  const result = { code: code ? probe('code', code).info : null, harness: harness ? probe('harness', harness).info : null };
  return { ...result, preview_available: Boolean(result.code), import_available: Boolean(result.code && result.harness) };
}

export function review({ code, harness, candidate, playground, apply, project, stateDir }) {
  const source = probe('code', code);
  const receiver = apply || harness ? probe('harness', harness) : null;
  const row = request(source.executable, ['improve', 'export', '--candidate', candidate, '--playground', directory(playground)]);
  const plan = planReview(row, candidate);
  if (!apply) return plan;
  const receipt = request(receiver.executable, ['intake', 'import-skill', '--input', '-',
    '--project', directory(project), '--state-dir', directory(stateDir)], plan.candidate);
  return checkReceipt(receipt, candidate);
}
