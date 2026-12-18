// Opt in to running trusted, explicitly selected CLIs. Never use real club data or state.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cliPath } from '../src/transport.mjs';

const code = cliPath(process.env.SOCCER_CODE_CLI, 'code');
const harness = cliPath(process.env.SOCCER_HARNESS_CLI, 'harness');
const router = cliPath(process.env.SOCCER_ROUTER_CLI ?? fileURLToPath(new URL('../bin/soccer-harnessrouter.mjs', import.meta.url)), 'router');
const root = realpathSync(mkdtempSync(join(tmpdir(), 'soccer workflow ')));
const project = join(root, 'review project');
const state = join(root, 'private state');
const playground = join(root, 'analysis project');
const observations = fileURLToPath(new URL('../examples/observations.json', import.meta.url));
const common = ['--project', project, '--state-dir', state];
const clis = ['--code', code, '--harness', harness];

function run(cli, ...args) {
  const result = spawnSync(process.execPath, ['--', cli, ...args], {
    cwd: root, env: { HOME: root, PATH: '', LANG: 'C' }, shell: false, timeout: 20000, encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

try {
  mkdirSync(project);
  const autonomy = join(playground, '.local', 'autonomy');
  mkdirSync(autonomy, { recursive: true });
  const stop = join(autonomy, 'STOP.json');
  writeFileSync(stop, '{}');
  const versions = run(router, 'doctor', ...clis);
  assert.equal(versions.import_available, true);
  const scan = run(code, 'improve', 'scan', '--observations', observations, '--playground', playground);
  assert.equal(scan.candidates.length, 1);
  const candidate = scan.candidates[0].candidate_id;
  const review = ['review', ...clis, '--playground', playground, '--candidate', candidate];
  const preview = run(router, ...review);
  assert.equal(preview.applied, false);
  assert.equal(preview.candidate.evidence_count, 3);
  assert.deepEqual(readdirSync(root).sort(), ['analysis project', 'review project']);
  assert.doesNotMatch(JSON.stringify(preview), /source_trace_ids|skill_markdown|a{32}/);

  run(harness, 'init', ...common);
  const receipt = run(router, ...review, '--apply', ...common);
  assert.equal(receipt.deduplicated, false);
  assert.equal(receipt.reviewed, false);
  assert.deepEqual(run(router, ...review, '--apply', ...common), { ...receipt, deduplicated: true });
  const tasks = run(harness, 'task', 'list', ...common);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].task_id, receipt.parent_task_id);
  assert.equal(tasks[0].state, 'inbox');
  const record = run(harness, 'intake', 'show', receipt.intake_id, ...common);
  assert.equal(record.history.length, 1);
  assert.equal(record.revision, receipt.revision);
  assert.equal(record.publication, null);
  assert.equal(record.promotion, null);
  assert.equal(readFileSync(stop, 'utf8'), '{}');
  console.log(JSON.stringify({ ...versions, tasks: tasks.length, revisions: record.history.length, retry_deduplicated: true }));
} finally {
  rmSync(root, { recursive: true, force: true });
}
