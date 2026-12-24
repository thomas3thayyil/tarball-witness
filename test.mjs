import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { classify, rules } from './diagnose.mjs';

const sample = (key) =>
  JSON.parse(readFileSync(new URL('./proof/cases/' + key + '.json', import.meta.url)));
for (const key of Object.keys(rules)) {
  test('published observation: ' + key, () => assert.equal(classify(sample(key)), key));
}
test('loader order does not decide the result', () => {
  for (const k of ['branch', 'drift', 'omission', 'matched', 'sibling', 'boundary']) {
    const obs = sample(k);
    [obs.cjs, obs.esm] = [obs.esm, obs.cjs];
    assert.equal(classify(obs), k);
  }
});
test('shipped helper contradicts missing-file hypothesis', () => {
  const obs = sample('sibling');
  obs.packed.push(obs.cjs.missing);
  assert.equal(classify(obs), 'unknown');
});
test('a private path that did not ship is ambiguous', () => {
  const obs = sample('boundary');
  obs.packed = [];
  assert.equal(classify(obs), 'unknown');
});
test('a passing branch does not identify the missing file as a target', () => {
  const obs = sample('branch');
  obs.packed.push(obs.cjs.target);
  obs.cjs.importer = obs.cjs.target;
  obs.cjs.missing = 'lib/helper.cjs';
  obs.source.push(obs.cjs.missing);
  assert.equal(classify(obs), 'unknown');
});
test('an absent alternate target is not a confirmed relative import', () => {
  const obs = sample('sibling');
  for (const probe of [obs.esm, obs.cjs]) {
    probe.target = probe.missing;
    delete probe.importer;
  }
  assert.equal(classify(obs), 'unknown');
});
test('both probes must agree about the missing sibling and importer', () => {
  const obs = sample('sibling');
  delete obs.cjs.importer;
  assert.equal(classify(obs), 'unknown');
  obs.cjs.importer = obs.entry;
  obs.source.push((obs.cjs.missing = 'lib/another.cjs'));
  assert.equal(classify(obs), 'unknown');
});
test('reject incompatible success and failure fields', () => {
  const yes = sample('matched');
  yes.cjs.missing = 'lib/no.cjs';
  const no = sample('branch');
  no.cjs.value = 'jade';
  for (const obs of [yes, no]) assert.equal(classify(obs), 'unknown');
});
test('same resolution, different marker means drift', () => {
  const obs = sample('matched');
  obs.cjs.value = 'another';
  assert.equal(classify(obs), 'drift');
});
test('reject malformed paths and unsupported codes', () => {
  for (const path of [
    '',
    './entry',
    '../entry',
    'a//b',
    '/absolute',
    'C:/entry',
    'a\\b',
    3,
    null,
  ]) {
    const obs = sample('matched');
    obs.packed.push(path);
    assert.equal(classify(obs), 'unknown');
  }
  const obs = sample('matched');
  obs.esm.code = 'ERR_REQUIRE_ESM';
  assert.equal(classify(obs), 'unknown');
  for (const bad of [null, [], false, {}, 'input']) assert.equal(classify(bad), 'unknown');
});
test('explain gives the verified reference for the classified rule', () => {
  const report = JSON.parse(
    execFileSync(process.execPath, ['lab.mjs', 'explain', 'proof/cases/branch.json'], {
      encoding: 'utf8',
    }),
  );
  const index = JSON.parse(readFileSync('proof/index.json'));
  assert.equal(report.result, 'branch');
  assert.deepEqual(report.citation, index.cases.branch.citation);
  assert.notDeepEqual(report.citation, index.cases.matched.citation);
});
