// Opt in with SOCCER_CODE_CLI. Use a private fixture and no model credentials.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cliPath } from '../src/transport.mjs';
import { ownReview, prepareManifests, scoutingReview } from './analysis-fixtures.mjs';

const code = cliPath(process.env.SOCCER_CODE_CLI, 'code');
const router = cliPath(process.env.SOCCER_ROUTER_CLI ?? fileURLToPath(new URL('../bin/soccer-harnessrouter.mjs', import.meta.url)), 'router');
const python = spawnSync('python3', ['-I', '-c', 'import sys; assert sys.version_info >= (3,11); print(sys.executable)'],
  { encoding: 'utf8', env: { PATH: process.env.PATH } });
assert.equal(python.status, 0, 'Use Python 3.11+ for the bundled finalizers.');
const root = realpathSync(mkdtempSync(join(tmpdir(), 'local soccer ; ')));
const common = ['analyze', '--code', code, '--playground', root, '--team', 'team'];
const env = { HOME: root, PATH: [root, dirname(process.execPath)].join(delimiter), LANG: 'C',
  PRIVATE_CANARY: 'synthetic', OPENROUTER_API_KEY: 'synthetic', SOCCER_HARNESS_CLI: '/unused/invalid.mjs' };

function call(cli, args, status = 0) {
  const childEnv = { ...env };
  if (args[0] === 'doctor') delete childEnv.SOCCER_HARNESS_CLI;
  const r = spawnSync(process.execPath, ['--', cli, ...args], { cwd: root, encoding: 'utf8', timeout: 30000, env: childEnv });
  assert.equal(r.status, status, r.stderr);
  if (!status) return JSON.parse(r.stdout);
  assert.equal(r.stdout, '');
  assert.ok(!r.stderr.includes(root));
  return r.stderr;
}

try {
  symlinkSync(python.stdout.trim(), join(root, 'python3'));
  prepareManifests(root);
  const routes = [
    ['soccer-ownteam', ['--game', 'game', '--input', 'own.json']],
    ['soccer-opponent', ['--game', 'game', '--input', 'opponent.json', '--opponent', 'rival']],
    ['soccer-player', ['--game', 'game', '--input', 'player.json', '--player', 'p1']],
    ['own-team-match-review', ownReview(root)],
    ['opponent-scouting-gameplan', scoutingReview(root)]
  ];
  const doctor = ['doctor', '--code', code];
  const info = call(router, doctor);
  assert.equal(info.analysis_available, true);
  if (info.readiness_available) {
    const report = call(router, [...doctor, '--playground', root]);
    assert.deepEqual(report.skills.map(row => row.skill_id), routes.map(([skill]) => skill));
    assert.ok(report.skills.every(row => row.missing.length === 0));
    assert.ok(!JSON.stringify(report).includes(root));
  } else {
    assert.match(call(router, [...doctor, '--playground', root], 1), /INCOMPATIBLE_CLI/);
  }
  const verified = [];
  for (const [skill, flags] of routes) {
    const args = [...common, ...flags];
    let plan = call(router, args);
    assert.equal(plan.skill, skill);
    assert.equal(plan.status, 'planned');
    assert.ok(!JSON.stringify(plan).includes(root));
    assert.doesNotMatch(JSON.stringify(plan), /https:|\.mp4|PRIVATE_CANARY/);
    if (skill === 'soccer-ownteam') {
      const parent = join(root, 'temp/ownanalysis/team');
      assert.equal(existsSync(parent), false);
      appendFileSync(join(root, 'own.json'), '\n');
      assert.match(call(router, [...args, '--execute', plan.plan_sha256], 1), /ANALYSIS_PLAN_CHANGED/);
      assert.equal(existsSync(parent), false);
      plan = call(router, args);
    }
    if (skill === 'own-team-match-review') {
      const bundle = flags[flags.indexOf('--review-bundle') + 1];
      appendFileSync(join(bundle, 'report_layout.json'), '\n');
      assert.match(call(router, [...args, '--execute', plan.plan_sha256], 1), /ANALYSIS_PLAN_CHANGED/);
      assert.deepEqual(readdirSync(dirname(bundle)), ['bundle']);
      plan = call(router, args);
    }
    const result = call(router, [...args, '--execute', plan.plan_sha256]);
    assert.equal(result.status, 'verified');
    assert.equal(result.plan_sha256, plan.plan_sha256);
    assert.equal(result.skill, skill);
    if (skill === 'opponent-scouting-gameplan') {
      assert.deepEqual(result.game_ids, ['first', 'second']);
      assert.equal(result.match_id, 'summary');
      assert.equal(JSON.parse(readFileSync(join(result.directory, result.evidence))).clip_count, 2);
    }
    if (skill === 'own-team-match-review') {
      assert.equal(JSON.parse(readFileSync(join(result.directory, result.evidence))).clip_count, 24);
      assert.match(readFileSync(join(result.directory, result.report), 'utf8'), /Test review/);
    }
    const verify = ['reports', 'verify', '--directory', result.directory, '--expected-run-sha256', result.run_sha256];
    assert.equal(call(code, verify).pinned, true);
    appendFileSync(join(result.directory, result.report), 'altered');
    assert.match(call(code, verify, 1), /REPORT_DIGEST_MISMATCH/);
    verified.push(skill);
  }
  assert.deepEqual(readdirSync(join(root, 'temp/ownanalysis/team/tactixcore-code/reports')), ['game_v001']);
  console.log(JSON.stringify({ verified, changed_plan_blocked: true, altered_reports_rejected: verified.length }));
} finally {
  rmSync(root, { recursive: true, force: true });
}
