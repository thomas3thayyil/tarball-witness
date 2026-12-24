// Restore the reference pack without installing anything or running package code.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const path = name => new URL(name, import.meta.url);
const packet = JSON.parse(readFileSync(path('proof.json'), 'utf8'));
const bytes = Buffer.from(packet.imageBase64, 'base64');
assert.equal(createHash('sha256').update(bytes).digest('hex'), packet.index.sha256);
const keys = ['omission', 'boundary', 'sibling', 'branch', 'drift', 'matched', 'unknown'];
const files = new Map([['skills.v5', bytes]]);
const add = (name, obj) => {
  assert.ok(obj && typeof obj === 'object', 'Missing ' + name);
  files.set(name + '.json', Buffer.from(JSON.stringify(obj, null, 2) + '\n'));
};
add('index', packet.index);
add('policy', packet.policy);
for (const key of keys) {
  add('cases/' + key, packet.observations[key]);
  add(key, packet.receipts[key]);
}
mkdirSync(path('proof/cases/'), { recursive: true });
for (const [name, data] of files) {
  const dest = path('proof/' + name);
  try {
    writeFileSync(dest, data, { flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    assert.ok(data.equals(readFileSync(dest)), 'Refusing to overwrite a different ' + name);
  }
}
console.log('Restored and checked the reference image', packet.index.sha256);
