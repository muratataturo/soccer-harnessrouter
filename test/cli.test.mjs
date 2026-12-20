import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const executable = fileURLToPath(new URL('../bin/soccer-harnessrouter.mjs', import.meta.url));
const json = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url)));
const sample = json('examples/candidate.json');
const run = (args, input = '', env = {}) => spawnSync(process.execPath, ['--', executable, ...args], {
  env: { PATH: '', PRIVATE_CANARY: 'private', ...env }, input, encoding: 'utf8', timeout: 8000
});

test('release metadata and executable agree, offline plan accepts a single bounded object', () => {
  const pkg = json('package.json'), lock = json('package-lock.json');
  assert.equal(pkg.version, lock.version);
  assert.equal(pkg.version, lock.packages[''].version);
  assert.deepEqual(pkg.bin, lock.packages[''].bin);
  assert.equal(run(['--version']).stdout.trim(), pkg.name + ' ' + pkg.version);
  const plan = run(['plan'], JSON.stringify(sample), { SOCCER_CODE_CLI: '/missing' });
  assert.equal(plan.status, 0, plan.stderr);
  assert.deepEqual(JSON.parse(plan.stdout).candidate, sample);
  for (const input of ['PRIVATE', JSON.stringify(sample).repeat(2), ' '.repeat(4097), Buffer.from([0xff])]) {
    const result = run(['plan'], input);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(JSON.parse(result.stderr).error, 'INVALID_INPUT');
    assert.doesNotMatch(result.stderr, /PRIVATE/);
  }
});

test('ambiguous and unsupported arguments are rejected before opening any component', () => {
  const id = sample.candidate_id;
  for (const args of [['unknown'], ['plan', '--apply'], ['review', '--candidate', id], ['review', '--execute'],
    ['review', '--playground', '.', '--candidate', '../PRIVATE'], ['review', '--candidate', id, '--playground', '.', '--apply'],
    ['review', '--candidate', id, '--playground', '.', '--candidate', id], ['review', '--playground', '.', '--candidate', id, '--project', '.']]) {
    const result = run(args);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, '');
    assert.doesNotMatch(result.stderr, /PRIVATE/);
  }
});

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'router ; space ')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const code = join(root, 'code.mjs'), harness = join(root, 'receiver.mjs'), calls = join(root, 'imports');
  function install(path, role, body) {
    const descriptor = { schema: 'soccer-harness-capabilities/v1', component: 'tactixcore-' + role, version: '0.8.3',
      provides: role === 'code' ? [sample.schema] : ['soccer-skill-receipt/v1'], accepts: role === 'code' ? [] : [sample.schema] };
    writeFileSync(path, `
      import { appendFileSync, readFileSync } from 'node:fs';
      import assert from 'node:assert/strict';
      assert.equal(process.env.PRIVATE_CANARY, undefined);
      assert.equal(process.env.PATH, '');
      const args = process.argv.slice(2);
      if (args[0] === 'capabilities') {
        assert.deepEqual(args, ['capabilities']);
        console.log(JSON.stringify(${JSON.stringify(descriptor)}));
      } else { ${body} }
    `);
  }
  install(code, 'code', `
    assert.deepEqual(args, ['improve', 'export', '--candidate', '${sample.candidate_id}', '--playground', ${JSON.stringify(root)}]);
    console.log(JSON.stringify(${JSON.stringify(sample)}));`);
  const receive = output => install(harness, 'harness', `
    assert.deepEqual(args, ['intake', 'import-skill', '--input', '-', '--project', ${JSON.stringify(root)}, '--state-dir', ${JSON.stringify(root)}]);
    assert.deepEqual(JSON.parse(readFileSync(0)), ${JSON.stringify(sample)});
    appendFileSync(${JSON.stringify(calls)}, 'x'); ${output}`);
  const env = { SOCCER_CODE_CLI: code, SOCCER_HARNESS_CLI: harness };
  const preview = ['review', '--candidate', sample.candidate_id, '--playground', root];
  const apply = [...preview, '--apply', '--project', root, '--state-dir', root];
  return { root, calls, code, harness, receive, env, preview, apply, install };
}

