#!/usr/bin/env node
// Helper for publishing web/site as static assets of a Cloudflare Worker, following
// https://developers.cloudflare.com/workers/static-assets/direct-upload/ .
//
//   node web/publish.mjs manifest
//       prints the manifest of the files a visitor needs: { "/path": { hash, size } }
//   node web/publish.mjs upload ACCOUNT_ID SESSION.json OUT.txt
//       SESSION.json is the answer of the assets-upload-session call ({ jwt, buckets }).
//       Uploads every bucket and writes the completion token to OUT.txt.
//
// The two calls that need the account's own authorization (starting the upload session with
// the manifest, and creating the Worker version from the completion token) are made
// elsewhere; this script only handles the files. Tests and build records are not published.
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = fileURLToPath(new URL('./site/', import.meta.url));
const SKIPPED = (name) => name.endsWith('.test.mjs') || name === 'mock-engine.js' || name === 'lab.wasm.sources';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
};

async function files() {
  const out = [];
  for (const name of (await readdir(SITE)).sort()) {
    if (SKIPPED(name)) continue;
    const type = TYPES[extname(name)];
    if (!type) throw new Error(`no content type known for ${name}`);
    const bytes = await readFile(join(SITE, name));
    const base64 = bytes.toString('base64');
    const hash = createHash('sha256').update(base64 + extname(name).slice(1)).digest('hex').slice(0, 32);
    out.push({ path: `/${name}`, hash, size: bytes.length, type, base64 });
  }
  return out;
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'manifest') {
  const manifest = {};
  for (const f of await files()) manifest[f.path] = { hash: f.hash, size: f.size };
  console.log(JSON.stringify(manifest));
} else if (command === 'upload') {
  const [account, sessionPath, outPath] = rest;
  if (!account || !sessionPath || !outPath) throw new Error('usage: upload ACCOUNT_ID SESSION.json OUT.txt');
  const session = JSON.parse(await readFile(sessionPath, 'utf8'));
  const byHash = new Map((await files()).map((f) => [f.hash, f]));
  let completion = session.buckets.length === 0 ? session.jwt : null;
  for (const [index, bucket] of session.buckets.entries()) {
    const form = new FormData();
    for (const hash of bucket) {
      const f = byHash.get(hash);
      if (!f) throw new Error(`the session asks for ${hash}, which is no file of the site`);
      form.append(hash, new Blob([f.base64], { type: f.type }), hash);
    }
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/assets/upload?base64=true`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.jwt}` },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    const answer = await response.json();
    if (!answer.success) throw new Error(`bucket ${index + 1}: HTTP ${response.status} ${JSON.stringify(answer.errors)}`);
    console.log(`bucket ${index + 1} of ${session.buckets.length}: ${bucket.length} files, HTTP ${response.status}`);
    if (answer.result?.jwt) completion = answer.result.jwt;
  }
  if (!completion) throw new Error('every bucket was uploaded but no completion token came back');
  await writeFile(outPath, completion, { mode: 0o600 });
  console.log('completion token written');
} else {
  throw new Error('usage: node web/publish.mjs manifest | upload ACCOUNT_ID SESSION.json OUT.txt');
}
