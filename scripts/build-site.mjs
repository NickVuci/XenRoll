// Builds XenRoll's public site in dist/pages/, which GitHub Pages serves at
// https://nickvuci.github.io/XenRoll/ once every test has passed on main:
//   index.html, page.css, page.mjs   a roll to try, from site/. It uses the library below, like any other page
//   lib/xenroll.browser.js           the roll, and all of the XenCore it was tested with, as one ES module for
//                                    pages without a build step
//   lib/xenroll.css                  how it looks
//   lib/version.json                 the release and commit it was built from, and the XenCore commit inside it
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url)), json = file => JSON.parse(readFileSync(resolve(root, file), 'utf8'));
export const SITE = resolve(root, 'dist/pages');

// A page needs XenCore to make the project that the roll shows, and both have to use the same copy of it.
const XENCORE = {math: 'xencore', music: 'xencore/music', rhythm: 'xencore/rhythm', transport: 'xencore/transport', project: 'xencore/project'};
const library = ["export * from './src/index.mjs';", ...Object.entries(XENCORE).map(([name, from]) => `export * as ${name} from '${from}';`)].join('\n');

/** The page at the top of the README, which the site shows too. */
export const wholePage = () => /```html\n([\s\S]*?)```/.exec(readFileSync(resolve(root, 'README.md'), 'utf8'))[1];

export async function buildSite() {
  const lib = resolve(SITE, 'lib'), bundle = resolve(lib, 'xenroll.browser.js');
  rmSync(SITE, {recursive: true, force: true});
  mkdirSync(lib, {recursive: true});
  cpSync(resolve(root, 'site'), SITE, {recursive: true});
  const page = readFileSync(resolve(SITE, 'index.html'), 'utf8'), html = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  writeFileSync(resolve(SITE, 'index.html'), page.replace('<code id="snippet"></code>', () => '<code>' + html(wholePage()) + '</code>'));
  copyFileSync(resolve(root, 'src/xenroll.css'), resolve(lib, 'xenroll.css'));
  copyFileSync(resolve(root, 'LICENSE'), resolve(SITE, 'LICENSE.txt'));
  writeFileSync(resolve(SITE, '.nojekyll'), '');
  await build({absWorkingDir: root, stdin: {contents: library, resolveDir: root, sourcefile: 'library.mjs'}, bundle: true, format: 'esm',
    platform: 'browser', target: ['es2022'], outfile: bundle, legalComments: 'inline', logLevel: 'warning'});

  // package.json may name a version tag; the lock file always has the commit that was installed.
  const xencore = /#([0-9a-f]{40})$/.exec(json('package-lock.json').packages['node_modules/xencore'].resolved)?.[1] ?? null;
  const version = {version: json('package.json').version, xenroll: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim(), xencore};
  writeFileSync(resolve(lib, 'version.json'), JSON.stringify(version, null, 2) + '\n');
  return version;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const version = await buildSite();
  // It must load, and offer exactly what an app gets from the packages, before it can be published.
  const built = await import(pathToFileURL(resolve(SITE, 'lib/xenroll.browser.js'))), names = module => Object.keys(module).sort().join();
  const {math, music, rhythm, transport, project, ...roll} = built, wrong = [];
  if (names(roll) !== names(await import('../src/index.mjs'))) wrong.push('xenroll');
  for (const [name, from] of Object.entries(XENCORE)) if (names(built[name]) !== names(await import(from))) wrong.push(from);
  if (wrong.length) throw new Error('The one-file library does not offer what these do: ' + wrong.join(', '));
  console.log('Built dist/pages', version);
}
