#!/usr/bin/env node
// Switches the site to the state for a public repository: the "Install" section, the
// "GitHub" link on both pages, the guide links and the release status.
//
//   node web/go-public.mjs [DIRECTORY]          puts the parts of web/when-public into the pages
//   node web/go-public.mjs --check [DIRECTORY]  prints "private" or "public"
//
// DIRECTORY is the site, web/site when it is left out. Running the switch twice changes
// nothing. Until it has run, no published file names the repository, so the parts are kept
// here and not in the pages. docs/maintaining.md, "When the repository goes public", has the steps.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { HOME_PARTS, LAB_PARTS, releasePage } from './release.mjs';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const PAGES = [
  ['index.html', HOME_PARTS],
  ['lab.html', LAB_PARTS],
];

const args = process.argv.slice(2);
const check = args.includes('--check');
const [site = here('./site/')] = args.filter((arg) => arg !== '--check');

const results = [];
for (const [file, parts] of PAGES) {
  const path = join(site, file);
  const before = await readFile(path, 'utf8');
  const rendered = await releasePage(before, parts);
  results.push({ file, path, before, parts, ...rendered });
}

const total = results.reduce((sum, r) => sum + r.parts.length, 0);
const missing = results.flatMap((r) => r.missing.map((name) => (r.file === 'index.html' ? name : `${r.file}:${name}`)));
const mixed = missing.length > 0 && missing.length < total;

if (check) {
  if (mixed) {
    console.error(`mixed: run node web/go-public.mjs to finish the switch (${missing.join(', ')} missing or out of date)`);
    process.exitCode = 1;
  } else {
    console.log(!missing.length ? 'public' : 'private');
  }
} else if (results.every((r) => r.after === r.before)) {
  console.log('The site is already in its public state.');
} else {
  const changed = [];
  for (const r of results) {
    if (r.after !== r.before) {
      await writeFile(r.path, r.after);
      changed.push(r.path);
    }
  }
  console.log(`Switched ${changed.join(', ')} to the public state.`);
}
