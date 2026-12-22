import { spawnSync } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, resolve } from 'node:path';
import { checkCapabilities, checkReadiness, checkReceipt, planReview, RouterError, schemas, supportsAnalysis } from './router.mjs';

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export function cliPath(value, role) {
  try {
    if (typeof value !== 'string' || !isAbsolute(value)) throw new Error();
    const path = realpathSync(value);
    if (path.endsWith('.mjs') && statSync(path).isFile()) return path;
  } catch { /* Never echo a private filename. */ }
  throw new RouterError('CLI_PATH_REQUIRED', `--${role} に信頼できる CLI の絶対パスを指定してください。`);
}

export function directory(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new RouterError('DIRECTORY_REQUIRED', '対象のディレクトリを確認してください。取り込み先は先に初期化してください。');
  }
  try {
    const path = realpathSync(resolve(value));
    if (statSync(path).isDirectory()) return path;
  } catch { /* Report a fixed message below. */ }
  throw new RouterError('DIRECTORY_REQUIRED', '対象のディレクトリを確認してください。取り込み先は先に初期化してください。');
}

function sanitizePathEnv(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  const parts = raw.split(delimiter);
  const safe = [];
  for (let i = 0; i < parts.length; i++) {
    const dir = parts[i];
    if (dir && isAbsolute(dir)) safe.push(dir);
  }
  return safe.join(delimiter);
}

const unconfirmed = () => new RouterError('RECEIPT_UNCONFIRMED',
  '受付結果が不明です。取り込み先を確認し、同じ候補と保存先で再試行してください。');

export const safeGitEnv = Object.freeze({
  GIT_TERMINAL_PROMPT: '0',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_NO_LAZY_FETCH: '1',
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
  GIT_CONFIG_KEY_1: 'gc.auto',
  GIT_CONFIG_VALUE_1: '0'
});

export function request(path, args, input, profile = {}) {
  // No shell, ambient credentials, Node flags or PATH-based dispatch. Each
  // child receives one fixed operation and at most one validated JSON object.
  const safeHome = typeof profile.HOME === 'string' && isAbsolute(profile.HOME) ? profile.HOME : undefined;
  const safeXdg = typeof profile.XDG_CONFIG_HOME === 'string' && isAbsolute(profile.XDG_CONFIG_HOME) ? profile.XDG_CONFIG_HOME : undefined;
  const result = spawnSync(process.execPath, ['--', path, ...args], {
    shell: false, timeout: 15_000, killSignal: 'SIGKILL', maxBuffer: 16_384,
    env: { PATH: args[0] === 'doctor' ? sanitizePathEnv(profile.PATH) : '', LANG: 'C', ...safeGitEnv,
      ...(safeHome && { HOME: safeHome }),
      ...(safeXdg && { XDG_CONFIG_HOME: safeXdg }) },
    input: input ? JSON.stringify(input) : ''
  });
  if (!result.error && !result.signal && result.status === 0) {
    try { return JSON.parse(utf8Decoder.decode(result.stdout)); }
    catch { /* Do not print an untrusted response. */ }
  }
  if (input) {
    let code;
    try { code = JSON.parse(utf8Decoder.decode(result.stderr)).error; } catch { /* Unknown after a possible write. */ }
    if (code === 'SKILL_CANDIDATE_CONFLICT') throw new RouterError(code, '同じ候補 ID に異なる登録内容があります。');
    if (code === 'WORKSPACE_NOT_INITIALIZED') throw new RouterError(code, '先に Harness で対象 workspace を初期化してください。');
    throw unconfirmed();
  }
  if (result.error?.code === 'ETIMEDOUT') {
    throw new RouterError('PROBE_TIMEOUT', 'CLI の応答がタイムアウトしました。対象環境と負荷を確認してください。');
  }
  if (args[0] === 'improve') throw new RouterError('EXPORT_FAILED', '候補 ID と Playground を確認し、Code で再検証してください。');
  if (args[0] === 'run') throw new RouterError('ANALYSIS_PLAN_FAILED', '入力と作業領域を確認し、Code の --dry-run で詳細を確認してください。');
  throw new RouterError('PROBE_FAILED', 'CLI の場所、対応バージョン、Node.js の版を確認してください。');
}

export function probe(role, path, operation) {
  const executable = cliPath(path, role);
  try {
    const descriptor = request(executable, ['capabilities']);
    return { executable, descriptor, info: checkCapabilities(role, descriptor, operation) };
  } catch (error) {
    if (error.code !== 'PROBE_FAILED') throw error;
    throw new RouterError('PROBE_FAILED', `${role} の対応バージョンと Node.js の版を確認してください。`);
  }
}

export function diagnose({ code, harness, playground }, env = process.env) {
  const source = code ? probe('code', code, 'doctor') : null;
  const receiver = harness ? probe('harness', harness).info : null;
  const preview = Boolean(source?.descriptor.provides.includes(schemas.candidate));
  const readiness = Boolean(source?.descriptor.provides.includes(schemas.readiness));
  let skills;
  if (playground !== undefined) {
    if (!readiness) throw new RouterError('INCOMPATIBLE_CLI', '作業領域の診断には soccer-code-readiness/v1 対応の Code が必要です。');
    const report = request(source.executable, ['doctor', '--playground', directory(playground)], undefined, { PATH: env.PATH });
    skills = checkReadiness(report, source.info.version);
  }
  return { code: source?.info ?? null, harness: receiver, preview_available: preview,
    import_available: preview && Boolean(receiver), analysis_available: Boolean(source && supportsAnalysis(source.descriptor)),
    readiness_available: readiness, ...(skills && { skills }) };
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
