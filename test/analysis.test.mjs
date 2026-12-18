import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCapabilities, checkReadiness, planAnalysis, schemas, selectAnalysis } from '../src/router.mjs';

const executable = fileURLToPath(new URL('../bin/soccer-harnessrouter.mjs', import.meta.url));
const base = { team: 'team', game: 'match', input: 'private file.json' };
const video = { team: 'team', video: ['one.mp4'] };
const digest = 'a'.repeat(64);
const descriptor = { schema: schemas.capabilities, component: 'tactixcore-code', version: '1.2.0',
  provides: [schemas.analysis, schemas.verified], accepts: [] };
const plan = { schema: schemas.analysis, skill_id: 'soccer-ownteam', team_id: 'team', match_id: 'match', game_ids: ['match'],
  code_version: descriptor.version, manifest_sha256: digest, engine_entrypoint_sha256: digest, bindings_sha256: digest,
  plan_sha256: digest, report_parent: '/PRIVATE' };

test('scope and source uniquely select an adapter without requesting media sampling', () => {
  for (const [options, skill] of [
    [base, 'soccer-ownteam'], [{ ...base, opponent: 'away' }, 'soccer-opponent'],
    [{ ...base, player: 'p1' }, 'soccer-player'], [video, 'own-team-match-review'],
    [{ ...video, opponent: 'away', video: ['a', 'b', 'c'] }, 'opponent-scouting-gameplan']
  ]) assert.equal(selectAnalysis(options), skill);
  for (const options of [{}, { ...base, team: '../private' }, { ...base, game: undefined }, { ...base, player: 'x', opponent: 'y' },
    { ...base, 'review-bundle': 'dir' }, { ...base, ...video }, { ...video, player: 'x' }, { ...video, game: 'x' },
    { ...video, video: [] }, { ...video, video: ['a', 'b'] }, { ...video, video: ['--sample'] },
    { ...video, opponent: 'away', video: ['a', 'a'] }, { ...video, opponent: 'away', video: ['a', 'b', 'c', 'd'] }]) {
    assert.throws(() => selectAnalysis(options), { code: 'INVALID_ARGUMENTS' });
  }
});

test('analysis and review are negotiated independently and analysis requires a verifier', () => {
  const old = { ...descriptor, version: '0.10.0', provides: [schemas.candidate] };
  assert.equal(checkCapabilities('code', descriptor, 'analyze').version, '1.2.0');
  assert.equal(checkCapabilities('code', old, 'review').version, '0.10.0');
  assert.throws(() => checkCapabilities('code', descriptor, 'review'), { code: 'INCOMPATIBLE_CLI' });
  for (const provides of [[schemas.candidate], [schemas.analysis], [schemas.verified, 'soccer-analysis-plan/v2']]) {
    assert.throws(() => checkCapabilities('code', { ...descriptor, provides }, 'analyze'), { code: 'INCOMPATIBLE_CLI' });
  }
});

test('readiness forwards only supported routes and known diagnostics from the probed version', () => {
  const skills = ['soccer-ownteam', 'soccer-opponent', 'soccer-player', 'own-team-match-review', 'opponent-scouting-gameplan']
    .map((skill_id, i) => ({ skill_id, input: i < 3 ? 'manifest' : 'audited-video',
      ...(i >= 3 && { entrypoint: 'bundled' }), missing: [] }));
  const report = { schema: schemas.readiness, component: descriptor.component, version: descriptor.version,
    openrouter: 'not_checked', skills: skills.map(row => ({ ...row, path: 'PRIVATE' })).reverse() };
  assert.deepEqual(checkReadiness(report, descriptor.version), skills);
  for (const changes of [{ version: '0.8.0' }, { openrouter: 'configured' }, { skills: [...skills, skills[0]] },
    { skills: skills.slice(1) }, { skills: [{ ...skills[0], missing: ['PRIVATE'] }, ...skills.slice(1)] },
    { skills: [...skills.slice(0, -1), { ...skills.at(-1), entrypoint: '/PRIVATE' }] }]) {
    assert.throws(() => checkReadiness({ ...report, ...changes }, descriptor.version), { code: 'INVALID_READINESS' });
  }
});

