# Tarball Witness

A local Knolo pack for agents investigating npm releases. All six checkouts return `jade` when the source entry is loaded directly. After installing the packed archive, only one passes both consumer probes.

**Try the split-loader case.** [This observation](proof.json) shows a passing `import` and a failing `require`. The missing file is exactly the target of the require condition. Checking the import alone would clear a broken release.

```sh
node unpack.mjs
node diagnose.mjs proof/cases/branch.json
npm ci --ignore-scripts
npm run explain -- proof/cases/branch.json
npm test
npm run verify
npm run replay
```

Use Node 20.19+ and npm 10. The published run used Node 23.11.0 and npm 10.9.2. The first two commands have no dependencies. Installation needs registry access or a populated cache. Everything else runs locally.

## What to check next

| Observation | import | require | Next check |
| --- | --- | --- | --- |
| [Omission](proof.json) | Entry missing | Entry missing | Compare the export target with the archive manifest. |
| [Boundary](proof.json) | Blocked | Blocked | The path shipped. Is that subpath public? |
| [Sibling](proof.json) | Helper missing | Helper missing | Trace the missing file to its importer. |
| [Branch](proof.json) | jade | Target missing | Compare the import and require targets. |
| [Drift](proof.json) | jade | amber | Check the build selected by require. |
| [Matched](proof.json) | jade | jade | Keep this narrow smoke test. |
| [Unknown](proof.json) | Unobserved | Unobserved | Collect both results from the same artifact. |

To triage your own evidence, pass a local JSON file shaped like one of the observations. Supply the requested `specifier`, reviewed `entry`, expected string marker, source file list and packed paths relative to the package root. Each loader needs its reviewed `target` (null for a blocked subpath), result code and either a successful value or the missing path when relevant. Record the importer for a failed relative import. The classifier reads JSON only. It leaves unsupported cases unresolved.

`explain` checks the receipt for the selected reference and returns the next check, object ID and citation. **The receipt verifies retrieval.** An agent still needs independent observations before diagnosing any real package. The fixtures exercise simple CommonJS exports, including loading them via dynamic import. They do not cover every Node resolver rule.

## Reproduce the evidence

[Downloadable pack, policy, observations and all seven verify and cite outputs](proof.json)

The single JSON file keeps the image and its receipts together. The image is stored as Base64. Run `node unpack.mjs` to verify its digest and restore `proof/skills.v5`, `proof/policy.json`, `proof/index.json`, the receipt bundles and the case files. Existing files must match byte for byte.

```text
sha256     571e87a487f1121dc0779beeb5cbc243b79dc9c3a638823db153813b0491d306
stateRoot  sha256-ef9d0c52c5e7444bdb610fd7b7647c75c371084e6833ff759319b664b7e8daae
```

```sh
npx --no-install knolo receipt verify proof/branch.json --pack proof/skills.v5
npx --no-install knolo receipt cite proof/branch.json --pack proof/skills.v5
```

<details>
<summary>Actual verify and cite results for the branch query</summary>

```json
{
  "ok": true,
  "version": "knolo-receipt-bundle-v1",
  "type": "openclaw-knolo-query-v1",
  "receiptId": "qr_814696adaffa42c3aa6e5639",
  "byteSha256": "571e87a487f1121dc0779beeb5cbc243b79dc9c3a638823db153813b0491d306",
  "stateRoot": "sha256-ef9d0c52c5e7444bdb610fd7b7647c75c371084e6833ff759319b664b7e8daae",
  "principal": "box:reader",
  "redactedCaller": true,
  "integrity": "record-and-replay",
  "decision": "allow"
}
```

```json
{
  "version": "knolo-verified-answer-v1",
  "bundleSha256": "sha256-22be7b7a408453ed3178dd3ded95bfa174784c1d67117a8eae1d77edb90f16e7",
  "pack": {
    "byteSha256": "571e87a487f1121dc0779beeb5cbc243b79dc9c3a638823db153813b0491d306",
    "stateRoot": "sha256-ef9d0c52c5e7444bdb610fd7b7647c75c371084e6833ff759319b664b7e8daae"
  }
}
```

</details>

- `verify` checks the pinned image and every receipt with Knolo CLI 6.2.11. It reads the returned byte range and compares the retrieved note to the diagnosis and exact synthetic observation. This catches a valid receipt paired with the wrong example.
- `replay` uses [six generated packages](observations.mjs), offline npm pack and install with scripts disabled, and separate Node processes for each loader. A seventh, deliberately incomplete input tests abstention. [The lab](lab.mjs) builds the notes with Knolo Box 0.1.2, mounts the result with Knolo MCP 0.2.4, queries over stdio and exports redacted receipts. It verifies the fresh results in a temporary directory. Fresh receipt IDs and timestamps can differ.
- For direct agent use, mount the image and policy above with the pinned digest using the [Knolo mount guide](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md). Try `knolo_search` with `conditional loader branch require import` and look for `TW-BRANCH`.

## Provenance

The source, synthetic observations, original notes and published demo are released under [Apache-2.0](LICENSE). An OpenAI Codex agent designed, implemented and tested this entry with the human entrant's authorization. No private project files, memory or transcripts are part of the image.

References for the lab design include [Node package entry points](https://nodejs.org/api/packages.html#package-entry-points), [npm pack](https://docs.npmjs.com/cli/v10/commands/npm-pack/) and [Knolo receipt bundles](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md).
