// The roll stands on XenCore alone, so any page can use it and it can move to a repository of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';

const folder = new URL('../', import.meta.url);
const imports = source => [...source.matchAll(/(?:^|[;\n])\s*(?:import|export)\b[^;'"]*?from\s*['"]([^'"]+)['"]|(?:^|[;\n])\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/g)].map(m => m[1] ?? m[2] ?? m[3]);

test('the roll uses XenCore and its own files, and nothing else', async () => {
  const files = (await readdir(folder)).filter(name => name.endsWith('.mjs'));
  assert.ok(files.length > 8, 'the check found the roll');
  for (const file of files) {
    const source = await readFile(new URL(file, folder), 'utf8'), used = imports(source);
    for (const from of used) assert.match(from, /^(xencore(\/(music|rhythm|project))?|\.\/[a-z-]+\.mjs)$/, file + ' imports ' + from);
    assert.doesNotMatch(source, /getElementById|querySelector\(['"]#/, file + ' looks for something on the page. The page hands the roll what it needs.');
  }
});
