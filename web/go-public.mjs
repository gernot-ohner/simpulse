#!/usr/bin/env node
// Switches the page to the state for a public repository: the "Install" section, the
// "Install" and "Source" links, the guide links and the release status.
//
//   node web/go-public.mjs [DIRECTORY]          puts the parts of web/when-public into the page
//   node web/go-public.mjs --check [DIRECTORY]  prints "private" or "public"
//
// DIRECTORY is the site, web/site when it is left out. Running the switch twice changes
// nothing. Until it has run, no published file names the repository, so the parts are kept
// here and not in the page. docs/maintaining.md, "When the repository goes public", has the steps.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { releasePage } from './release.mjs';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

const args = process.argv.slice(2);
const check = args.includes('--check');
const [site = here('./site/')] = args.filter((arg) => arg !== '--check');
const page = join(site, 'index.html');
const before = await readFile(page, 'utf8');

const { after, mixed, missing } = await releasePage(before);

if (check) {
  if (mixed) {
    console.error(`mixed: run node web/go-public.mjs to finish the switch (${missing.join(', ')} missing or out of date)`);
    process.exitCode = 1;
  } else {
    console.log(!missing.length ? 'public' : 'private');
  }
} else if (after === before) {
  console.log('The page is already in its public state.');
} else {
  await writeFile(page, after);
  console.log(`Switched ${page} to its public state.`);
}