test('preview never imports, apply forwards exactly one record through stdin, and errors omit child data', t => {
  const f = fixture(t);
  const receipt = { schema: 'soccer-skill-receipt/v1', candidate_id: sample.candidate_id, intake_id: 'IN-' + 'a'.repeat(32),
    parent_task_id: 'TH-' + '0'.repeat(26), revision: 'b'.repeat(64), deduplicated: false, reviewed: false };
  f.receive('console.log(JSON.stringify(' + JSON.stringify(receipt) + '));');
  const doctor = run(['doctor'], '', f.env);
  assert.equal(JSON.parse(doctor.stdout).import_available, true);
  assert.equal(JSON.parse(doctor.stdout).analysis_available, false);
  const preview = run(f.preview, '', f.env);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(JSON.parse(preview.stdout).applied, false);
  assert.equal(existsSync(f.calls), false);
  const applied = run(f.apply, '', f.env);
  assert.equal(applied.status, 0, applied.stderr);
  assert.deepEqual(JSON.parse(applied.stdout), receipt);
  assert.equal(readFileSync(f.calls, 'utf8'), 'x');
  f.receive("console.error('PRIVATE'); console.log('PRIVATE'); process.exitCode = 1;");
  const unknown = run(f.apply, '', f.env);
  assert.equal(unknown.status, 1);
  assert.equal(JSON.parse(unknown.stderr).error, 'RECEIPT_UNCONFIRMED');
  assert.equal(readFileSync(f.calls, 'utf8'), 'xx');
  assert.doesNotMatch(unknown.stdout + unknown.stderr, /PRIVATE/);
  assert.ok(!unknown.stderr.includes(f.root));
});

test('mismatched candidate, untrusted output and incompatible peer cannot reach import', t => {
  const f = fixture(t);
  f.receive("throw Error('should not reach import');");
  for (const row of [{ ...sample, candidate_id: '0'.repeat(64) }, { ...sample, note: 'PRIVATE' }]) {
    f.install(f.code, 'code', 'console.log(JSON.stringify(' + JSON.stringify(row) + '));');
    const result = run(f.apply, '', f.env);
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE/);
  }
  assert.equal(JSON.parse(run(['doctor', '--code', f.harness]).stderr).error, 'INCOMPATIBLE_CLI');
  assert.equal(JSON.parse(run(['doctor', '--code', './code.mjs']).stderr).error, 'CLI_PATH_REQUIRED');
  assert.equal(existsSync(f.calls), false);
});

test('v0.2.6 regressions: oversized candidate stdin, duplicate readiness skill, safeGitEnv', async () => {
  const oversized = run(['plan'], 'x'.repeat(4097));
  assert.equal(oversized.status, 1);
  assert.equal(JSON.parse(oversized.stderr).error, 'INVALID_INPUT');

  const { checkReadiness } = await import('../src/router.mjs');
  const validSkills = [
    { skill_id: 'soccer-ownteam', input: 'manifest', missing: [] },
    { skill_id: 'soccer-opponent', input: 'manifest', missing: [] },
    { skill_id: 'soccer-player', input: 'manifest', missing: [] },
    { skill_id: 'own-team-match-review', input: 'audited-video', entrypoint: 'bundled', missing: [] },
    { skill_id: 'opponent-scouting-gameplan', input: 'audited-video', entrypoint: 'bundled', missing: [] }
  ];
  assert.equal(checkReadiness({ schema: 'soccer-code-readiness/v1', component: 'tactixcore-code', version: '0.64.0', openrouter: 'not_checked', skills: validSkills }, '0.64.0').length, 5);
  assert.throws(() => checkReadiness({ schema: 'soccer-code-readiness/v1', component: 'tactixcore-code', version: '0.64.0', openrouter: 'not_checked', skills: [...validSkills, validSkills[0]] }, '0.64.0'));

  const { safeGitEnv } = await import('../src/transport.mjs');
  assert.equal(safeGitEnv.GIT_TERMINAL_PROMPT, '0');
  assert.equal(safeGitEnv.GIT_NO_LAZY_FETCH, '1');
});
