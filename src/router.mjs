export const schemas = Object.freeze({
  capabilities: 'soccer-harness-capabilities/v1',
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
  return row && typeof row === 'object' && !Array.isArray(row) && Object.keys(row).length === fields.length
    && fields.every(field => Object.hasOwn(row, field));
}

function protocols(value) {
  return Array.isArray(value) && value.length <= 64
    && value.every(id => matches(id, /^[a-z][a-z0-9-]{0,79}\/v[1-9][0-9]{0,3}$/));
}

/** Check the declared wire contracts. Product versions may advance independently. */
export function checkCapabilities(role, descriptor) {
  const code = role === 'code';
  const component = code ? 'tactixcore-code' : 'tactixcore-harness';
  if ((!code && role !== 'harness') || descriptor?.schema !== schemas.capabilities
    || descriptor.component !== component || !matches(descriptor.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
    || !protocols(descriptor.provides) || !protocols(descriptor.accepts)
    || (code ? !descriptor.provides.includes(schemas.candidate)
      : !descriptor.accepts.includes(schemas.candidate) || !descriptor.provides.includes(schemas.receipt))) {
    throw new RouterError('INCOMPATIBLE_CLI', `${component} の対応契約を確認してください。`);
  }
  return { component, version: descriptor.version };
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
  return {
    schema: schemas.plan, target: 'intake import-skill', applied: false,
    candidate: Object.fromEntries(candidateKeys.map(key => [key, row[key]]))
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
  return Object.fromEntries(fields.map(key => [key, receipt[key]]));
}
