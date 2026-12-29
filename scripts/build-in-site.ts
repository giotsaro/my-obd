// Puts the site's address and key into the app. Runs in the "iOS" workflow, where SITE_KEY is a repository secret.
import { writeFileSync } from 'node:fs';
import { checkSite, validKey } from '../src/upload';

const address = process.env.SITE_ADDRESS ?? 'https://my-obd.vercel.app';
const key = (process.env.SITE_KEY ?? '').trim();
// Never print the key.
const stop = (why: string) => {
  console.log(`::error title=SITE_KEY::${why}`);
  process.exit(1);
};

async function main() {
  if (!key) stop('The secret SITE_KEY is missing. Add it in Settings, Secrets and variables, Actions.');
  if (!validKey(key)) stop('SITE_KEY must be at least 16 Latin characters without spaces.');
  const problem = await checkSite({ address, key });
  if (problem === 'KEY') stop(`${address} does not accept this key. It must be the same as SITE_KEY in Vercel.`);
  if (problem) console.log(`::warning title=SITE_KEY::${address} did not answer as expected (${problem}), so the key is not checked.`);
  writeFileSync(
    new URL('../src/builtInSite.ts', import.meta.url),
    `import type { Site } from './upload';\n\nexport const BUILT_IN: Site | undefined = ${JSON.stringify({ address, key })};\n`,
  );
  console.log(problem ? 'Built in.' : 'Built in, and the site accepts the key.');
}

main();
