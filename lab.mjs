import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  copyFileSync,
  existsSync,
  readdirSync,
} from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { classify, rules } from './diagnose.mjs';
import { openKnowledgeImageV5 } from '@knolo/core';
import { measure } from './observations.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'tarball-witness-'));
const cli = (name) =>
  join(
    root,
    'node_modules',
    '@knolo',
    name,
    'bin',
    name === 'cli' ? 'knolo.mjs' : 'knolo-' + name + '.mjs',
  );
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const save = (file, obj) => writeFileSync(file, JSON.stringify(obj, null, 2) + '\n');
const ensure = (path) => {
  mkdirSync(path, { recursive: true });
  return path;
};
const run = (name, args, env) =>
  execFileSync(process.execPath, [cli(name), ...args], {
    cwd: work,
    env,
    timeout: 30000,
    encoding: 'utf8',
  }).trim();
const env = {
  HOME: work,
  USERPROFILE: work,
  PATH: process.env.PATH,
  TMPDIR: work,
  TEMP: work,
  TMP: work,
  NPM_CLI: process.env.npm_execpath,
  npm_config_cache: join(work, 'cache'),
  npm_config_update_notifier: 'false',
  npm_config_userconfig: join(work, 'blank.npmrc'),
  ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
};
const mode = process.argv[2];
const destination = mode === 'snapshot' ? join(root, 'proof') : join(work, 'proof');
const command = (...args) => run('cli', args, env);
const queries = {
  omission: 'export target absent archive',
  boundary: 'private subpath exports boundary',
  sibling: 'shipped entry missing relative import',
  branch: 'conditional loader branch require import',
  drift: 'wrong behavior semantic parity marker',
  matched: 'both probes narrow contract',
  unknown: 'insufficient contradictory evidence',
};

