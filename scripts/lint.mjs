import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const directories = ['bin', 'scripts', 'src', 'test', 'test-browser'];

for (const directory of directories) {
  const entries = readdirSync(path.join(root, directory), {recursive: true, withFileTypes: true});
  for (const entry of entries) {
    if (!entry.isFile() || !/\.(?:js|mjs|cjs)$/.test(entry.name)) continue;
    const file = path.join(entry.parentPath, entry.name);
    const result = spawnSync(process.execPath, ['--check', file], {stdio: 'inherit'});
    if (result.error) throw result.error;
    if (result.status !== 0) process.exitCode = 1;
  }
}
