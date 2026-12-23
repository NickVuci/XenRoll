// XenRoll's own page on this computer: `npm start`, then open the address it prints. Reload the page to see a
// change. PORT=8001 npm start for another port.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain'};

/** One file of a built site as {type, body}, or null when it has no such file. */
export async function siteFile(folder, path) {
  const file = resolve(folder, '.' + decodeURIComponent(path.endsWith('/') ? path + 'index.html' : path));
  if (!file.startsWith(resolve(folder) + sep)) return null;
  try { return {type: (TYPES[extname(file)] ?? 'application/octet-stream') + '; charset=utf-8', body: await readFile(file)}; }
  catch { return null; }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const {SITE, buildSite} = await import('./build-site.mjs'), port = Number(process.env.PORT ?? 8000);
  const server = createServer(async (request, response) => {
    const {pathname} = new URL(request.url, 'http://localhost');
    try {
      if (pathname === '/') await buildSite();
      const file = await siteFile(SITE, pathname);
      response.writeHead(file ? 200 : 404, {'content-type': file?.type ?? 'text/plain', 'cache-control': 'no-store'});
      response.end(file?.body ?? 'Not found');
    } catch (error) {
      console.error(error.message);
      response.writeHead(500, {'content-type': 'text/plain; charset=utf-8'});
      response.end(error.message);
    }
  });
  server.listen(port, '127.0.0.1', () => console.log('XenRoll: http://localhost:' + port + '/'));
}
