import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const rules = {
  omission: {
    title: 'Export target absent from archive',
    why: 'The loader reports the entry missing. The reviewed target exists in the checkout but is absent from the packed file list.',
    next: 'Check npm files and ignore rules. Put the target into the archive and import from a fresh installation.',
  },
  boundary: {
    title: 'Archive contains a private subpath',
    why: 'Node rejects the requested subpath at the exports boundary, even though the file is shipped.',
    next: 'Use a documented public specifier or deliberately export that subpath. Adding files alone cannot open the boundary.',
  },
  sibling: {
    title: 'A shipped entry imports an absent file',
    why: 'The entry is in the archive. A different, local module named by the loader exists in source but did not ship.',
    next: 'Follow the missing relative import from the entry. Include its runtime dependency and test the archive again.',
  },
  branch: {
    title: 'Only one loader branch works',
    why: 'One loader returns the promised marker and the other cannot resolve its target. A passing import alone cannot cover require, or vice versa.',
    next: 'Check the conditional exports map against the included paths. Exercise both entry points separately.',
  },
  drift: {
    title: 'Module loads with the wrong behavior',
    why: 'Both loaders resolve but at least one returns a marker different from the stated contract. Resolution does not demonstrate semantic parity.',
    next: 'Compare the selected entry with the intended build. Regenerate stale output if needed and retest the exported value.',
  },
  matched: {
    title: 'Both probes meet this narrow contract',
    why: 'Both loaders return the expected marker from the installed archive. The declared entry is present.',
    next: 'Keep these as smoke tests. Other methods, environments and versions remain untested.',
  },
  unknown: {
    title: 'Insufficient or contradictory evidence',
    why: 'The available observations do not justify a single supported diagnosis.',
    next: 'Obtain a manifest and both consumer results from the same artifact. Record exact paths without inferring a cause.',
  },
};

const validPath = (x) =>
  typeof x === 'string' &&
  x.length > 0 &&
  !/^[A-Za-z]:|[\x00-\x1f]/.test(x) &&
  !x.includes('\\') &&
  !x.split('/').some((p) => ['', '.', '..'].includes(p));
const pathList = (x) => Array.isArray(x) && x.every(validPath);
const missing = (x) => ['ERR_MODULE_NOT_FOUND', 'MODULE_NOT_FOUND'].includes(x.code);

const has = (p, key) => Object.hasOwn(p, key);
function validProbe(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
  if (p.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
    return p.target === null && !has(p, 'value') && !has(p, 'missing') && !has(p, 'importer');
  }
  if (!validPath(p.target)) return false;
  if (p.code === 'OK')
    return typeof p.value === 'string' && !has(p, 'missing') && !has(p, 'importer');
  return (
    missing(p) &&
    !has(p, 'value') &&
    validPath(p.missing) &&
    (!has(p, 'importer') || validPath(p.importer))
  );
}

export function classify(obs) {
  if (
    !obs ||
    typeof obs.specifier !== 'string' ||
    !obs.specifier ||
    !pathList(obs.packed) ||
    !pathList(obs.source) ||
    !validPath(obs.entry) ||
    !obs.source.includes(obs.entry) ||
    typeof obs.expected !== 'string' ||
    !obs.expected ||
    ![obs.esm, obs.cjs].every(validProbe)
  )
    return 'unknown';
  const { packed, source, entry, expected, esm, cjs } = obs;
  const probes = [esm, cjs];
  const present = packed.includes(entry);
  if (
    present &&
    obs.specifier.endsWith('/' + entry) &&
    probes.every((p) => p.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED')
  )
    return 'boundary';
  if (!probes.every((p) => source.includes(p.target)) || !probes.some((p) => p.target === entry))
    return 'unknown';
  const loads = (p) => p.code === 'OK' && packed.includes(p.target);
  const absent = (p) => missing(p) && source.includes(p.missing) && !packed.includes(p.missing);
  const targetMissing = (p) => absent(p) && p.missing === p.target && !has(p, 'importer');
  if (probes.every(loads)) return probes.every((p) => p.value === expected) ? 'matched' : 'drift';
  if (probes.some((p) => loads(p) && p.value === expected) && probes.some(targetMissing))
    return 'branch';
  if (probes.every(targetMissing) && esm.target === cjs.target) return 'omission';
  if (
    present &&
    esm.missing === cjs.missing &&
    probes.every((p) => absent(p) && p.target === entry && p.importer === entry)
  )
    return 'sibling';
  return 'unknown';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) {
    console.error('Usage: node diagnose.mjs observation.json');
    process.exitCode = 2;
  } else {
    const result = classify(JSON.parse(readFileSync(process.argv[2], 'utf8')));
    console.log(
      JSON.stringify({ result, ...rules[result], receipt: 'proof/' + result + '.json' }, null, 2),
    );
  }
}
