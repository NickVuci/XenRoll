// XenRoll stands on XenCore alone, so any page can use it. And what a page may use is a list that only
// changes on purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import * as xenroll from '../src/index.mjs';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const imports = source => [...source.matchAll(/(?:^|[;\n])\s*(?:import|export)\b[^;'"]*?from\s*['"]([^'"]+)['"]|(?:^|[;\n])\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/g)].map(m => m[1] ?? m[2] ?? m[3]);

test('the roll uses XenCore and its own files, and nothing else', async () => {
  const files = (await readdir(new URL('../src/', import.meta.url))).filter(name => name !== 'xenroll.css');
  assert.ok(files.length > 8, 'the check found the roll');
  for (const file of files) {
    assert.match(file, /^[a-z-]+\.mjs$/, 'only modules and one stylesheet are installed');
    const source = await read('src/' + file), used = imports(source);
    for (const from of used) assert.match(from, /^(xencore(\/(music|rhythm|project))?|\.\/[a-z-]+\.mjs)$/, file + ' imports ' + from);
    assert.doesNotMatch(source, /getElementById|querySelector\(['"]#/, file + ' looks for something on the page. The page hands the roll what it needs.');
  }
});

test('installing it brings XenCore along from the app, and nothing of its own', async () => {
  const {dependencies, peerDependencies, files, exports} = JSON.parse(await read('package.json'));
  assert.equal(dependencies, undefined);
  assert.deepEqual(Object.keys(peerDependencies), ['xencore']);   // so an app and the roll share one copy
  assert.deepEqual(files, ['src']);
  for (const path of Object.values(exports)) await read(path);
});

test('the exports are the ones in api-surface.json', async () => {
  assert.deepEqual(Object.keys(xenroll).sort(), JSON.parse(await read('tests/api-surface.json')).exports);
});
