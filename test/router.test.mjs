import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkCapabilities, checkReceipt, planReview, schemas } from '../src/router.mjs';

const candidate = JSON.parse(readFileSync(new URL('../examples/candidate.json', import.meta.url)));
const rejects = (code, fn) => assert.throws(fn, { code });

test('plan routes the known finding pairs deterministically, including the new evidence Skill', () => {
  for (const [kind, skill] of [['missing_evidence', 'soccer-ownteam'], ['opponent_scope_mismatch', 'soccer-opponent'],
    ['player_unconfirmed', 'soccer-player'], ['stale_source', 'web-search'], ['inaccessible_source', 'web-fetch'],
    ['unsupported_evidence_review', 'soccer-evidence-review']]) {
    const row = { ...candidate, kind, skill, ...(kind === 'unsupported_evidence_review' && { mode: 'new', baseline_sha256: null }) };
    const reversed = Object.fromEntries(Object.entries(row).reverse());
    assert.deepEqual(planReview(row), { schema: schemas.plan, target: 'intake import-skill', applied: false, candidate: row });
    assert.equal(JSON.stringify(planReview(row)), JSON.stringify(planReview(reversed)));
  }
});

test('untrusted extensions, changed scope, incompatible versions and insufficient evidence stop planning', () => {
  for (const input of [null, [], {}, ...[
    { schema: 'soccer-skill-candidate/v2' }, { kind: 'unknown' }, { skill: 'soccer-player' }, { mode: 'new' },
    { baseline_sha256: null }, { skill_sha256: candidate.baseline_sha256 }, { candidate_id: [candidate.candidate_id] },
    { evidence_count: 501 }, { evidence_count: 2 }, { evidence_count: 3.5 }, { evidence_count: '3' }, { status: 'accepted' },
    { note: 'private' }, { command: 'ignored' }, { skill_markdown: 'private' }, { source_trace_ids: [] }
  ].map(change => ({ ...candidate, ...change }))]) {
    rejects('INVALID_CANDIDATE', () => planReview(input));
  }
  rejects('CANDIDATE_MISMATCH', () => planReview(candidate, '0'.repeat(64)));
});

test('compatibility is negotiated by role and protocol, independent of release cadence', () => {
  const code = { schema: schemas.capabilities, component: 'tactixcore-code', version: '1.2.0',
    provides: [schemas.candidate, 'other/v3'], accepts: [], note: 'private' };
  const receiver = { ...code, component: 'tactixcore-harness', version: '0.1.0',
    provides: [schemas.receipt], accepts: [schemas.candidate] };
  assert.deepEqual(checkCapabilities('code', code), { component: code.component, version: code.version });
  assert.deepEqual(checkCapabilities('harness', receiver), { component: receiver.component, version: receiver.version });
  for (const row of [null, receiver, { ...code, schema: 'other/v1' }, { ...code, version: 'main' },
    { ...code, provides: schemas.candidate }, { ...code, provides: ['soccer-skill-candidate/v2'] }]) {
    rejects('INCOMPATIBLE_CLI', () => checkCapabilities('code', row));
  }
  for (const row of [code, { ...receiver, accepts: [] }, { ...receiver, provides: [] }]) {
    rejects('INCOMPATIBLE_CLI', () => checkCapabilities('harness', row));
  }
});

test('a receipt must match the requested candidate and contain only defined fields', () => {
  const row = { schema: schemas.receipt, candidate_id: candidate.candidate_id, intake_id: 'IN-' + '1'.repeat(32),
    parent_task_id: 'TH-' + '1'.repeat(26), revision: '2'.repeat(64), deduplicated: true, reviewed: true };
  assert.deepEqual(checkReceipt(row, candidate.candidate_id), row);
  for (const change of [{ candidate_id: '3'.repeat(64) }, { revision: '' }, { intake_id: 'wrong' },
    { parent_task_id: 'TH-' + 'I'.repeat(26) }, { reviewed: 'true' }, { raw_feedback: 'private' }]) {
    rejects('RECEIPT_UNCONFIRMED', () => checkReceipt({ ...row, ...change }, candidate.candidate_id));
  }
});

test('v0.2.9: direct-loop planReview/checkReceipt preserve canonical key order and reject duplicate missing diagnostics', async () => {
  const { checkReadiness } = await import('../src/router.mjs');
  const skills = ['soccer-ownteam', 'soccer-opponent', 'soccer-player', 'own-team-match-review', 'opponent-scouting-gameplan'].map(id => ({
    skill_id: id,
    input: id.startsWith('soccer-') ? 'manifest' : 'audited-video',
    ...(id.startsWith('soccer-') ? {} : { entrypoint: 'bundled' }),
    missing: id === 'soccer-ownteam' ? ['adk_python', 'adk_python'] : []
  }));
  rejects('INVALID_READINESS', () => checkReadiness({
    schema: schemas.readiness, component: 'tactixcore-code', version: '0.106.0', openrouter: 'not_checked', skills
  }, '0.106.0'));
});

test('v0.2.10: selectAnalysis rejects duplicate video entries and empty review-bundle', async () => {
  const { selectAnalysis, isDigest, supportsAnalysis } = await import('../src/router.mjs');
  rejects('INVALID_ARGUMENTS', () => selectAnalysis({ team: 't1', opponent: 'o1', video: ['a.mp4', 'a.mp4'] }));
  rejects('INVALID_ARGUMENTS', () => selectAnalysis({ team: 't1', video: ['a.mp4'], 'review-bundle': '   ' }));
  assert.equal(selectAnalysis({ team: 't1', video: ['a.mp4'] }), 'own-team-match-review');
  assert.equal(isDigest('a'.repeat(64)), true);
  assert.equal(isDigest('A'.repeat(64)), false);
  assert.equal(supportsAnalysis({ provides: [schemas.analysis, schemas.verified] }), true);
  assert.equal(supportsAnalysis({ provides: [schemas.analysis] }), false);
});

test('v0.2.11: checkReadiness throws INVALID_READINESS instead of TypeError when a required skill is missing', async () => {
  const { checkReadiness } = await import('../src/router.mjs');
  rejects('INVALID_READINESS', () => checkReadiness({
    schema: schemas.readiness, component: 'tactixcore-code', version: '0.113.0', openrouter: 'not_checked', skills: []
  }, '0.113.0'));
});