test('preview discards local details and enforces all scope IDs, runner, coverage, counts, digests and version', () => {
  const make = (options, answer) => planAnalysis(options, answer, descriptor.version);
  const preview = make(base, { ...plan, note: 'PRIVATE' });
  assert.equal(preview.status, 'planned');
  assert.doesNotMatch(JSON.stringify(preview), /private/i);
  for (const changes of [{ skill_id: 'soccer-player' }, { team_id: 'other' }, { player_id: 'p1' }, { opponent_id: 'away' },
    { match_id: 'other' }, { game_ids: [] }, { game_ids: ['other'] }, { code_version: '0.1.0' }, { runner: 'antigravity' },
    { coverage: 'sampled-video' }, { plan_sha256: null }, { bindings_sha256: [digest] }, { schema: 'soccer-analysis-plan/v2' }]) {
    assert.throws(() => make(base, { ...plan, ...changes }), { code: 'ANALYSIS_SCOPE_MISMATCH' });
  }
  const scouting = { ...video, video: ['a', 'b'], opponent: 'away' };
  const summary = { ...plan, skill_id: 'opponent-scouting-gameplan', game_ids: ['a', 'b'], opponent_id: 'away',
    runner: 'workspace-skill', coverage: 'opponent-scouting' };
  assert.deepEqual(make(scouting, summary).game_ids, ['a', 'b']);
  for (const game_ids of [['a'], ['a', 'a'], ['a', 'b', 'c']]) {
    assert.throws(() => make(scouting, { ...summary, game_ids }), { code: 'ANALYSIS_SCOPE_MISMATCH' });
  }
});

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'analysis ; ')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const code = join(root, 'code.mjs'), calls = join(root, 'calls');
  const env = { HOME: root, PATH: '', OPENROUTER_API_KEY: 'PRIVATE', PRIVATE_CANARY: 'PRIVATE', GEMINI_API_KEY: 'synthetic',
    SOCCER_CODE_CLI: code, SOCCER_HARNESS_CLI: '/missing.mjs' };
  const args = ['analyze', '--playground', root, '--team', base.team, '--input', base.input, '--game', base.game];
  function install({ answer = plan, capabilities = descriptor, verify = true, change = {}, fail = false } = {}) {
    writeFileSync(code, `
      import assert from 'node:assert/strict';
      import { appendFileSync, mkdirSync } from 'node:fs';
      import { join } from 'node:path';
      const args = process.argv.slice(2), root = ${JSON.stringify(root)};
      const answer = { ...${JSON.stringify(answer)}, report_parent: root };
      const send = data => console.log(JSON.stringify(data));
      const track = op => appendFileSync(join(root, 'calls'), op + ' ');
      for (const key of ['PRIVATE_CANARY', 'NODE_OPTIONS', 'OPENROUTER_API_KEY', 'SOCCER_HARNESS_CLI']) {
        assert.equal(process.env[key], undefined);
      }
      if (!args.includes('--expected-plan-sha256')) assert.equal(process.env.GEMINI_API_KEY, undefined);
      if (args[0] === 'capabilities') {
        send(${JSON.stringify(capabilities)});
      } else if (args.includes('--dry-run')) {
        assert.equal(process.env.HOME, root);
        assert.equal(args.includes('--expected-plan-sha256'), false);
        send(answer);
      } else if (args[0] === 'run') {
        track('execute');
        assert.equal(process.env.GEMINI_API_KEY, 'synthetic');
        assert.deepEqual(args.slice(-2), ['--expected-plan-sha256', answer.plan_sha256]);
        if (${fail}) { console.error('PRIVATE'); process.exit(1); }
        const directory = join(root, 'match_v001');
        mkdirSync(directory, { recursive: true });
        send({ ...answer, schema: 1, status: 'completed', directory, report: 'engine/match_v001/report.html',
          evidence: 'engine/match_v001/evidence.json', run_sha256: answer.plan_sha256, report_sha256: answer.plan_sha256,
          evidence_sha256: answer.plan_sha256, run_id: '00000000-0000-4000-8000-000000000000', ...${JSON.stringify(change)} });
      } else {
        track('verify');
        assert.deepEqual(args, ['reports', 'verify', '--directory', join(root, 'match_v001'), '--expected-run-sha256', answer.plan_sha256]);
        send({ ...answer, schema: 'soccer-verified-report/v1', status: 'verified', pinned: ${verify},
          run_sha256: answer.plan_sha256, report_sha256: answer.plan_sha256, evidence_sha256: answer.plan_sha256,
          run_id: '00000000-0000-4000-8000-000000000000' });
      }
    `);
  }
  const invoke = flags => spawnSync(process.execPath, ['--', executable, ...flags], { env, encoding: 'utf8', timeout: 8000 });
  const run = (...flags) => invoke([...args, ...flags]);
  const history = () => existsSync(calls) ? readFileSync(calls, 'utf8').trim() : '';
  return { install, run, history };
}

test('CLI rejects unsupported flags, duplicate options and stale digests before execution', t => {
  const f = fixture(t);
  f.install();
  for (const flags of [['--sample'], ['--allow-antigravity-media'], ['--team', 'team'], ['--player', 'a', '--opponent', 'b'],
    ['--apply'], ['--execute'], ['--execute', 'bad'], ['--execute', digest, '--execute', digest]]) {
    assert.equal(f.run(...flags).status, 2);
  }
  assert.equal(JSON.parse(f.run().stdout).status, 'planned');
  assert.equal(JSON.parse(f.run('--execute', 'b'.repeat(64)).stderr).error, 'ANALYSIS_PLAN_CHANGED');
  f.install({ capabilities: { ...descriptor, provides: [schemas.candidate] } });
  assert.equal(JSON.parse(f.run('--execute', digest).stderr).error, 'INCOMPATIBLE_CLI');
  f.install({ answer: { ...plan, team_id: 'other' } });
  assert.equal(JSON.parse(f.run('--execute', digest).stderr).error, 'ANALYSIS_SCOPE_MISMATCH');
  assert.equal(f.history(), '');
});

test('CLI passes the reviewed digest to Code, verifies output and never repeats an uncertain execution', t => {
  const f = fixture(t);
  f.install();
  const success = f.run('--execute', digest);
  assert.equal(success.status, 0, success.stderr);
  assert.equal(JSON.parse(success.stdout).status, 'verified');
  assert.equal(f.history(), 'execute verify');
  for (const config of [{ verify: false }, { change: { directory: tmpdir() } },
    { change: { plan_sha256: '0'.repeat(64) } }, { change: { report: '../PRIVATE' } }, { fail: true }]) {
    f.install(config);
    const result = f.run('--execute', digest);
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stderr).error, 'ANALYSIS_UNCONFIRMED');
    assert.equal(result.stdout, '');
    assert.doesNotMatch(result.stderr, /PRIVATE/);
    assert.ok(!result.stderr.includes(f.root));
  }
  assert.equal(f.history(), 'execute verify execute verify execute execute execute execute');
});
