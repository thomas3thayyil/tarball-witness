import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import assert from 'node:assert/strict';

const value = "module.exports = { marker: 'jade' };\n";
const local = "module.exports = require('./helper.cjs');\n";
const entry = 'lib/index.cjs';
const desktop = 'tw-synthetic';
const code = { [entry]: value };
export const variants = {
  matched: {},
  omission: { files: ['readme.txt'] },
  boundary: { map: { '.': './lib/index.cjs' }, specifier: desktop + '/lib/index.cjs' },
  sibling: { scripts: { [entry]: local, 'lib/helper.cjs': value } },
  branch: {
    map: { '.': { import: './lib/index.cjs', require: './lib/alternate.cjs' } },
    scripts: { ...code, 'lib/alternate.cjs': value },
  },
  drift: {
    map: { '.': { import: './lib/index.cjs', require: './lib/alternate.cjs' } },
    scripts: { ...code, 'lib/alternate.cjs': value.replace('jade', 'amber') },
    files: [entry, 'lib/alternate.cjs'],
  },
};
function put(file, body) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body, null, 2) + '\n');
}
// Only constant, synthetic fixture modules are ever loaded. No user paths or downloaded code.
const probe = String.raw`
const { createRequire } = await import('node:module');
const req = createRequire(process.cwd() + '/runner.cjs');
const [mode,name] = process.argv.slice(1);
try {
  const pkg = mode === 'esm' ? (await import(name)).default : req(name);
  console.log(JSON.stringify({code:'OK',value:pkg.marker}));
} catch (e) {
  const importer = e.requireStack?.[0]?.replaceAll('\\','/').split('/tw-synthetic/')[1];
  const requested = e.message.match(/Cannot find module ['"]([^'"]+)['"]/i)?.[1];
  let missing = requested?.replaceAll('\\','/').split('/tw-synthetic/').pop();
  if(missing?.startsWith('./')) missing = 'lib/' + missing.slice(2);
  console.log(JSON.stringify({code:e.code,...(importer ? {importer} : {}),...(missing ? {missing} : {})}));
}`;
export function measure(name, root, env) {
  const {
    scripts = code,
    files = [entry],
    map = { '.': './' + entry },
    specifier = desktop,
  } = variants[name];
  const sourceDir = join(root, name, 'checkout');
  const app = join(root, name, 'consumer');
  put(join(sourceDir, 'package.json'), { name: desktop, version: '1.0.0', exports: map, files });
  put(join(sourceDir, 'readme.txt'), 'Synthetic package for offline testing.\n');
  for (const [path, text] of Object.entries(scripts)) put(join(sourceDir, path), text);
  put(join(app, 'package.json'), { name: 'isolated-consumer', private: true });
  const run = (cmd, args, cwd) =>
    execFileSync(cmd, args, { cwd, env, encoding: 'utf8', timeout: 30000 });
  const npm = (args, cwd) =>
    run(
      process.execPath,
      [
        env.NPM_CLI,
        ...args,
        '--offline',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--loglevel=error',
      ],
      cwd,
    );
  assert.equal(
    run(process.execPath, ['-p', "require('./lib/index.cjs').marker"], sourceDir).trim(),
    'jade',
  );
  const [archive] = JSON.parse(npm(['pack', '--json'], sourceDir));
  const packed = archive.files.map((f) => f.path).sort();
  npm(['install', '--no-save', '--no-package-lock', join(sourceDir, archive.filename)], app);
  for (const file of packed) assert.ok(existsSync(join(app, 'node_modules', desktop, file)));
  // Only these fixtures use this simple, flat export map. Never guess targets for arbitrary packages.
  const route = specifier === desktop ? map['.'] : null;
  const check = (mode) => {
    const path = typeof route === 'string' ? route : route?.[mode === 'esm' ? 'import' : 'require'];
    const outcome = JSON.parse(
      run(process.execPath, ['--input-type=module', '-e', probe, mode, specifier], app),
    );
    return { target: path?.slice(2) ?? null, ...outcome };
  };
  return {
    specifier,
    entry,
    expected: 'jade',
    source: Object.keys(scripts).sort(),
    packed,
    esm: check('esm'),
    cjs: check('cjs'),
  };
}
