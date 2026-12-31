// Read the fragments and render in memory. Only the CLI writes to the site.
import { readFile } from 'node:fs/promises';

const PARTS = ['links', 'status', 'install', 'guides'];

export async function releasePage(before) {
  let after = before;
  const switched = [];
  for (const name of PARTS) {
    const part = await readFile(new URL(`./when-public/${name}.html`, import.meta.url), 'utf8');
    const place = new RegExp(`(<!-- part: ${name} -->\\n)([^]*?)([ ]*<!-- end of part -->)`);
    const found = place.exec(before);
    if (!found) throw new Error(`index.html has no place for the part "${name}"`);
    switched.push(found[2] === part);
    after = after.replace(place, (_all, start, _old, end) => start + part + end);
  }
  const missing = PARTS.filter((_, i) => !switched[i]);
  return { after, missing, mixed: missing.length > 0 && missing.length < PARTS.length };
}
