import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCapabilities, checkReadiness, selectAnalysis } from '../src/router.mjs';
import { directory } from '../src/transport.mjs';

test('R154-R156/R164: router rejects duplicate protocols and percent-encoded path traversal', () => {
  assert.throws(() => checkCapabilities('code', {
    schema: 'soccer-harness-capabilities/v1',
    component: 'tactixcore-code',
    version: '0.125.0',
    provides: ['soccer-skill-candidate/v1', 'soccer-skill-candidate/v1'],
    accepts: []
  }), { code: 'INCOMPATIBLE_CLI' });

  assert.throws(() => selectAnalysis({
    team: 'club', game: 'g1', input: 'foo%2e%2e/secret.json'
  }), { code: 'INVALID_ARGUMENTS' });

  assert.throws(() => selectAnalysis({
    team: 'club', game: 'g1', input: 'a%2fb.json'
  }), { code: 'INVALID_ARGUMENTS' });

  assert.throws(() => selectAnalysis({
    team: 'club', game: 'g1', input: 'a%5cb.json'
  }), { code: 'INVALID_ARGUMENTS' });

  const readiness = checkReadiness({
    schema: 'soccer-code-readiness/v1',
    component: 'tactixcore-code',
    version: '0.125.0',
    openrouter: 'not_checked',
    skills: [
      { skill_id: 'soccer-ownteam', input: 'manifest', missing: [] },
      { skill_id: 'soccer-opponent', input: 'manifest', missing: [] },
      { skill_id: 'soccer-player', input: 'manifest', missing: [] },
      { skill_id: 'own-team-match-review', input: 'audited-video', entrypoint: 'bundled', missing: [] },
      { skill_id: 'opponent-scouting-gameplan', input: 'audited-video', entrypoint: 'bundled', missing: [] }
    ]
  }, '0.125.0');
  assert.equal(readiness.length, 5);
});

test('R165: directory rejects empty and non-string paths immediately', () => {
  assert.throws(() => directory(''), { code: 'DIRECTORY_REQUIRED' });
  assert.throws(() => directory('   '), { code: 'DIRECTORY_REQUIRED' });
  assert.throws(() => directory(null), { code: 'DIRECTORY_REQUIRED' });
});
