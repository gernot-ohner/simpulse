#!/usr/bin/env node
// Switches the page to the state for a public repository: the "Install" section, the
// "Install" and "Source" links, and a status that no longer says there is nothing to install.
//
//   node web/go-public.mjs [DIRECTORY]          puts the parts of web/when-public into the page
//   node web/go-public.mjs --check [DIRECTORY]  prints "private" or "public"
//
// DIRECTORY is the site, web/site when it is left out. Running the switch twice changes
// nothing. Until it has run, no published file names the repository, so the parts are kept
// here and not in the page. README.md, "When the repository goes public", has the steps.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PARTS = ['links', 'status', 'install'];
const here = (path) => fileURLToPath(new URL(path, import.meta.url));

const args = process.argv.slice(2);
const check = args.includes('--check');
const [site = here('./site/')] = args.filter((arg) => arg !== '--check');
const page = join(site, 'index.html');
const before = await readFile(page, 'utf8');

let after = before;
const switched = [];
for (const name of PARTS) {
  const part = await readFile(here(`./when-public/${name}.html`), 'utf8');
  const place = new RegExp(`(<!-- part: ${name} -->\\n)([^]*?)([ ]*<!-- end of part -->)`);
  const found = place.exec(before);
  if (!found) throw new Error(`${page} has no place for the part "${name}"`);
  switched.push(found[2] === part);
  after = after.replace(place, (_all, start, _old, end) => start + part + end);
}

if (check) {
  if (new Set(switched).size > 1) {
    console.error(`mixed: run node web/go-public.mjs to finish the switch (${PARTS.filter((_, i) => !switched[i]).join(', ')} missing or out of date)`);
    process.exitCode = 1;
  } else {
    console.log(switched[0] ? 'public' : 'private');
  }
} else if (after === before) {
  console.log('The page is already in its public state.');
} else {
  await writeFile(page, after);
  console.log(`Switched ${page} to its public state.`);
}