async function queryAll(config, action) {
  const child = spawn(process.execPath, [cli('mcp'), '--config', config], {
    cwd: work,
    env,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const lines = createInterface({ input: child.stdout });
  const iter = lines[Symbol.asyncIterator]();
  const send = (obj) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n');
  let seq = 0;
  async function call(method, params) {
    const id = ++seq;
    send({ id, method, params });
    for (;;) {
      const line = await iter.next();
      if (line.done) throw Error('MCP stream ended before ' + method);
      const response = JSON.parse(line.value);
      if (response.id !== id) continue;
      if (response.error || response.result?.isError) throw Error(JSON.stringify(response));
      return response.result;
    }
  }
  const timer = setTimeout(() => child.kill(), 60000);
  try {
    await call('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'tarball-witness', version: '1.0.0' },
    });
    send({ method: 'notifications/initialized' });
    for (const [key, query] of Object.entries(queries)) {
      const { structuredContent: s } = await call('tools/call', {
        name: 'knolo_search',
        arguments: { query, imageIds: ['skills'] },
      });
      const first = s.hits[0];
      assert.ok(
        first?.excerpt.includes('TW-' + key.toUpperCase()),
        key + ' top hit: ' + first?.excerpt,
      );
      action(key, s.receipts[0].receiptId);
    }
  } finally {
    clearTimeout(timer);
    child.stdin.end();
    lines.close();
    child.kill();
  }
}

function noteFor(key, obs) {
  const rule = rules[key];
  return [
    'TW-' + key.toUpperCase() + ' | ' + rule.title,
    rule.why,
    rule.next,
    'Synthetic observation: ' + JSON.stringify(obs),
  ].join('\n');
}

function verify(folder, only) {
  const image = join(folder, 'skills.v5');
  const expected = json(join(folder, 'index.json'));
  command('verify', image);
  const reader = openKnowledgeImageV5(readFileSync(image));
  assert.equal(reader.stateRoot, expected.stateRoot);
  for (const [key, query] of Object.entries(queries)) {
    if (only && only !== key) continue;
    const file = join(folder, key + '.json');
    const obs = json(join(folder, 'cases', key + '.json'));
    assert.equal(classify(obs), key);
    const verdict = command('receipt', 'verify', file, '--pack', image);
    const citation = JSON.parse(command('receipt', 'cite', file, '--pack', image));
    assert.equal(citation.pack.byteSha256, expected.sha256);
    assert.equal(citation.pack.stateRoot, expected.stateRoot);
    assert.equal(expected.cases[key].query, query);
    assert.deepEqual(citation, expected.cases[key].citation);
    const bundle = json(file);
    const verified = JSON.parse(verdict);
    assert.equal(verified.ok, true);
    assert.equal(verified.decision, 'allow');
    assert.equal(verified.redactedCaller, true);
    assert.deepEqual(verified, expected.cases[key].verification);
    assert.equal(bundle.receipt.query, query);
    assert.equal(bundle.receipt.returned.length, 1);
    // A valid receipt can still refer to a different rule. Compare the actual chunk.
    const hit = bundle.receipt.returned[0];
    const chunk = reader.getObject(hit.objectId);
    assert.equal(chunk.kind, 'chunk');
    const content = Buffer.from(chunk.bytes).subarray(hit.start, hit.end).toString('utf8');
    assert.equal(content.slice(content.indexOf('\n\n') + 2), noteFor(key, obs));
    if (only)
      return {
        result: key,
        ...rules[key],
        scope: 'The citation covers a reference example. It does not verify your input.',
        query,
        objectId: hit.objectId,
        citation,
      };
    console.log(key.padEnd(10), 'verified', citation.bundleSha256.slice(0, 21));
  }
}

async function snapshot(folder) {
  assert.ok(env.NPM_CLI, 'Start with npm run replay');
  if (existsSync(folder))
    throw Error('Output exists. Use npm run replay for a clean temporary run.');
  const notes = ensure(join(work, 'notes'));
  ensure(join(folder, 'cases'));
  for (const key of Object.keys(rules)) {
    const obs =
      key === 'unknown'
        ? { entry: 'lib/index.cjs', packed: ['lib/index.cjs'] }
        : measure(key, work, env);
    assert.equal(classify(obs), key);
    console.log('measured', key, obs.esm?.code ?? 'no result', obs.cjs?.code ?? 'no result');
    save(join(folder, 'cases', key + '.json'), obs);
    const note = noteFor(key, obs);
    writeFileSync(join(ensure(join(notes, key)), 'SKILL.md'), note + '\n');
  }
  const config = join(work, 'box.json');
  const out = join(work, 'export');
  ensure(out);
  const box = (...args) => run('box', args, env);
  box(
    'init',
    '--config',
    config,
    '--skills',
    notes,
    '--managed-skills',
    ensure(join(work, 'empty')),
    '--agent',
    'publisher',
  );
  box('build', '--config', config);
  box('export', '--config', config, '--out', out, '--license', 'Apache-2.0');
  const base = join(work, '.knolo', 'box');
  const pin = json(join(base, 'pins.json')).scopes.skills;
  const image = join(folder, 'skills.v5');
  const policy = join(folder, 'policy.json');
  copyFileSync(join(out, 'skills.v5'), image);
  copyFileSync(join(base, 'policy.json'), policy);
  const mount = join(work, 'receiver.json');
  command(
    'mount',
    'add',
    'sha256:' + pin.sha256,
    '--path',
    image,
    '--policy',
    policy,
    '--config',
    mount,
    '--id',
    'skills',
    '--agent',
    'receiver',
    '--audit-dir',
    ensure(join(work, 'audit')),
  );
  const index = { sha256: pin.sha256, stateRoot: pin.stateRoot, cases: {} };
  await queryAll(mount, (key, id) => {
    const file = join(folder, key + '.json');
    command('receipt', 'export', id, '--config', mount, '--redact', '--out', file);
    const verification = JSON.parse(command('receipt', 'verify', file, '--pack', image));
    const citation = JSON.parse(command('receipt', 'cite', file, '--pack', image));
    index.cases[key] = { query: queries[key], verification, citation };
  });
  save(join(folder, 'index.json'), index);
  for (const f of readdirSync(folder).filter((p) => p.endsWith('.json') || p.endsWith('.v5'))) {
    const bytes = readFileSync(join(folder, f));
    assert.doesNotMatch(bytes.toString('utf8'), /[\w.-]+@[\w.-]+[.][a-z]{2,}/i);
    for (const privateString of [work, root, '/Users/', '/home/']) {
      assert.ok(!bytes.includes(Buffer.from(privateString)), 'local information in ' + f);
    }
  }
  console.log('image', pin.sha256, 'stateRoot', pin.stateRoot);
}

try {
  if (mode === 'verify') verify(join(root, 'proof'));
  else if (mode === 'explain') {
    if (!process.argv[3]) throw Error('Usage: npm run explain -- observation.json');
    const key = classify(json(process.argv[3]));
    console.log(JSON.stringify(verify(join(root, 'proof'), key), null, 2));
  } else if (mode === 'snapshot' || mode === 'replay') {
    await snapshot(destination);
    verify(destination);
  } else throw Error('Expected snapshot, verify or replay');
} finally {
  rmSync(work, { recursive: true, force: true });
}
