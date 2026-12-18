// No match footage, models or external accounts. Build just enough public
// input structure to exercise each adapter in an isolated playground.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

function write(root, path, value = 'fixture', mode = 0o600) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  const data = typeof value === 'string' ? value : JSON.stringify(value);
  writeFileSync(file, data, { mode });
  return createHash('sha256').update(data).digest('hex');
}

// The ADK engines normally live in a separate playground and may use paid
// models. This local stub keeps their actual argv and output layout.
const engine = `#!/usr/bin/env node
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const args = process.argv.slice(2);
const get = name => args[args.indexOf(name) + 1];
if (process.env.PRIVATE_CANARY || process.env.OPENROUTER_API_KEY || !process.env.TRACEPARENT) process.exit(1);
const own = args.includes('--output-root');
const player = args.includes('--comments');
const output = own ? join(get('--output-root'), get('--match-id') + '_v001') : get('--output');
mkdirSync(output, { recursive: true });
const save = (name, data) => writeFileSync(join(output, name), data);
save(own ? 'report.html' : player ? 'index.html' : 'enemy-report.html', '<html>Local test</html>');
save(own ? 'evidence.json' : player ? 'manifest.json' : 'analysis.json', '{}');
if (!own && !player) save('evaluation.json', '{"status":"accepted"}');
`;

export function prepareManifests(root) {
  const scope = { schema: 1, team_id: 'team', game_id: 'game' };
  for (const [name, family] of [['ownteam_analysis_adk', 'ownanalysis'], ['opponent_analysis_adk', 'enemyanalysis'],
    ['focus_player_comment', 'playeranalysis']]) {
    write(root, 'dataset_collector/' + name + '/src/' + name + '/cli.py', '# stub');
    write(root, 'dataset_collector/' + name + '/.venv/bin/python', engine, 0o700);
    mkdirSync(join(root, 'temp', family), { recursive: true });
  }
  for (const dir of ['items', 'tracks']) mkdirSync(join(root, dir));
  write(root, 'data.json', {});
  write(root, 'match.mp4');
  write(root, 'own.json', { ...scope, skill: 'soccer-ownteam', team_name: 'Local',
    items: 'items', videos: 'data.json', detections: 'data.json', keypoints: 'data.json' });
  write(root, 'opponent.json', { ...scope, skill: 'soccer-opponent', team_name: 'Local', opponent_id: 'rival',
    opponent: 'Away', competition: 'Cup', as_of: '2026-01-01', formation: '4-4-2', items: 'items',
    video_files: ['match.mp4'], video_match_opponent: 'Other', video_annotated_team: 'opponent', video_coverage_note: 'Half' });
  write(root, 'comments.json', { ...scope, video_id: 'match',
    annotations: [{ id: 'one', author_role: 'coach', time: 10, comment: 'Fixture' }] });
  write(root, 'player.json', { ...scope, skill: 'soccer-player', player_id: 'p1', video_id: 'match',
    confirmed_annotation_ids: ['one'], comments: 'comments.json', video: 'match.mp4', tracks_dir: 'tracks' });
}

// Override only the HTML layouts. Let Code run its bundled Python finalizers
// against synthetic catalogs, checksums and non-media placeholder bytes.
function prepareBundle(root, skill, template, text) {
  const local = join(root, '.agents', 'skills', skill);
  write(local, 'SKILL.md', '# Local fixture');
  write(local, 'templates/' + template, text);
  return join(root, 'temp/artifacts/runs', skill, 'bundle');
}

function prepareScenes(save, scenes) {
  const viewer = 'blender_3d/reconstruction/viewer';
  save(viewer + '/index.html');
  save(viewer + '/assets/catalog.json', { clips: scenes });
  save('tactical_lab/api/catalog.json', { scenes });
  save('tactical_lab/index.html');
  save('tactical_lab/full.html');
  for (const { id } of scenes) {
    save(viewer + '/assets/' + id + '.glb');
    save(viewer + '/assets/' + id + '.json', {});
    save('blender_3d/reconstruction/' + id + '/reference.mp4');
    save('tactical_lab/api/scenes/' + id + '.json', {});
  }
}

export function ownReview(root) {
  const bundle = prepareBundle(root, 'own-team-match-review', 'comprehensive_reference.html', '<html>@@TITLE@@</html>');
  const source = 'https://app.veo.co/matches/example/';
  const clips = Array.from({ length: 24 }, (_, i) => {
    const id = 'clip_' + String(i + 1).padStart(2, '0');
    const clip = 'clips/' + id + '.mp4';
    for (const dir of ['thumbs', 'evidence_frames', 'evidence_zoom']) write(bundle, dir + '/' + id + '.jpg');
    write(bundle, 'shot_audit/' + id + '.mp4');
    return { id, clip, clip_sha256: write(bundle, clip) };
  });
  const scenes = clips.slice(0, 12).map(({ id }) => ({ id, clip_id: id }));
  prepareScenes((...args) => write(bundle, ...args), scenes);
  write(bundle, 'tactical_lab_scenes.json', { scenes });
  const metrics = { candidate_audit: clips.map(row => row.id), provenance: [], unresolved: [] };
  write(bundle, 'metrics/metrics_summary.json', metrics);
  const sha = write(bundle, 'report_data.json', {
    schema: 'own-team-antigravity-full/v1', team_id: 'team', game_id: 'game', source, clips, metrics
  });
  write(bundle, 'report_layout.json', { schema: 'own-team-reference-layout/v1', report_data_sha256: sha,
    bindings: { TITLE: 'Test review' } });
  return ['--video', source, '--review-bundle', bundle];
}

export function scoutingReview(root) {
  const bundle = prepareBundle(root, 'opponent-scouting-gameplan', 'scouting_cli_template.html',
    '<html>@@SCENES_DATA@@ @@CLIPS_DATA@@ @@STORAGE_KEY@@</html>');
  const hashes = {};
  const save = (path, value) => { hashes[path] = write(bundle, path, value); };
  const sources = ['first', 'second'].map(game_id => ({ game_id, video: 'https://youtu.be/' + game_id, audit: game_id + '.json' }));
  const clips = sources.map(({ game_id: id, audit }) => {
    const row = { id, match: id, video: 'clips/' + id + '.mp4', thumb: 'thumbs/' + id + '.jpg' };
    save(row.video);
    save(row.thumb);
    save(audit, { match_id: id });
    return row;
  });
  save('clips_manifest.json', clips);
  save('scouting_metrics.json', { matches_analyzed: 2, matches: sources.map(row => ({ id: row.game_id })) });
  const scenes = [{ id: 'scene', clip: 'first' }];
  prepareScenes(save, scenes);
  save('scouting_layout.json', { schema: 'opponent-scouting-layout/v1', bindings: { SCENES_DATA: JSON.stringify(scenes) } });
  write(bundle, 'scouting_bundle.json', { schema: 'opponent-scouting-bundle/v1', team_id: 'team', opponent_id: 'rival',
    game_id: 'summary', sources, artifact_sha256: hashes });
  return ['--opponent', 'rival', '--video', sources[1].video, '--video', sources[0].video];
}
