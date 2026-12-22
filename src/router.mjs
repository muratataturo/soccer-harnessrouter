export const schemas = Object.freeze({
  capabilities: 'soccer-harness-capabilities/v1',
  analysis: 'soccer-analysis-plan/v1',
  verified: 'soccer-verified-report/v1',
  readiness: 'soccer-code-readiness/v1',
  route: 'soccer-analysis-route/v1',
  candidate: 'soccer-skill-candidate/v1',
  plan: 'soccer-review-plan/v1',
  receipt: 'soccer-skill-receipt/v1'
});

export class RouterError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const targets = new Map([
  ['missing_evidence', 'soccer-ownteam'],
  ['opponent_scope_mismatch', 'soccer-opponent'],
  ['player_unconfirmed', 'soccer-player'],
  ['stale_source', 'web-search'],
  ['inaccessible_source', 'web-fetch'],
  ['unsupported_evidence_review', 'soccer-evidence-review']
]);

const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
export const isDigest = value => matches(value, /^[a-f0-9]{64}$/);

function closed(row, fields) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
  const keys = Object.keys(row);
  if (keys.length !== fields.length) return false;
  for (let i = 0; i < fields.length; i++) if (!Object.hasOwn(row, fields[i])) return false;
  return true;
}

function protocols(value) {
  if (!Array.isArray(value) || value.length > 64) return false;
  const seen = new Set();
  for (let i = 0; i < value.length; i++) {
    const id = value[i];
    if (!matches(id, /^[a-z][a-z0-9-]{0,79}\/v[1-9][0-9]{0,3}$/) || seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}

export function supportsAnalysis(descriptor) {
  return Array.isArray(descriptor?.provides)
    && [schemas.analysis, schemas.verified].every(schema => descriptor.provides.includes(schema));
}

/** Check the requested operation independently of product release numbers. */
export function checkCapabilities(role, descriptor, operation = 'review') {
  const code = role === 'code';
  const component = code ? 'tactixcore-code' : 'tactixcore-harness';
  if ((!code && role !== 'harness') || descriptor?.schema !== schemas.capabilities
    || descriptor.component !== component || !matches(descriptor.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
    || !protocols(descriptor.provides) || !protocols(descriptor.accepts)
    || !['review', 'analyze', 'doctor'].includes(operation)) {
    throw new RouterError('INCOMPATIBLE_CLI', `${component} の対応契約を確認してください。`);
  }
  const review = code ? descriptor.provides.includes(schemas.candidate)
    : descriptor.accepts.includes(schemas.candidate) && descriptor.provides.includes(schemas.receipt);
  const analysis = code && supportsAnalysis(descriptor);
  const available = { doctor: review || analysis, analyze: analysis, review };
  if (!available[operation]) {
    throw new RouterError('INCOMPATIBLE_CLI', `${component} の対応契約を確認してください。`);
  }
  return { component, version: descriptor.version };
}

const ENCODED_TRAVERSAL_RE = /%2e%2e|%2f|%5c/i;
const isId = value => matches(value, /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/);
const isPath = value => typeof value === 'string' && value.length <= 4096 && value.trim().length > 0
  && !value.startsWith('-') && !/[\u0000-\u001f]/.test(value) && !ENCODED_TRAVERSAL_RE.test(value);

/** A readiness report is a local inventory, scoped to the five supported routes. */
export function checkReadiness(report, version) {
  const invalid = () => { throw new RouterError('INVALID_READINESS', 'Code の診断結果と版を確認してください。'); };
  if (report?.schema !== schemas.readiness || report.component !== 'tactixcore-code'
    || report.version !== version || report.openrouter !== 'not_checked' || !Array.isArray(report.skills)) invalid();
  const entries = new Map();
  for (let i = 0; i < report.skills.length; i++) {
    const item = report.skills[i];
    if (!item?.skill_id) continue;
    const prev = entries.get(item.skill_id);
    if (prev) prev.count++;
    else entries.set(item.skill_id, { row: item, count: 1 });
  }
  const skills = ['soccer-ownteam', 'soccer-opponent', 'soccer-player', 'own-team-match-review', 'opponent-scouting-gameplan'];
  const seenMissing = new Set();
  return skills.map(skill => {
    const entry = entries.get(skill);
    const row = entry?.row;
    const video = !skill.startsWith('soccer-');
    const known = video ? ['python3_on_path', 'review_skill', 'review_parent']
      : ['adk_entrypoint', 'adk_python', 'output_parent'];
    if (!row || entry.count !== 1 || row.input !== (video ? 'audited-video' : 'manifest')
      || !Array.isArray(row.missing)) invalid();
    seenMissing.clear();
    for (let i = 0; i < row.missing.length; i++) {
      const item = row.missing[i];
      if (!known.includes(item) || seenMissing.has(item)) invalid();
      seenMissing.add(item);
    }
    if (video && (seenMissing.has('review_skill') ? row.entrypoint !== null
      : !['bundled', 'playground'].includes(row.entrypoint))) invalid();
    return { skill_id: skill, input: row.input, ...(video && { entrypoint: row.entrypoint }), missing: [...row.missing] };
  });
}

/** Select exactly one supported route. Media sampling has no implicit consent. */
export function selectAnalysis({ team, game, input, video, opponent, player, 'review-bundle': bundle }) {
  const manifest = input !== undefined;
  const validInput = manifest
    ? isPath(input) && isId(game) && video === undefined && bundle === undefined
    : (() => {
      if (!Array.isArray(video) || video.length < 1 || video.length > (opponent ? 3 : 1)) return false;
      if (game !== undefined || player !== undefined || (bundle !== undefined && !isPath(bundle))) return false;
      const seen = new Set();
      for (let i = 0; i < video.length; i++) {
        const v = video[i];
        if (!isPath(v) || seen.has(v)) return false;
        seen.add(v);
      }
      return true;
    })();
  if (!validInput || !isId(team) || (opponent !== undefined && !isId(opponent))
    || (player !== undefined && !isId(player)) || (player && opponent)) {
    throw new RouterError('INVALID_ARGUMENTS', '対象を 1 つ選び、台帳と試合 ID または監査済みの映像を指定してください。');
  }
  if (manifest) return player ? 'soccer-player' : opponent ? 'soccer-opponent' : 'soccer-ownteam';
  return opponent ? 'opponent-scouting-gameplan' : 'own-team-match-review';
}

/** Bind a dry-run to the requested scope, omitting local paths and input contents. */
export function planAnalysis(request, plan, version) {
  const skill = selectAnalysis(request);
  const own = skill === 'own-team-match-review', scouting = skill === 'opponent-scouting-gameplan';
  const runner = own ? 'antigravity' : scouting ? 'workspace-skill' : undefined;
  const coverage = own ? 'comprehensive-review' : scouting ? 'opponent-scouting' : undefined;
  const games = plan?.game_ids;
  if (Array.isArray(games) && games.length === (request.video?.length ?? 1)) {
    const seenGames = new Set();
    for (let i = 0; i < games.length; i++) {
      if (!isId(games[i]) || seenGames.has(games[i])) { seenGames.clear(); break; }
      seenGames.add(games[i]);
    }
    if (seenGames.size !== games.length) throw new RouterError('ANALYSIS_SCOPE_MISMATCH', '計画の対象または実行版が要求と一致しません。');
  } else {
    throw new RouterError('ANALYSIS_SCOPE_MISMATCH', '計画の対象または実行版が要求と一致しません。');
  }
  if (plan?.schema !== schemas.analysis || !matches(version, /^\d+\.\d+\.\d+$/) || plan.code_version !== version
    || plan.skill_id !== (own ? 'soccer-ownteam' : skill) || plan.team_id !== request.team
    || plan.opponent_id !== request.opponent || plan.player_id !== request.player
    || plan.runner !== runner || plan.coverage !== coverage || !isId(plan.match_id)
    || (request.game !== undefined && plan.match_id !== request.game)
    || (!scouting && games[0] !== plan.match_id)
    || ![plan.manifest_sha256, plan.engine_entrypoint_sha256, plan.bindings_sha256, plan.plan_sha256].every(isDigest)) {
    throw new RouterError('ANALYSIS_SCOPE_MISMATCH', '計画の対象または実行版が要求と一致しません。');
  }
  return {
    schema: schemas.route, status: 'planned', skill, code_version: version, runner: runner ?? 'adk',
    ...(coverage && { coverage }), team_id: request.team, match_id: plan.match_id, game_ids: [...games],
    ...(request.opponent && { opponent_id: request.opponent }), ...(request.player && { player_id: request.player }),
    manifest_sha256: plan.manifest_sha256, engine_entrypoint_sha256: plan.engine_entrypoint_sha256,
    bindings_sha256: plan.bindings_sha256, plan_sha256: plan.plan_sha256
  };
}

const candidateKeys = ['schema', 'candidate_id', 'kind', 'skill', 'mode', 'baseline_sha256', 'skill_sha256',
  'evidence_count', 'status'];

/** Only closed metadata can cross the boundary. No paths, observations or instructions. */
export function planReview(row, expectedId) {
  const fresh = row?.kind === 'unsupported_evidence_review';
  if (!closed(row, candidateKeys) || row.schema !== schemas.candidate
    || row.status !== 'pending_independent_evaluation' || !targets.has(row.kind) || targets.get(row.kind) !== row.skill
    || !isDigest(row.candidate_id) || !isDigest(row.skill_sha256)
    || row.mode !== (fresh ? 'new' : 'update')
    || (fresh ? row.baseline_sha256 !== null : !isDigest(row.baseline_sha256) || row.baseline_sha256 === row.skill_sha256)
    || !Number.isSafeInteger(row.evidence_count) || row.evidence_count < 3 || row.evidence_count > 500) {
    throw new RouterError('INVALID_CANDIDATE', 'Code で確認済みの改善候補を再出力してください。');
  }
  if (expectedId !== undefined && row.candidate_id !== expectedId) {
    throw new RouterError('CANDIDATE_MISMATCH', '選択した候補と Code の応答が一致しません。');
  }
  const picked = {};
  for (let i = 0; i < candidateKeys.length; i++) {
    const key = candidateKeys[i];
    picked[key] = row[key];
  }
  return {
    schema: schemas.plan, target: 'intake import-skill', applied: false,
    candidate: picked
  };
}

export function checkReceipt(receipt, expectedId) {
  const fields = ['schema', 'candidate_id', 'intake_id', 'parent_task_id', 'revision', 'deduplicated', 'reviewed'];
  if (!closed(receipt, fields) || receipt.schema !== schemas.receipt
    || !isDigest(expectedId) || receipt.candidate_id !== expectedId
    || !matches(receipt.intake_id, /^IN-[a-f0-9]{32}$/)
    || !matches(receipt.parent_task_id, /^TH-[0-7][0-9A-HJKMNP-TV-Z]{25}$/)
    || !isDigest(receipt.revision) || typeof receipt.deduplicated !== 'boolean' || typeof receipt.reviewed !== 'boolean') {
    throw new RouterError('RECEIPT_UNCONFIRMED', '受付結果を確認できません。同じ候補と保存先で照合してください。');
  }
  const out = {};
  for (let i = 0; i < fields.length; i++) {
    const key = fields[i];
    out[key] = receipt[key];
  }
  return out;
}
