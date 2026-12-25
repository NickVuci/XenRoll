// XenRoll with a real browser and a real pointer: on an empty page, where XenCore is all it has; from the
// library that is published; and on its own page.
//
//   npm run test:browser                                  in Chromium
//   XEN_BROWSERS=chromium,firefox,webkit npm run test:browser
//   npm run test:browser -- lanes                         only the checks with this in their name
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {SITE, buildSite, wholePage} from '../scripts/build-site.mjs';
import {siteFile} from '../scripts/serve.mjs';

const playwright = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const root = fileURLToPath(new URL('../', import.meta.url)), only = process.argv[2], text = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
const [kit] = await Promise.all([build({absWorkingDir: root, entryPoints: ['tests/page.mjs'], bundle: true, format: 'iife', target: ['es2022'], write: false, metafile: true, legalComments: 'none'}), buildSite()]);
const files = {
  '/': ['text/html', '<!doctype html><title>Empty</title><link rel=stylesheet href=/xenroll.css><style>body{margin:0;font:14px sans-serif}#roll,#second{width:900px;height:500px}#second{height:300px}</style><div id=roll></div><div id=second></div><script src=/kit.js></script>'],
  '/kit.js': ['text/javascript', kit.outputFiles[0].text],
  '/xenroll.css': ['text/css', await text('src/xenroll.css')],
  '/readme/': ['text/html', wholePage()],
};
const server = createServer(async (request, response) => {
  const found = files[request.url], site = request.url.startsWith('/site/') ? await siteFile(SITE, request.url.slice(5)) : null;
  response.writeHead(found || site ? 200 : 404, {'content-type': found ? found[0] + '; charset=utf-8' : site?.type ?? 'text/plain'});
  response.end(found?.[1] ?? site?.body ?? '');
});
await new Promise(ready => server.listen(0, '127.0.0.1', ready));
const url = 'http://127.0.0.1:' + server.address().port;

// Nothing is fetched from outside. The published library is the one just built, and the sound that XenRoll's own
// page asks XenSound for is written down instead of played.
const SILENT = `export function createXenAudioEngine() {
  const heard = window.heard = [], now = () => performance.now() / 1000, voice = v => { heard.push(v); return {retuneHz(hz) { v.last = hz; }, release() { v.done = true; }}; };
  let running = false;
  return {getStatus: () => ({state: running ? 'running' : 'suspended', clockRevision: 1}), async prepare() { running = true; }, currentTime: now, audibleTime: now,
    groupRevision: () => 1, cancelGroup() {}, startVoiceHz: (hz, options) => voice({hz, ...options}), scheduleFrequencyVoices: list => list.map(voice)};
}`;
async function outside(context) {
  await context.route(address => address.origin !== url, async route => {
    const address = route.request().url(), ours = 'https://nickvuci.github.io/XenRoll/', headers = {'access-control-allow-origin': '*'};
    const file = address.startsWith(ours) ? await siteFile(SITE, '/' + address.slice(ours.length)) : null;
    if (file) return route.fulfill({headers, contentType: file.type, body: file.body});
    if (address === 'https://nickvuci.github.io/XenSound/lib/xensound.browser.js') return route.fulfill({headers, contentType: 'text/javascript', body: SILENT});
    if (address.startsWith('https://fonts.googleapis.com/')) return route.fulfill({contentType: 'text/css', body: ''});
    return route.abort();
  });
}

const near = (actual, expected, within, what) => assert.ok(Math.abs(actual - expected) <= within, what + ': ' + actual + ', expected ' + expected + ' ± ' + within);
// Pitches are cents above 1 Hz. An empty roll shows 110 Hz (8138) to 880 Hz (11738).

// ---- Checks ----------------------------------------------------------------------------------------------
const checks = {
  async 'the empty page has only XenCore and the roll'() {
    for (const file of Object.keys(kit.metafile.inputs)) assert.match(file, /^(src\/|tests\/page\.mjs$|node_modules\/xencore\/)/, 'also loaded: ' + file);
  },

  async 'the roll offers what api-surface.json lists'({run}) {
    const listed = JSON.parse(await text('tests/api-surface.json')), seen = await run(() => {
      make(); let events = '';
      try { roll.on('nothing', () => {}); } catch (error) { events = error.message; }
      return {roll: Object.keys(roll).sort(), events: events.replace(/^.*It has: |\.$/g, '').split(', ').sort()};
    });
    assert.deepEqual(seen, {roll: listed.roll, events: listed.events});
  },

  async 'an empty roll is drawn, named and ready for the keyboard'({page, run}) {
    const seen = await run(() => {
      make();
      const {element} = roll, texts = kind => [...element.querySelectorAll('[data-axis-tick=' + kind + ']')].map(n => n.textContent);
      return {role: element.getAttribute('role'), label: element.getAttribute('aria-label'), tab: element.tabIndex, times: texts('time'), pitches: texts('pitch'),
        heading: element.querySelector('[data-axis-title]').textContent, notes: element.querySelectorAll('[data-event-id]').length, playheads: element.querySelectorAll('.playhead').length, view: roll.view, guides: element.querySelectorAll('.tonal-guide,.rhythm-guide').length};
    });
    assert.deepEqual({role: seen.role, label: seen.label, tab: seen.tab, heading: seen.heading, notes: seen.notes, playheads: seen.playheads, guides: seen.guides},
      {role: 'application', label: 'Piano roll', tab: 0, heading: 'Hz', notes: 0, playheads: 1, guides: 0});
    assert.deepEqual(seen.times, ['1 s', '2 s', '3 s', '4 s', '5 s', '6 s', '7 s']);
    assert.ok(seen.pitches.length >= 4 && seen.pitches.every(t => Number(t) > 110 && Number(t) < 881));
    assert.deepEqual([seen.view.start, seen.view.span, seen.view.range], [0, 8, 3600]);
  },

  async 'dragging draws a note exactly where the pointer went, as one edit'({run, drag, spots}) {
    await run(() => { make(); });
    const [from, to] = await spots([1, 9300], [3, 9700]);
    await drag(from, to);
    const {event, said, steps, line, selection} = await run(() => {
      const [event] = events(), path = roll.element.querySelector('[data-event-id]').getBoundingClientRect(), box = roll.element.getBoundingClientRect(), selection = [...roll.selection];
      return {event, selection, said: log.map(l => l.slice(0, 2).join(' ')).filter(l => !l.startsWith('timeline')), steps: steps(), line: [path.left - box.left, path.right - box.left]};
    });
    near(event.start, from.time, 1e-9, 'start'); near(event.start + event.duration, to.time, 1e-9, 'end'); near(event.pitchCurve[0].pitch, from.pitch, 1e-6, 'pitch keeps to where the drag began');
    assert.equal(event.pitchCurve.length, 1);
    assert.deepEqual(said, ['editstart ', 'edit draw', 'notice Event added.']);
    assert.equal(steps, 1);
    assert.deepEqual(selection, [event.id]);
    near(line[0], from.x, 2.6, 'drawn from'); near(line[1], to.x, 2.6, 'drawn to');
  },

  async 'a note can be drawn to the left, and a click draws the shortest one'({run, drag, click, spots}) {
    await run(() => { make({settings: {newNotes: 'beats'}}); });   // there is no tempo yet, so this can only mean seconds
    const [right, left, dot] = await spots([4, 9300], [2, 9300], [6, 9800]);
    await drag(right, left); await click(dot);
    const [a, b] = await run(() => events());
    near(a.start, left.time, 1e-9, 'start'); near(a.start + a.duration, right.time, 1e-9, 'end');
    near(b.start, dot.time, 1e-9, 'click'); near(b.duration, .025, 1e-9, 'shortest');
  },

  async 'a curve follows the pointer, and never goes back in time'({page, run, spots}) {
    await run(() => { make(); roll.setTool('curve'); });
    const path = await spots([1, 8800], [1.5, 9300], [2, 10100], [1.7, 11300], [2.5, 9600], [3, 9200]);
    await page.mouse.move(path[0].x, path[0].y); await page.mouse.down();
    for (const p of path.slice(1)) await page.mouse.move(p.x, p.y);
    const drafts = await run(() => roll.element.querySelectorAll('.draft').length);
    await page.mouse.up();
    const [curve] = await run(() => events());
    assert.equal(drafts, 1, 'shown while it is drawn');
    const kept = path.filter((_, i) => i !== 3);
    assert.equal(curve.pitchCurve.length, kept.length);
    kept.forEach((p, i) => { near(curve.start + curve.pitchCurve[i].offsetSeconds, p.time, 1e-9, 'time ' + i); near(curve.pitchCurve[i].pitch, p.pitch, 1e-6, 'pitch ' + i); });
  },

  async 'moving a note keeps its length and shape, and one direction leaves the other exact'({run, drag, spots}) {
    await run(() => { make({notes: [['a', 1.23456789, 1.1, [[0, 8843.21], [.5, 9200], [1.1, 9000.5]]], ['b', 5, 1, 9300]]}); roll.setTool('select'); });
    const [grab] = await spots([1.7, 9200]);
    await drag(grab, {x: grab.x + 100, y: grab.y - 40});
    const moved = await run(() => ({a: note('a'), b: note('b'), per: [roll.view.span * roll.geometry().pixel.x / roll.geometry().plot.width, roll.view.range * roll.geometry().pixel.y / roll.geometry().plot.height], steps: steps()}));
    near(moved.a.start, 1.23456789 + 100 * moved.per[0], 1e-9, 'time'); near(moved.a.pitchCurve[0].pitch, 8843.21 + 40 * moved.per[1], 1e-6, 'pitch');
    near(moved.a.duration, 1.1, 1e-12, 'length'); near(moved.a.pitchCurve[1].pitch - moved.a.pitchCurve[0].pitch, 9200 - 8843.21, 1e-6, 'shape');
    assert.equal(moved.b.start, 5); assert.equal(moved.steps, 1);
    await run(() => roll.undo());
    await drag(grab, {x: grab.x + 60, y: grab.y});
    let a = await run(() => note('a')); assert.deepEqual(a.pitchCurve.map(p => p.pitch), [8843.21, 9200, 9000.5]); assert.notEqual(a.start, 1.23456789);
    await run(() => roll.undo());
    await drag(grab, {x: grab.x, y: grab.y - 60});
    a = await run(() => note('a')); assert.equal(a.start, 1.23456789); assert.notEqual(a.pitchCurve[0].pitch, 8843.21);
  },

  async 'the hand adds, chooses, moves, draws and resizes with a finger, a step or a line at a time'({run}) {
    // 31 steps to the octave over 7 octaves, half beats at 100 bpm: 2 and 11 pixels apart, far too close to hit.
    await run(() => {
      const context = project.proposeTonalContext(null, {kind: 'create', spec: {kind: 'equal', referenceId: 'edo', period: '2/1', divisions: '31', newRoot: true, rootId: 'root', rootHz: 220, mode: '', transpose: '1/1'}}).context;
      const at = n => hzToPitch(220) + n * 1200 / 31;
      make({notes: [['a', 2.4, 1.2, at(0)], ['b', 6, 1.2, at(5)]], music: {tempo: 100, context}});
      session.configure({snapSource: 'tonal', pitchTargets: context.collection.references[0].members.map(m => ({referenceId: 'edo', memberId: m.id}))});
      roll.setView({start: 0, span: 20, low: 6000, range: 8400}, {explicit: true}); roll.setTool('hand');
      window.drag = async (from, dx, dy) => {   // and what it says on the way
        let said = ''; finger(1, 'down', from.x, from.y); await frame();
        for (let i = 1; i <= 8; i++) { finger(1, 'move', from.x + dx * i / 8, from.y + dy * i / 8); if (i > 5) await frame(); }   // at once: a finger that rests first carries the note
        const box = document.querySelector('.xenroll-tip'); if (!box.hidden) said = box.innerText.trim();
        finger(1, 'up', from.x + dx, from.y + dy); await frame(); return said;
      };
      window.tap = async p => { finger(1, 'down', p.x, p.y); await frame(); finger(1, 'up', p.x, p.y); await frame(); };
      window.at = at;
    });
    const pitch = n => run(n => at(n), n), first = id => run(id => note(id).pitchCurve[0].pitch, id);
    const seen = await run(async () => {
      const out = {}, a = () => spot(note('a').start + .5, note('a').pitchCurve[0].pitch);
      out.up = await drag(a(), 9, -15); out.afterUp = note('a'); out.steps = steps();
      out.down = await drag(a(), 0, 15); out.afterDown = note('a').pitchCurve[0].pitch;
      out.back = await drag(a(), 0, -4); out.still = steps();   // too short to be a drag: a tap
      out.chosen = [...roll.selection]; out.grips = roll.element.querySelectorAll('[data-grip]').length;
      await tap(spot(12, at(-20))); out.letGo = roll.selection.size; out.count = events().length;
      await tap(spot(12, at(-20))); out.added = note([...roll.selection][0]); out.addedChosen = [...roll.selection];
      await tap(spot(15, at(-30))); out.next = events().length;
      return out;
    });
    assert.equal(seen.up, 'Up 1 step'); near(seen.afterUp.pitchCurve[0].pitch, await pitch(1), 1e-6, 'one step'); assert.equal(seen.afterUp.start, 2.4, 'the drag kept to one direction');
    assert.equal(seen.steps, 1); assert.equal(seen.down, 'Down 1 step'); near(seen.afterDown, await pitch(0), 1e-6, 'and back');
    assert.equal(seen.still, 2); assert.deepEqual(seen.chosen, ['a']); assert.equal(seen.grips, 2);
    assert.equal(seen.letGo, 0); assert.equal(seen.count, 2, 'the tap that lets go adds nothing');
    near(seen.added.duration, .6, 1e-9, 'a beat'); near(seen.added.pitchCurve[0].pitch, await pitch(-20), 1e-6, 'on a step'); assert.deepEqual(seen.addedChosen, [seen.added.id]);
    assert.equal(seen.next, 4, 'right after adding one, the next tap adds another');
    assert.ok(await first('b'));
  },

  async 'the hand follows the rhythm, takes several notes, and has buttons for the same edits'({run}) {
    await run(() => {
      make({notes: [['a', 2.4, 1.2, 9000], ['b', 6, 1.2, 9400]], music: {tempo: 100, grids: [{id: 'main', grid: project.presetGrid('4/4', '2')}]}});
      session.configure({rhythmTargets: 'all'});
      roll.setView({start: 0, span: 20, low: 6000, range: 8400}, {explicit: true}); roll.setTool('hand');
      window.drag = async (from, dx, dy) => {
        finger(1, 'down', from.x, from.y); await frame();
        for (let i = 1; i <= 8; i++) { finger(1, 'move', from.x + dx * i / 8, from.y + dy * i / 8); if (i > 5) await frame(); }   // at once: a finger that rests first carries the note
        const said = document.querySelector('.xenroll-tip').innerText.trim(); finger(1, 'up', from.x + dx, from.y + dy); await frame(); return said;
      };
      window.tap = async p => { finger(1, 'down', p.x, p.y); await frame(); finger(1, 'up', p.x, p.y); await frame(); };
      window.on = id => spot(note(id).start + .5, note(id).pitchCurve[0].pitch);
      window.grip = side => { const r = roll.element.querySelector('[data-grip=' + side + '] .grip-knob').getBoundingClientRect(); return {x: r.x + r.width / 2, y: r.y + r.height / 2}; };
    });
    const seen = await run(async () => {
      const out = {};
      if (session.snapshot().settings.rhythmTargets.length === 0) throw Error('nothing to snap to');
      out.later = await drag(on('a'), 54, 12); out.a = note('a');
      await tap(on('a')); out.longer = await drag(grip('right'), 54, 5); out.long = note('a');
      out.earlier = await drag(grip('left'), -27, 0); out.left = note('a'); out.steps = steps();
      const before = events().length; out.drawn = await drag(spot(12.05, 7000), 34, 0); out.new = events().find(e => e.start > 11); out.grown = events().length - before;
      await tap(spot(10, 11500)); await tap(on('a')); await tap(on('b')); out.one = [...roll.selection];
      roll.several = true; await tap(on('a')); out.two = [...roll.selection].sort();
      const was = [note('a'), note('b')].map(n => [n.start, n.pitchCurve[0].pitch]);
      roll.nudge({lines: 2, octaves: 1}); out.moved = [note('a'), note('b')].map((n, i) => [n.start - was[i][0], n.pitchCurve[0].pitch - was[i][1]]);
      const ends = [note('a'), note('b')].map(n => n.duration); roll.stretch(1); roll.stretch(1); roll.stretch(-1); out.stretched = [note('a'), note('b')].map((n, i) => n.duration - ends[i]);
      roll.select([]); out.off = roll.several; out.none = roll.nudge({steps: 1});
      // A second finger pinches instead, and changes no note.
      const count = steps(), span = roll.view.span; finger(1, 'down', 300, 200); await frame(); finger(2, 'down', 400, 200); finger(1, 'move', 250, 200); finger(2, 'move', 450, 200); finger(1, 'up', 250, 200); finger(2, 'up', 450, 200); await frame();
      out.pinched = roll.view.span < span && steps() === count; out.log = log.filter(l => l[2] === true && l[0] === 'notice');
      return out;
    });
    assert.equal(seen.later, '1 beat later'); near(seen.a.start, 3, 1e-9, 'a beat later'); assert.equal(seen.a.pitchCurve[0].pitch, 9000);
    assert.equal(seen.longer, '1 beat longer'); near(seen.long.duration, 1.8, 1e-9, 'longer'); near(seen.long.start, 3, 1e-9, 'the start stays');
    assert.equal(seen.earlier, '½ beat longer'); near(seen.left.start, 2.7, 1e-9, 'from the left'); near(seen.left.start + seen.left.duration, 4.8, 1e-9, 'the end stays'); assert.equal(seen.steps, 3);
    assert.equal(seen.grown, 1); near(seen.new.start, 12, 1e-9, 'drawn from a line'); assert.match(seen.drawn, /beats?$/);
    assert.deepEqual(seen.one, ['b']); assert.deepEqual(seen.two, ['a', 'b']);
    for (const [time, cents] of seen.moved) { near(time, .6, 1e-9, 'two lines'); near(cents, 1200, 1e-6, 'an octave'); }
    for (const more of seen.stretched) near(more, .3, 1e-9, 'one line longer');
    assert.equal(seen.off, false); assert.equal(seen.none, false); assert.ok(seen.pinched); assert.deepEqual(seen.log, []);
  },

  async 'at the edge of the drawing, a grip of the hand tool lies beside the note, not on it, and still works'({run}) {
    await run(() => {
      make({notes: [['a', 9.4, .5, 9300], ['b', 9.4, .5, 9010], ['c', 4, .5, 9300]]}); roll.setView({start: 0, span: 10, low: 9000, range: 600}, {explicit: true}); roll.setTool('hand');
      window.knobs = id => { roll.select([id]); const n = roll.element.querySelector('[data-event-id="' + id + '"]').getBoundingClientRect(); return [...roll.element.querySelectorAll('.grip-knob')].map(k => { const r = k.getBoundingClientRect(), y = r.y + r.height / 2; return {side: k.parentNode.dataset.grip, x: r.x + r.width / 2, y, off: y - (n.y + n.height / 2), over: r.right > n.left + 1 && r.left < n.right - 1 && r.bottom > n.top && r.top < n.bottom}; }); };
    });
    const seen = await run(async () => {
      const out = {a: knobs('a'), b: knobs('b'), c: knobs('c')}, right = knobs('a')[1];
      finger(1, 'down', right.x, right.y); await frame(); for (let i = 1; i <= 8; i++) { finger(1, 'move', right.x - i * 2, right.y); await frame(); } finger(1, 'up', right.x - 16, right.y); await frame();
      out.shorter = note('a').duration; return out;
    });
    for (const id of ['a', 'b', 'c']) { assert.equal(seen[id].length, 2); for (const k of seen[id]) assert.equal(k.over, false, id + ' ' + JSON.stringify(k)); }
    assert.ok(Math.abs(seen.c[0].off) < 1 && Math.abs(seen.c[1].off) < 1, 'beside its ends when there is room');
    assert.ok(seen.a[1].off > 20, 'below'); assert.ok(seen.b[1].off < -20, 'above at the bottom'); assert.ok(seen.shorter < .5);
  },

  async 'a finger that rests carries a note right under it, and the page hears where it is'({run}) {
    await run(() => {
      const context = project.proposeTonalContext(null, {kind: 'create', spec: {kind: 'equal', referenceId: 'edo', period: '2/1', divisions: '31', newRoot: true, rootId: 'root', rootHz: 220, mode: '', transpose: '1/1'}}).context;
      window.at = n => hzToPitch(220) + n * 1200 / 31;
      make({notes: [['a', 2.4, 1.2, at(0)], ['b', 6, 1.2, at(5)]], music: {tempo: 100, context, grids: [{id: 'main', grid: project.presetGrid('4/4', '2')}]}});
      session.configure({snapSource: 'tonal', rhythmTargets: 'all', pitchTargets: context.collection.references[0].members.map(m => ({referenceId: 'edo', memberId: m.id}))});
      roll.setView({start: 0, span: 20, low: 6000, range: 8400}, {explicit: true}); roll.setTool('hand');
      window.rest = ms => new Promise(done => setTimeout(done, ms));
      window.told = []; roll.on('carry', c => told.push(c));
      // Where the note is drawn, against where the finger is.
      window.middle = () => { const r = (roll.element.querySelector('.draft') ?? roll.element.querySelector('[data-event-id=a]')).getBoundingClientRect(); return {x: r.x, y: r.y + r.height / 2}; };
      window.carry = async (from, path, up = path.at(-1)) => {
        finger(1, 'down', from.x, from.y); await rest(260); const m = middle(), off = {x: m.x - from.x, y: m.y - from.y}; let far = {x: 0, y: 0}, x = from.x, y = from.y;
        for (const [dx, dy] of path) for (let i = 1, sx = x, sy = y; i <= 12; i++) {
          x = sx + (from.x + dx - sx) * i / 12; y = sy + (from.y + dy - sy) * i / 12; finger(1, 'move', x, y); await frame(); await frame();
          const n = middle(); far = {x: Math.max(far.x, Math.abs(n.x - x - off.x)), y: Math.max(far.y, Math.abs(n.y - y - off.y))};
        }
        await rest(200); if (up !== path.at(-1)) { finger(1, 'move', from.x + up[0], from.y + up[1]); await frame(); }
        finger(1, 'up', from.x + up[0], from.y + up[1]); await frame(); return far;
      };
    });
    const pitch = n => run(n => at(n), n);
    const seen = await run(async () => {
      const out = {}, unit = () => ({x: roll.geometry().plot.width / roll.geometry().pixel.x / 20, y: roll.geometry().plot.height / roll.geometry().pixel.y / 8400}), px = unit(), step = 1200 / 31 * px.y, line = .3 * px.x, a = () => spot(note('a').start + .5, note('a').pitchCurve[0].pitch);
      out.step = step; out.line = line;
      out.far = await carry(a(), [[0, -step * 40], [line * 6, step * 20], [line * 4, -step * 7]]); out.a = note('a'); out.b = note('b'); out.steps = steps(); out.chosen = [...roll.selection];
      out.phases = [...new Set(told.map(c => c.phase))]; out.isNew = told.some(c => c.isNew); const last = told.at(-1); out.last = {start: last.note.start, pitch: last.note.pitchCurve[0].pitch}; out.between = Math.max(...told.map(c => Math.abs(c.between)));
      // It rests on 3 steps up, and rolls on by two more while it lifts.
      const before = note('a').pitchCurve[0].pitch; await carry(a(), [[0, -step * 3]], [1, -step * 5]); out.rolled = (note('a').pitchCurve[0].pitch - before) * 31 / 1200;
      // Held and let go: chosen, and nothing changed.
      roll.select([]); const count = steps(); await carry(a(), [[0, 0]]); out.still = [steps() - count, [...roll.selection]];
      // Beside the notes it is a new one, a beat long.
      const had = events().length; told.length = 0; out.farNew = await carry(spot(12.05, at(-20)), [[line * 2, -step * 9]]); out.new = events().find(e => e.start > 11); out.count = events().length - had; out.newTold = told.every(c => c.isNew); out.newSteps = steps() - count;
      // A second finger, or Escape, puts everything back.
      const was = JSON.stringify(events()), marks = steps(); told.length = 0; let q = a(); finger(1, 'down', q.x, q.y); await rest(220); finger(1, 'move', q.x, q.y - 30); await frame(); finger(2, 'down', q.x + 90, q.y); await frame(); finger(1, 'up', q.x, q.y - 30); finger(2, 'up', q.x + 90, q.y); await frame();
      out.pinched = [JSON.stringify(events()) === was, steps() === marks, told.at(-1).phase];
      finger(1, 'down', q.x, q.y); await rest(220); finger(1, 'move', q.x, q.y - 30); await frame(); roll.cancel(); finger(1, 'up', q.x, q.y - 30); await frame(); out.cancelled = [JSON.stringify(events()) === was, steps() === marks];
      // A finger that goes at once does what it did, and a tap is a tap.
      told.length = 0; finger(1, 'down', q.x, q.y); await frame(); for (let i = 1; i <= 8; i++) { finger(1, 'move', q.x, q.y - 15 * i / 8); if (i > 5) await frame(); } await rest(220); finger(1, 'up', q.x, q.y - 15); await frame(); out.quick = [told.length, (note('a').pitchCurve[0].pitch - JSON.parse(was).find(e => e.id === 'a').pitchCurve[0].pitch) * 31 / 1200];
      out.log = log.filter(l => l[2] === true && l[0] === 'notice'); return out;
    });
    assert.ok(seen.step < 3 && seen.far.y <= seen.step * .75 + .5, 'up and down it stays with the finger: ' + JSON.stringify(seen)); assert.ok(seen.far.x <= seen.line * .75 + .5, 'and sideways ' + seen.far.x);
    near(seen.a.pitchCurve[0].pitch, await pitch(7), 1e-6, 'seven steps up'); near(seen.a.start, 3.6, 1e-9, 'four lines later'); near(seen.a.duration, 1.2, 1e-9, 'as long as it was');
    assert.equal(seen.b.start, 6); assert.equal(seen.steps, 1); assert.deepEqual(seen.chosen, ['a']);
    assert.deepEqual(seen.phases, ['start', 'move', 'end']); assert.equal(seen.isNew, false); near(seen.last.start, 3.6, 1e-9, 'told'); near(seen.last.pitch, await pitch(7), 1e-6, 'told'); assert.ok(seen.between <= .5);
    near(seen.rolled, 3, 1e-6, 'where it rested'); assert.deepEqual(seen.still, [0, ['a']]);
    assert.equal(seen.count, 1); assert.ok(seen.newTold); assert.equal(seen.newSteps, 1); near(seen.new.pitchCurve[0].pitch, await pitch(-11), 1e-6, 'new'); near(seen.new.start, 12.6, 1e-9, 'new'); near(seen.new.duration, .6, 1e-9, 'a beat');
    assert.ok(seen.farNew.y <= seen.step * 1.3 + .5 && seen.farNew.x <= seen.line * .75 + .5, JSON.stringify(seen.farNew));
    assert.deepEqual(seen.pinched, [true, true, 'cancel']); assert.deepEqual(seen.cancelled, [true, true]);
    assert.equal(seen.quick[0], 0); near(seen.quick[1], 1, 1e-6, 'one slow step'); assert.deepEqual(seen.log, []);
  },

  async 'both ends resize, and the other end stays'({run, drag, middle}) {
    await run(() => { make({notes: [['a', 2, 2, 9300]]}); roll.setTool('select'); roll.select(['a']); });
    const right = await middle('[data-resize-id=a]');
    await drag(right, {x: right.x + 90, y: right.y});
    const wider = await run(() => note('a')); assert.equal(wider.start, 2); assert.ok(wider.duration > 2.5);
    const left = await middle('[data-left-resize-id=a]');
    await drag(left, {x: left.x + 45, y: left.y});
    const later = await run(() => note('a')); assert.ok(later.start > 2.2); near(later.start + later.duration, 2 + wider.duration, 1e-9, 'end');
    assert.equal(await run(() => steps()), 2);
    const edge = await middle('[data-left-resize-id=a]');
    await drag(edge, {x: edge.x + 800, y: edge.y});
    near((await run(() => note('a'))).duration, .025, 1e-9, 'never shorter than this');
  },

  async 'erasing takes everything the stroke crosses, in one edit, with any tool'({page, run, drag, spots}) {
    await run(() => { make({notes: [['a', 1, .5, 9300], ['b', 2, .5, 9320], ['c', 3, .5, 9300], ['d', 6, .5, 9300]]}); roll.setTool('erase'); });
    const [from, to, back] = await spots([.8, 9310], [4, 9310], [5.5, 9300]);
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y);
    await run(() => frame());
    assert.deepEqual(await run(() => [...roll.element.querySelectorAll('.erasing')].map(n => n.dataset.eventId)), ['a', 'b', 'c']);
    assert.equal(await run(() => events().length), 4, 'nothing is gone yet');
    await page.keyboard.press('Escape'); await page.mouse.up();
    assert.equal(await run(() => events().length), 4, 'Escape keeps them');
    await drag(from, to);
    assert.deepEqual(await run(() => [events().map(e => e.id), steps()]), [['d'], 1]);
    await run(() => { roll.undo(); roll.setTool('note'); });
    await drag(back, {x: back.x + 120, y: back.y}, {button: 'right'});
    assert.deepEqual(await run(() => events().map(e => e.id)), ['a', 'b', 'c']);
  },

  async 'boxes, Shift and overlapping notes choose what you expect'({page, run, drag, click, spots}) {
    await run(() => { make({notes: [['a', 1, 1, 9300], ['b', 3, 1, 9300], ['c', 5, 1, 10300], ['d', 5, 1, 10300]]}); roll.setTool('select'); });
    const chosen = () => run(() => [...roll.selection].sort().join(''));
    const [boxFrom, boxTo, onA, onB, onC, empty, boxC] = await spots([.5, 9100], [3.4, 9500], [1.5, 9300], [3.5, 9300], [5.5, 10300], [7.5, 8800], [6.5, 10600]);
    await drag(boxFrom, boxTo); assert.equal(await chosen(), 'ab');
    await click(onA); assert.equal(await chosen(), 'a');
    await click(onB, {shift: true}); assert.equal(await chosen(), 'ab');
    await click(onA, {shift: true}); assert.equal(await chosen(), 'b');
    await drag(boxC, {x: onC.x, y: onC.y - 3}, {shift: true}); await drag(boxC, {x: onC.x, y: onC.y + 12}, {shift: true}); assert.equal(await chosen(), 'bcd');
    await click(empty); assert.equal(await chosen(), '');
    await click(onC); const first = await chosen(); assert.equal(await run(() => roll.overlapping), true);
    await page.mouse.move(empty.x, empty.y); await page.mouse.down(); await page.mouse.move(empty.x + 20, empty.y - 20); assert.equal(await chosen(), ''); await page.keyboard.press('Escape'); await page.mouse.up();
    assert.deepEqual([await chosen(), await run(() => roll.overlapping)], [first, true], 'Escape puts the choice back');
    await run(() => roll.cycle()); const second = await chosen(); assert.deepEqual([first, second].sort(), ['c', 'd']);
    await run(() => roll.selectAll()); assert.equal(await chosen(), 'abcd');
    assert.equal(await run(() => steps()), 0, 'choosing is not an edit');
  },

  async 'a group moves together and is stopped together at the edge'({run, drag, spots}) {
    await run(() => { make({notes: [['a', .5, 1, 9300], ['b', 3, 1, 9600]]}); roll.selectAll(); });
    const [grab] = await spots([3.5, 9600]);
    await drag(grab, {x: grab.x - 400, y: grab.y + 30});
    const [a, b] = await run(() => events());
    assert.equal(a.start, 0); near(b.start, 2.5, 1e-9, 'spacing in time'); near(b.pitchCurve[0].pitch - a.pitchCurve[0].pitch, 300, 1e-6, 'interval');
    assert.equal(await run(() => steps()), 1);
  },

  async 'snapping fills cells in time and lands on steps in pitch, each on its own'({page, run, drag, spots}) {
    await run(async () => {
      const context = fiveEdo();
      window.want = {timeSnap: true};
      make({music: {tempo: 60, grids: [{id: 'main', grid: rhythm.createReferenceGrid({period: 4, levels: [rhythm.equalReferenceLevel(4, 4, {id: 'pulse', parentId: 'cycle'})]})}], context}, settings: () => want});
      session.configure({snapSource: 'tonal', pitchTargets: 'all', rhythmTargets: 'all'});
      await frame();
    });
    const [over, from, to] = await spots([2.7, 9600], [1.7, 9310], [2.3, 9310]);   // nearer the next guide, but still in this cell
    await page.mouse.move(over.x, over.y);
    assert.deepEqual(await run(() => { const c = roll.element.querySelector('.snap-cell'); return [c.dataset.start, c.dataset.end]; }), ['2', '3'], 'the cell a click would fill');
    await run(() => roll.render()); assert.equal(await run(() => roll.element.querySelectorAll('.snap-cell').length), 0, 'and not a stale one');
    await drag(from, to);
    let [e] = await run(() => events());
    assert.deepEqual([e.start, e.duration], [1, 2], 'from the guide before to the guide after');
    const step = (e.pitchCurve[0].pitch - await run(() => hzToPitch(220))) / 240; near(step, Math.round(step), 1e-9, 'on a step of 5edo');
    await run(() => { roll.undo(); session.configure({snapSource: 'off'}); }); await drag(from, to); [e] = await run(() => events());
    assert.deepEqual([e.start, e.duration], [1, 2]); near(e.pitchCurve[0].pitch, from.pitch, 1e-6, 'free pitch');
    await run(() => { roll.undo(); session.configure({snapSource: 'tonal'}); want.timeSnap = false; }); await drag(from, to); [e] = await run(() => events());
    near(e.start, from.time, 1e-9, 'free time'); assert.notEqual(e.pitchCurve[0].pitch, from.pitch);
    await run(() => { roll.undo(); want.timeSnap = true; want.newNotes = 'beats'; }); await drag(from, to);
    assert.deepEqual(await run(() => { const [n] = session.snapshot().value.project.events; return [n.anchor, n.startBeat, n.durationBeats]; }), ['beats', '1/1', '2/1'], 'the exact beats of the guides');
    await run(() => { roll.undo(); session.configure({pitchTargets: 'none'}); log.length = 0; }); await drag(from, to);
    assert.equal(await run(() => events().length), 0); const said = await run(() => log.filter(l => l[0] === 'notice')); assert.equal(said.length, 1); assert.match(said[0][1], /no eligible/i, 'says why nothing was drawn'); assert.equal(said[0][2], true);
  },

  async 'undo and redo give back exactly what was there'({page, run, drag, spots}) {
    await run(() => { make(); });
    const [a, b, c, d] = await spots([1, 9300], [2, 9300], [3, 9800], [5, 9800]);
    const docs = [await run(() => project.encodePitchDocument(session.snapshot().value))];
    for (const [from, to] of [[a, b], [c, d]]) { await drag(from, to); docs.push(await run(() => project.encodePitchDocument(session.snapshot().value))); }
    const now = () => run(() => project.encodePitchDocument(session.snapshot().value));
    await page.keyboard.press('Control+z'); assert.equal(await now(), docs[1]);
    await page.keyboard.press('Control+z'); assert.equal(await now(), docs[0]); assert.equal(await run(() => roll.element.querySelectorAll('[data-event-id]').length), 0);
    await page.keyboard.press('Control+z'); assert.equal(await now(), docs[0]);
    await page.keyboard.press('Control+y'); await page.keyboard.press('Control+Shift+z'); assert.equal(await now(), docs[2]);
    assert.equal(await run(() => roll.element.querySelectorAll('[data-event-id]').length), 2);
  },

  async 'copy, paste at the playhead, and duplicate'({page, run}) {
    await run(() => { make({notes: [['a', 1, 1, 9300], ['b', 2.5, .5, 9500]]}); roll.selectAll(); roll.element.focus(); roll.setPlayhead(4); });
    assert.equal(await run(() => roll.canPaste), false);
    await page.keyboard.press('Control+c'); assert.equal(await run(() => roll.canPaste), true);
    await page.keyboard.press('Control+v'); await page.keyboard.press('Control+v');
    const starts = () => run(() => events().map(e => Math.round(e.start * 1e9) / 1e9).sort((a, b) => a - b));
    assert.deepEqual(await starts(), [1, 2.5, 4, 5.5, 6, 7.5], 'the second paste follows the first');
    assert.deepEqual(await run(() => log.filter(l => l[0] === 'seek').map(l => [l[1], Math.round(l[2] * 1e9) / 1e9])), [['jump', 6], ['jump', 8]]);
    assert.equal(await run(() => roll.selection.size), 2, 'the new ones are chosen');
    await run(() => { for (const key of ['v', 'd']) roll.element.dispatchEvent(new KeyboardEvent('keydown', {key, ctrlKey: true, repeat: true, bubbles: true})); }); assert.equal(await run(() => events().length), 6, 'holding the keys down does it once');
    await page.keyboard.press('Control+d'); assert.equal(await run(() => events().length), 8);
    assert.equal(await run(() => new Set(events().map(e => e.id)).size), 8); assert.equal(await run(() => steps()), 3);
    await run(() => { roll.setPlayhead(30); roll.paste(); }); assert.ok(await run(() => { const {start, span} = roll.view; return start <= 30 && start + span >= 30; }), 'a paste off screen is brought into view');
    await run(() => session.commitLoad(session.prepareLoad(session.beginLoad(), new TextEncoder().encode(project.encodePitchDocument(document_()))), {discardDirty: true}));
    assert.deepEqual(await run(() => [roll.canPaste, roll.selection.size, events().length]), [false, 0, 0], 'another project starts clean');
  },

  async 'keys work when the roll has the focus, and other keys are left to the page'({page, run}) {
    await run(() => { make({notes: [['a', 1, 1, 9300], ['b', 2.5, .5, 9500]]}); roll.element.focus(); window.passed = []; addEventListener('keydown', e => { if (!e.defaultPrevented) passed.push(e.key); }); });
    for (const [key, tool] of [['c', 'curve'], ['v', 'select'], ['e', 'erase'], ['h', 'pan'], ['n', 'note']]) { await page.keyboard.press(key); assert.equal(await run(() => roll.tool), tool); }
    const view = () => run(() => roll.view); const before = await view();
    await page.keyboard.press('ArrowRight'); near((await view()).start, before.start + 1.6, 1e-9, 'right'); await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp'); near((await view()).low, before.low + 720, 1e-6, 'up'); await page.keyboard.press('ArrowDown');
    await page.keyboard.press('f'); assert.notEqual((await view()).range, before.range);
    await page.keyboard.press('Control+a'); assert.equal(await run(() => roll.selection.size), 2);
    await page.keyboard.press('Escape'); assert.equal(await run(() => roll.selection.size), 0);
    await page.keyboard.press('Delete'); assert.equal(await run(() => events().length), 2, 'nothing chosen, nothing deleted');
    await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace'); assert.equal(await run(() => events().length), 0);
    await page.keyboard.press('x'); await page.keyboard.press(' '); await page.keyboard.press('Control+c');
    assert.equal(await run(() => ['x', ' ', 'c'].every(k => passed.includes(k))), true, 'x, Space and an empty copy reach the page');
    assert.equal(await run(() => passed.some(k => ['v', 'Delete', 'f', 'ArrowUp'].includes(k))), false);
    await run(() => { document.activeElement.blur(); }); await page.keyboard.press('c'); assert.equal(await run(() => roll.tool), 'select', 'not without the focus');
  },

  async 'a page can take the keys itself'({page, run}) {
    await run(() => { make({keys: false}); roll.element.focus(); });
    await page.keyboard.press('v'); assert.equal(await run(() => roll.tool), 'note');
    assert.deepEqual(await run(() => [roll.key(new KeyboardEvent('keydown', {key: 'v'})), roll.tool, roll.key(new KeyboardEvent('keydown', {key: 'q'}))]), [true, 'select', false]);
  },

  async 'the wheel moves the view, and zooms around the pointer'({page, run, spots}) {
    await run(() => { make({notes: [['a', 1, 30, 9300]]}); });
    const [p] = await spots([3, 9300]), under = () => run(({x, y}) => { const at = roll.locate({clientX: x, clientY: y}); return [at.time, at.pitch]; }, p);
    await page.mouse.move(p.x, p.y);
    const wheel = async (dy, ...keys) => { for (const k of keys) await page.keyboard.down(k); await page.mouse.wheel(0, dy); for (const k of keys) await page.keyboard.up(k); await run(() => frame()); };
    const [time, pitch] = await under(), before = await run(() => roll.view);
    await wheel(-100, 'Control'); let now = await under(), view = await run(() => roll.view); assert.ok(view.span < before.span); near(now[0], time, 1e-6, 'time stays under the pointer'); assert.equal(view.range, before.range);
    await wheel(-100, 'Control', 'Shift'); now = await under(); view = await run(() => roll.view); assert.ok(view.range < before.range); near(now[1], pitch, 1e-6, 'pitch stays under the pointer');
    await wheel(100); assert.ok((await run(() => roll.view)).low < view.low, 'down');
    const [ruler] = await run(() => { const {x, pixel} = roll.geometry(), b = roll.element.getBoundingClientRect(); return [{x: b.left + x(roll.view.start + 1) / pixel.x, y: b.top + 8}]; });
    await page.mouse.move(ruler.x, ruler.y); view = await run(() => roll.view); await wheel(100); assert.ok((await run(() => roll.view)).start > view.start, 'the ruler scrolls time');
    for (let i = 0; i < 60; i++) await run(() => roll.zoom({time: 2, pitch: 2})); view = await run(() => roll.view); assert.equal(view.span, 120, 'two minutes at most'); assert.equal(await run(() => { roll.setView({...roll.view, span: 300}); return roll.view.span; }), 120); assert.equal(await run(() => { roll.setView({...roll.view, span: 300}, {explicit: true}); return roll.view.span; }), 300, 'unless the page asks for it');
     await run(() => roll.zoom({time: 1e-9, pitch: 1e-9})); view = await run(() => roll.view); assert.deepEqual([view.span, Math.round(view.range)], [.25, 120]);
  },

  async 'the ruler scrubs, and Escape goes back'({page, run}) {
    await run(() => { make(); roll.setPlayhead(1.5); log.length = 0; });
    const at = t => run(t => { const {x, pixel} = roll.geometry(), b = roll.element.getBoundingClientRect(), left = Math.round(x(t) / pixel.x); return {x: b.left + left, y: b.top + 10, time: roll.geometry().timeAt(left * pixel.x)}; }, t);
    const [a, b] = [await at(3), await at(5)], playhead = () => run(() => { const l = roll.element.querySelector('.playhead'), {timeAt} = roll.geometry(); return timeAt(Number(l.getAttribute('x1'))); });
    await page.mouse.move(a.x, a.y); await page.mouse.down(); near(await playhead(), a.time, 1e-9, 'down'); await page.mouse.move(b.x, b.y); near(await playhead(), b.time, 1e-9, 'moved'); await page.mouse.up();
    let said = await run(() => log.filter(l => l[0] === 'seek').map(l => l[1])); assert.deepEqual(said, ['start', 'move', 'end']);
    await run(() => { log.length = 0; }); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.keyboard.press('Escape'); await page.mouse.up();
    said = await run(() => log.filter(l => l[0] === 'seek')); assert.deepEqual(said.map(l => l[1]), ['start', 'cancel']); near(await playhead(), b.time, 1e-9, 'back');
    assert.equal(await run(() => events().length), 0);
  },

  async 'the view follows a playhead that leaves it, but not during a gesture'({page, run, spots}) {
    await run(() => { make({notes: [['a', 0, 40, 9300]]}); roll.setPlayhead(7.9, {follow: false}); });
    assert.equal(await run(() => roll.view.start), 0);
    const [p] = await spots([4, 9100]); await page.mouse.move(p.x, p.y); await page.mouse.down();
    await run(() => roll.setPlayhead(9, {follow: true})); assert.equal(await run(() => roll.view.start), 0); await page.mouse.up();
    await run(() => roll.setPlayhead(9, {follow: true})); near(await run(() => roll.view.start), 9 - 8 * .15, 1e-9, 'start');
  },

  async 'the overview bars show, move and resize the view'({page, run, drag, middle}) {
    await run(() => {
      for (const axis of ['time', 'pitch']) { const bar = document.createElement('div'); bar.id = axis; Object.assign(bar.style, axis === 'time' ? {width: '600px'} : {height: '300px', position: 'fixed', left: '930px', top: '10px'}); document.body.prepend(bar); }
      make({notes: [['a', 0, 30, 9300]], navigators: {time: document.getElementById('time'), pitch: document.getElementById('pitch')}});
    });
    const view = () => run(() => roll.view), part = async (axis, name) => middle('#' + axis + ' [data-nav-part=' + name + ']');
    let p = await part('time', 'body'); await drag(p, {x: p.x + 200, y: p.y}); near((await view()).start, 10, .06, 'a third of 30 s'); near((await view()).span, 8, 1e-9, 'same width');
    p = await part('time', 'high'); await drag(p, {x: p.x + 100, y: p.y}); near((await view()).span, 13, .06, 'wider');
    p = await part('pitch', 'low'); const before = await view(); await drag(p, {x: p.x, y: p.y - 10}); assert.ok((await view()).low > before.low); near((await view()).low + (await view()).range, before.low + before.range, 1e-6, 'top stays');
    await page.keyboard.press('Escape');
    const seen = await run(() => [...document.querySelectorAll('[role=slider]')].map(n => [n.getAttribute('aria-label'), n.tabIndex, n.getAttribute('aria-orientation'), n.getAttribute('aria-valuetext')]));
    assert.equal(seen.length, 6); assert.ok(seen.every(([label, tab, way, text]) => label && tab === 0 && way && / (s|Hz)$/.test(text)));
    await run(() => { roll.setView({...roll.view, start: 10}); document.querySelector('#time [data-nav-part=body]').focus(); }); await page.keyboard.press('ArrowRight'); assert.ok((await view()).start > 10);
    const box = await run(() => { const r = document.getElementById('time').getBoundingClientRect(); return {x: r.left + 20, y: r.top + r.height / 2}; }); await page.mouse.click(box.x, box.y); assert.ok((await view()).start < 1, 'a click outside the window brings it there');
    const start = (await view()).start; p = await part('time', 'body'); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + 90, p.y); assert.ok((await view()).start > start); await run(() => roll.cancel({revert: true})); await page.mouse.up(); near((await view()).start, start, 1e-9, 'put back');
  },

  async 'a finger draws, taps choose, and two fingers pinch without leaving a note'({run}) {
    const done = await run(async () => {
      make({notes: [['a', 5, 1, 9300], ['b', 6.5, 1, 9300]]});
      const p = spot(1, 9300), q = spot(2, 9300), out = {};
      finger(1, 'down', p.x, p.y); await frame(); finger(1, 'move', q.x, q.y); finger(1, 'up', q.x, q.y);
      out.drawn = events().length; out.start = events().find(e => !['a', 'b'].includes(e.id)).start - p.time;
      out.press = log.filter(l => l[0] === 'press').length;
      roll.setTool('select');
      for (const [t, id] of [[5.5, 1], [7, 1], [5.5, 1]]) { const s = spot(t, 9300); finger(id, 'down', s.x, s.y); finger(id, 'up', s.x, s.y); await frame(); (out.taps ??= []).push([...roll.selection].filter(i => ['a', 'b'].includes(i)).sort().join('')); }
      roll.select([]);
      out.pinches = [];
      for (const tool of ['note', 'curve', 'erase', 'select', 'pan']) {
        roll.setTool(tool); roll.resetView();
        const n = events().length, before = roll.view, a = spot(3, 8700), b = spot(5, 9900), middle = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
        const held = roll.locate({clientX: middle.x, clientY: middle.y});
        finger(1, 'down', a.x, a.y); await frame(); finger(1, 'move', a.x + 8, a.y); finger(2, 'down', b.x, b.y);
        finger(1, 'move', a.x, a.y); const from = roll.view;
        finger(1, 'move', a.x - 60, a.y + 60); finger(2, 'move', b.x + 60, b.y - 60);
        const now = roll.locate({clientX: middle.x, clientY: middle.y}), {view} = roll;
        finger(2, 'up', b.x + 60, b.y - 60); const left = roll.view; finger(1, 'move', a.x + 200, a.y); const after = roll.view; finger(1, 'up', a.x + 200, a.y);
        out.pinches.push({tool, zoomed: view.span < from.span && view.range < from.range, held: Math.abs(now.time - held.time) < .05 && Math.abs(now.pitch - held.pitch) < 25, still: tool === 'pan' || left.start === after.start, same: events().length === n, busy: roll.busy, before: before.span});
      }
      return out;
    });
    assert.equal(done.drawn, 3); near(done.start, 0, 1e-9, 'under the finger'); assert.equal(done.press, 1); assert.deepEqual(done.taps, ['a', 'ab', 'b']);
    for (const p of done.pinches) assert.deepEqual({...p, before: 8}, {tool: p.tool, zoomed: true, held: true, still: true, same: true, busy: false, before: 8});
  },

  async 'Escape, a lost pointer or leaving the window drops a stroke, and the sound with it'({page, run, spots}) {
    await run(() => {
      window.voices = [];
      make({notes: [['a', 5, 1, 9300]], audition(hz, {id, pointerType}) { const v = {hz, id, pointerType, heard: []}; voices.push(v); return {retuneHz: h => v.heard.push(h), finish: () => v.heard.push('finish'), release: () => v.heard.push('release')}; }});
      roll.select(['a']);
    });
    const [p, q, grab] = await spots([1, 9300], [2, 9300], [5.5, 9300]);
    for (const drop of ['Escape', 'blur', 'cancel']) {
      await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(q.x, q.y); assert.equal(await run(() => roll.busy), true);
      if (drop === 'Escape') await page.keyboard.press('Escape'); else await run(drop => { if (drop === 'blur') window.dispatchEvent(new Event('blur')); else roll.cancel(); }, drop);
      assert.deepEqual(await run(() => [roll.busy, roll.element.querySelectorAll('.draft').length, [...roll.selection]]), [false, 0, ['a']], drop); await page.mouse.up();
      assert.equal(await run(() => events().length), 1, drop);
    }
    assert.deepEqual(await run(() => voices.map(v => v.heard.at(-1))), ['release', 'release', 'release']);
    near(await run(() => voices[0].hz), await run(p => pitchToHz(p), p.pitch), 1e-6, 'plays what is drawn');
    await run(() => { roll.setTool('select'); }); await page.mouse.move(grab.x, grab.y); await page.mouse.down(); await page.mouse.move(grab.x + 5, grab.y - 50); await page.mouse.up();
    const moved = await run(() => ({voice: voices.at(-1), hz: pitchToHz(note('a').pitchCurve[0].pitch)})); assert.equal(moved.voice.id, 'a'); assert.equal(moved.voice.pointerType, 'mouse'); assert.equal(moved.voice.heard.at(-1), 'finish'); near(moved.voice.heard.at(-2), moved.hz, 1e-6, 'and what is moved');
  },

  async 'a label beside the pointer says where it is'({page, run, spots}) {
    await run(() => { make(); });
    const [p] = await spots([2, 9300]); await page.mouse.move(p.x, p.y);
    const [time, hz] = await run(() => ['time', 'pitch'].map(n => parseFloat(document.querySelector('.xenroll-tip .tip-' + n).textContent)));
    near(time, p.time, 1e-4, 'seconds'); near(hz, await run(p => pitchToHz(p), p.pitch), 1e-3, 'hertz');
    const corner = await run(() => { const b = roll.element.getBoundingClientRect(); return {x: b.right - 14, y: b.bottom - 30}; }); await page.mouse.move(corner.x, corner.y);
    assert.equal(await run(() => { const r = document.querySelector('.xenroll-tip').getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }), true, 'inside the window');
    await page.mouse.move(p.x, p.y); await run(() => { const cover = document.createElement('div'); Object.assign(cover.style, {position: 'fixed', inset: '0'}); document.body.append(cover); roll.render(); }); assert.equal(await run(() => document.querySelector('.xenroll-tip').hidden), true, 'not over something that covers the roll'); await run(() => document.body.lastChild.remove());
    await page.mouse.move(p.x, 700); assert.equal(await run(() => document.querySelector('.xenroll-tip').hidden), true);
  },

  async 'guides: tunings and rhythms are drawn, named and thinned out'({run}) {
    const seen = await run(async () => {
      const context = fiveEdo();
      const levels = [rhythm.equalReferenceLevel(4, 4, {id: 'pulse', parentId: 'cycle'}), rhythm.equalReferenceLevel(4, 64, {id: 'fine', role: 'subdivision', parentId: 'pulse'})];
      make({music: {tempo: 60, grids: [{id: 'main', grid: rhythm.createReferenceGrid({period: 4, levels})}], context}});
      const count = s => roll.element.querySelectorAll(s).length, out = {};
      out.tonal = count('.tonal-guide'); out.roots = count('.root-guide'); out.names = [...roll.element.querySelectorAll('.degree-label')].map(n => n.textContent);
      out.at = (() => { const l = roll.element.querySelector('.root-guide'); return Number(l.getAttribute('y1')) - roll.geometry().y(Number(l.dataset.tonalPitch)); })();
      out.roles = [...new Set([...roll.element.querySelectorAll('.rhythm-guide')].map(n => n.dataset.role))].sort();
      let last; roll.on('view', v => { last = v.rhythm; }); roll.setView({...roll.view, span: 90}, {explicit: true}); out.coarse = [...new Set([...roll.element.querySelectorAll('.rhythm-guide')].map(n => n.dataset.role))].sort(); out.hidden = last.hidden.map(h => h.levelId);
      roll.destroy(); make({session, settings: {timeGuides: false}}); out.off = count('.rhythm-guide');
      return out;
    });
    assert.ok(seen.tonal >= 14 && seen.tonal <= 17, String(seen.tonal)); assert.ok(seen.roots >= 2); assert.ok(seen.names.includes('0\\5') && seen.names.includes('3\\5'), seen.names.join()); near(seen.at, 0, 1e-9, 'a guide is on its pitch');
    assert.deepEqual(seen.roles, ['cycle', 'pulse', 'subdivision']); assert.deepEqual(seen.coarse, ['cycle', 'pulse']); assert.deepEqual(seen.hidden, ['fine']); assert.equal(seen.off, 0);
  },

  async 'notes on other tracks are faded and cannot be touched'({run, click, spots}) {
    await run(() => {
      window.on = {track: null}; make({notes: [['a', 1, 1, 9300], ['b', 4, 1, 9300]], settings: () => on});
      const ids = () => project.readTracks(session.snapshot().value.tracks).map(t => t.id);
      session.editTracks(t => project.withTrackChange(t, {kind: 'add'})); window.two = ids(); session.editTracks(t => project.withTrackChange(t, {kind: 'move', id: two[1], events: ['b']}));
      on.track = two[0]; roll.setTool('select'); roll.render();
    });
    const [onA, onB] = await spots([1.5, 9300], [4.5, 9300]), faded = () => run(() => [...roll.element.querySelectorAll('.event.other-track')].map(n => n.dataset.eventId));
    assert.deepEqual(await faded(), ['b']); await click(onB); assert.equal(await run(() => roll.selection.size), 0); await click(onA); assert.equal(await run(() => roll.selection.size), 1);
    await run(() => { on.track = two[1]; roll.render(); }); assert.deepEqual(await faded(), ['a']);
  },

  async 'overlays are drawn in their place, follow the view, and let the pointer through'({run, drag, spots, middle}) {
    const seen = await run(() => {
      make({notes: [['a', 1, 1, 9300]]}); roll.setPlayhead(2); const order = [];
      for (const place of ['top', 'over', 'under']) { const o = roll.addOverlay((layer, g) => { order.push(place); layer.append(g.node('rect', {x: g.x(1), y: g.y(9900), width: g.x(2.5) - g.x(1), height: g.y(9100) - g.y(9900), fill: 'red', 'fill-opacity': .3}), g.text(g.x(1), g.y(10000), 'chord')); }, {place}); o.element.dataset.place = place; if (place === 'under') window.gone = o; }
      roll.render(); const [first] = roll.element.querySelectorAll('[data-place] rect'), was = first.getAttribute('x'); roll.pan({time: .1});
      const painted = [...roll.element.querySelectorAll('[data-place],[data-event-id],.playhead')].map(n => n.dataset.place ?? (n.dataset.eventId ? 'note' : 'playhead')), moved = roll.element.querySelector('[data-place] rect').getAttribute('x') !== was;
      const text = roll.element.querySelector('[data-place] text').getBoundingClientRect(); return {order: order.slice(0, 3), painted, moved, ratio: text.width / text.height, clip: roll.element.querySelector('[data-place=over]').getAttribute('clip-path')};
    });
    assert.deepEqual(seen.painted, ['under', 'note', 'over', 'playhead', 'top']); assert.equal(seen.moved, true); assert.match(seen.clip, /^url\(#xenroll-plot-/); assert.ok(seen.ratio > 1.5 && seen.ratio < 3.5, 'text keeps its shape: ' + seen.ratio);
    const [from, to] = await spots([1.2, 9880], [1.8, 9880]); await drag(from, to); assert.equal(await run(() => events().length), 2, 'drawn through the overlays');
    await run(() => { roll.setTool('select'); roll.select(['a']); }); const handle = await middle('[data-resize-id=a]'); await drag(handle, {x: handle.x + 60, y: handle.y}); assert.ok((await run(() => note('a'))).duration > 1.2, 'and resized through them');
    await run(() => { gone.remove(); roll.render(); }); assert.equal(await run(() => roll.element.querySelectorAll('[data-place=under]').length), 0);
  },

  async 'lanes take their own strip, line up with the notes, and keep the pointer to themselves'({page, run, drag, click, spots}) {
    const seen = await run(() => {
      make({notes: [['a', 2, 1, 9300]]}); const before = roll.geometry().plot; window.taps = [];
      window.chords = roll.addLane((layer, g) => { layer.append(g.node('rect', {class: 'chord', x: g.x(2), width: g.x(3) - g.x(2), y: g.top, height: g.bottom - g.top, fill: 'gold'})); }, {height: 30, label: 'Chords'});
      window.words = roll.addLane(() => {}, {side: 'bottom', height: 20}); chords.element.addEventListener('pointerdown', e => taps.push(roll.locate(e).time));
      const {plot, pixel} = roll.geometry(), chord = roll.element.querySelector('.chord').getBoundingClientRect(), a = roll.element.querySelector('[data-event-id=a]').getBoundingClientRect(), box = roll.element.getBoundingClientRect(), clip = roll.element.querySelector('.xenroll-plot').getBoundingClientRect(), line = roll.element.querySelector('.playhead').getBoundingClientRect();
      return {top: (plot.top - before.top) / pixel.y, bottom: (before.bottom - plot.bottom) / pixel.y, left: chord.left - a.left, right: chord.right - a.right, height: chord.height, under: chord.top - box.top, label: roll.element.querySelector('.xenroll-lane .tick-label').textContent, line: line.height > (plot.height / pixel.y) + 45, clip: Number(roll.element.querySelector('.xenroll-plot').getAttribute('height')) - plot.height};
    });
    near(seen.top, 30, 1e-6, 'top lane'); near(seen.bottom, 20, 1e-6, 'bottom lane'); near(seen.left, 0, 2.6, 'left edges'); near(seen.right, 0, 2.6, 'right edges'); near(seen.height, 30, .5, 'height'); assert.ok(seen.under > 28); assert.equal(seen.label, 'Chords'); assert.equal(seen.line, true, 'the playhead crosses the lanes'); near(seen.clip, 0, 1e-9, 'notes stop at the lanes');
    const lane = await run(() => { const r = roll.element.querySelector('.chord').getBoundingClientRect(); return {x: Math.round(r.left + 10), y: Math.round(r.top + 15)}; });
    await drag(lane, {x: lane.x + 120, y: lane.y}); assert.deepEqual(await run(() => [events().length, taps.length, log.filter(l => l[0] === 'seek').length]), [1, 1, 0], 'no note and no scrubbing from a lane'); near(await run(() => taps[0]), await run(p => roll.locate({clientX: p.x, clientY: 0}).time, lane), 1e-9, 'time under the pointer');
    const [from, to] = await spots([4, 9800], [5, 9800]); await drag(from, to); const drawn = await run(() => events().at(-1)); near(drawn.pitchCurve[0].pitch, from.pitch, 1e-6, 'drawing still lands under the pointer');
    const start = await run(() => roll.view.start); await page.mouse.move(lane.x, lane.y); await page.mouse.wheel(0, 100); await run(() => frame()); assert.ok(await run(() => roll.view.start) > start, 'the wheel scrolls time there');
    await run(() => { chords.remove(); words.remove(); }); assert.deepEqual(await run(() => { const {plot} = roll.geometry(); return [plot.top, plot.bottom, roll.element.querySelectorAll('.xenroll-lane').length]; }), [28, 418, 0]);
  },

  async 'two rolls can show one project, and one can leave without a trace'({page, run, drag, spots}) {
    await run(() => { const body = document.body.children.length; make(); window.first = roll; make({on: 'second', session}); window.second = roll; window.roll = first; window.before = body; });
    const [p, q] = await spots([1, 9300], [2, 9300]); await drag(p, q); await run(() => frame());
    assert.deepEqual(await run(() => [first, second].map(r => r.element.querySelectorAll('[data-event-id]').length)), [1, 1], 'both follow'); assert.equal(await run(() => new Set([...document.querySelectorAll('clipPath')].map(c => c.id)).size), 2);
    await run(() => { window.drawn = 0; second.on('view', () => drawn++); second.destroy(); second.destroy(); }); await run(() => session.undo()); await run(() => frame()); assert.equal(await run(() => drawn), 0);
    assert.deepEqual(await run(() => [second.element.childNodes.length, second.element.className, document.querySelectorAll('.xenroll-tip').length, first.element.querySelectorAll('[data-event-id]').length]), [0, '', 1, 0]);
    const box = await run(() => { const r = second.element.getBoundingClientRect(); return {x: r.left + 300, y: r.top + 100}; }); await drag(box, {x: box.x + 90, y: box.y}); assert.equal(await run(() => events().length), 0, 'and does nothing any more');
  },

  async 'colours and font come from the page, or from the roll when it has none'({page, run}) {
    const colour = () => run(() => getComputedStyle(roll.element.querySelector('.event')).stroke);
    await run(() => { make({notes: [['a', 1, 1, 9300]]}); }); assert.equal(await colour(), 'rgb(23, 107, 181)');
    await page.emulateMedia({colorScheme: 'dark'}); assert.equal(await colour(), 'rgb(125, 187, 250)');
    await run(() => document.documentElement.style.setProperty('--accent', 'rgb(1, 2, 3)')); assert.equal(await colour(), 'rgb(1, 2, 3)');
    await run(() => { roll.element.style.setProperty('--xenroll-accent', 'rgb(4, 5, 6)'); }); assert.equal(await colour(), 'rgb(4, 5, 6)');
    await run(() => { roll.element.style.fontFamily = 'monospace'; roll.addLane(() => {}, {label: 'Lane'}); }); assert.deepEqual(await run(() => [...new Set([...roll.element.querySelectorAll('text')].map(n => getComputedStyle(n).fontFamily))]), ['monospace']);
  },

  async 'any size and shape: what is drawn stays under the pointer'({run, drag, spots}) {
    for (const [width, height] of [[360, 640], [1100, 260], [700, 700]]) {
      await run(([width, height]) => { if (window.roll?.destroy) roll.destroy(); Object.assign(document.getElementById('roll').style, {width: width + 'px', height: height + 'px'}); make(); }, [width, height]);
      const [p, q] = await spots([1, 9600], [4, 9600]); await drag(p, q); const [e] = await run(() => events());
      near(e.start, p.time, 1e-9, width + '×' + height); near(e.pitchCurve[0].pitch, p.pitch, 1e-6, width + '×' + height);
      const text = await run(() => { const r = [...roll.element.querySelectorAll('[data-axis-tick=pitch]')].find(n => n.textContent.length > 4).getBoundingClientRect(); return r.width / r.height; }); assert.ok(text > 1.5 && text < 4, 'labels keep their shape: ' + text);
    }
  },

  async 'a roll that is made while it is hidden is right when it is shown'({run}) {
    const seen = await run(async () => {
      const place = document.getElementById('roll'); place.style.display = 'none'; const layers = [];
      make({notes: [['a', 1, 1, 9300]]}); roll.setTool('select'); roll.select(['a']); roll.addOverlay((layer, g) => layer.append(g.text(g.x(1), g.y(9300), 'here', {x: 6 * g.pixel.x})));
      roll.addLane((layer, g) => layers.push(g.bottom - g.top), {height: 20, label: 'Lane'}); const hidden = roll.geometry(); await frame();
      place.style.display = ''; await frame(); await frame();
      const a = roll.element.querySelector('[data-event-id=a]').getBoundingClientRect(), g = roll.geometry();
      return {hidden: [hidden.margins, hidden.client], left: a.left - g.client.left - g.x(1) / g.pixel.x + g.plot.left / g.pixel.x, lane: layers.at(-1) / g.pixel.y, handles: roll.element.querySelectorAll('.handle').length};
    });
    assert.deepEqual(seen.hidden, [null, null]); near(seen.left, 0, 2.6, 'the note'); near(seen.lane, 20, 1e-6, 'the lane'); assert.equal(seen.handles, 2);
  },

  async 'a full project redraws quickly'({run}, name) {
    const speed = await run(() => {
      const notes = Array.from({length: 200}, (_, i) => ['n' + i, i * .04, 1.5, Array.from({length: 10}, (_, k) => [k / 6, 8500 + (i * 37) % 2400 + 80 * Math.sin(k)])]);
      make({notes}); const time = act => { const t = performance.now(); act(); return performance.now() - t; };
      const all = Array.from({length: 40}, (_, i) => time(() => roll.setView({start: (i % 10) * .1, span: 8, low: 8300 + i, range: 3000}))).sort((a, b) => a - b);
      roll.selectAll(); const p = spot(4, 9300), moves = []; finger(1, 'down', p.x, p.y);
      return {redraw: all[20], worst: all[38], notes: roll.element.querySelectorAll('[data-event-id]').length, moves};
    });
    console.log('  ' + name + ': 200 curves of 10 points redraw in ' + speed.redraw.toFixed(1) + ' ms, 95th percentile ' + speed.worst.toFixed(1) + ' ms');
    assert.ok(speed.notes > 150); assert.ok(speed.redraw < 50, 'a redraw takes ' + speed.redraw + ' ms');
  },

  async 'the page in the README works as it is, with the published library'({page, run, goto, drag}) {
    await goto('/readme/'); await page.locator('#roll svg').waitFor();
    const box = await page.locator('#roll').boundingBox(), p = {x: box.x + 300, y: box.y + 150}; assert.equal(box.height, 400);
    await drag(p, {x: p.x + 100, y: p.y}); assert.equal(await page.locator('#roll [data-event-id]').count(), 1);
    assert.equal(await run(() => getComputedStyle(document.querySelector('.event')).stroke), 'rgb(187, 94, 18)', 'with its styles, and chosen');
  },

  async 'the lane in the README works as it is'({page, run}) {
    const code = /```js\n(const chords[\s\S]*?)```/.exec(await text('README.md'))[1];
    await run(code => { make(); new Function('roll', code)(roll); }, code);
    assert.deepEqual(await run(() => [...roll.element.querySelectorAll('.xenroll-lane text')].map(n => n.textContent)), ['Chords', '4:5:6', '6:7:9']);
    const at = await run(() => { const r = roll.element.querySelector('.xenroll-lane rect[stroke]').getBoundingClientRect(); return {x: Math.round(r.left + 40), y: Math.round(r.top + 10)}; });
    const [said] = await Promise.all([page.waitForEvent('console'), page.mouse.click(at.x, at.y)]); near(Number(said.text()), await run(p => roll.locate({clientX: p.x, clientY: 0}).time, at), 1e-3, 'time');
  },

  async 'XenRoll\'s own page: draw, retune, undo and play'({page, run, drag}) {
    for (const [width, height] of [[360, 740], [1280, 860]]) {
      const what = width + ' wide: ', open = async () => { await page.goto(url + '/site/'); await page.waitForFunction(() => document.querySelector('.chord-name')); };
      await page.setViewportSize({width, height}); await open();
      const names = () => run(() => [...document.querySelectorAll('.chord-name')].map(n => n.textContent)), notes = () => page.locator('#roll [data-event-id]').count(), chosen = group => run(group => document.querySelector('#' + group + ' [aria-pressed=true]').textContent, group);
      const button = name => page.getByRole('button', {name, exact: true}), settled = () => run(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.deepEqual(await names(), ['4:5:6:7', '1/(7:6:5:4)', '6:7:8:10', '4:5:6:8'], what + 'the names fit the chords');
      assert.ok(await run(() => document.documentElement.scrollWidth <= innerWidth), what + 'nothing sticks out'); assert.equal(await button('Undo').isDisabled(), true, what + 'nothing to undo yet');
      const place = await run(() => { const r = document.getElementById('roll').getBoundingClientRect(), bar = document.querySelector('.controlbar').getBoundingClientRect(); return [r.width === innerWidth, r.bottom < bar.top]; }); assert.deepEqual(place, [true, true], what + 'the roll goes from edge to edge, above the buttons');
      const [p, q] = await run(() => { const box = document.getElementById('roll').getBoundingClientRect(), {left, width} = document.querySelectorAll('.chord')[2].getBoundingClientRect(), y = box.top + box.height * .45; return [{x: left + width * .2, y}, {x: left + width * .8, y}]; });   // within the third chord

      await button('Play').click(); await button('Pause').waitFor();
      assert.equal(await run(() => { const s = getComputedStyle(document.getElementById('play')); return s.backgroundColor === s.borderTopColor && s.backgroundColor !== s.color; }), true, what + 'the main button stays readable under the pointer');
      await page.waitForFunction(() => window.heard?.length >= 4); assert.deepEqual((await run(() => heard.slice(0, 4).map(v => Math.round(v.frequencyHz * 1e6) / 1e6))).sort((a, b) => a - b), [220, 275, 330, 385], what + 'the first chord');
      const head = () => run(() => Number(document.querySelector('.playhead').getAttribute('x1'))); const before = await head(); await page.waitForFunction(x => Number(document.querySelector('.playhead').getAttribute('x1')) > x, before);
      await drag(p, q); await settled();
      assert.equal(await notes(), 12, what + 'drawn'); assert.equal(await button('Play').count(), 1, what + 'and the playing stopped'); assert.deepEqual(await names(), ['4:5:6:7', '1/(7:6:5:4)', '4:5:6:8'], what + 'that chord is no longer 6:7:8:10');

      for (const [name, lines] of [['31-EDO', true], ['Free', false], ['12-EDO', true]]) { await button(name).click(); await settled(); assert.equal(await chosen('tunings'), name); assert.equal(await page.locator('.tonal-guide').count() > 0, lines, what + name); assert.equal(await notes(), 12); }
      const voices = await run(() => heard.length); await drag(p, q); const {hz, done} = await run(n => heard.slice(n).find(v => v.groupId === 'draw'), voices), step = 12 * Math.log2(hz / 220); near(step, Math.round(step), 1e-6, what + 'a note drawn in 12-EDO is heard in it'); assert.equal(done, true);
      for (let i = 0; i < 5; i++) await button('Undo').click(); await settled();
      assert.deepEqual([await notes(), await chosen('tunings'), (await names()).length, await button('Undo').isDisabled()], [11, 'Just', 4, true], what + 'back to the start');
      await button('Redo').click(); await settled(); assert.equal(await notes(), 12);
      await button('Erase').click(); assert.equal(await chosen('tools'), 'Erase'); await page.locator('#roll').press('v'); assert.equal(await chosen('tools'), 'Select', what + 'keys and buttons agree');

      const ground = () => run(() => getComputedStyle(document.getElementById('roll')).backgroundColor), light = await ground();
      await button('Switch to dark theme').click(); const dark = await ground(); assert.notEqual(dark, light); await open(); assert.equal(await ground(), dark, what + 'the choice is kept'); await button('Switch to light theme').click();
    }
  },
};

// ---- Running them ----------------------------------------------------------------------------------------
const names = (process.env.XEN_BROWSERS ?? 'chromium').split(',').map(s => s.trim()).filter(Boolean), failed = [];
try {
  for (const name of names) {
    if (!playwright[name]) throw new Error('Unknown browser: ' + name);
    const browser = await playwright[name].launch(), began = Date.now();
    let done = 0;
    for (const [title, check] of Object.entries(checks)) {
      if (only && !title.includes(only)) continue;
      const context = await browser.newContext({viewport: {width: 1200, height: 860}}), page = await context.newPage(), errors = [];
      await outside(context);
      page.on('pageerror', error => { if (!/ResizeObserver loop/.test(error.message)) errors.push(error.message); });   // WebKit's note that a resize needs one more frame
      page.on('console', message => { if (message.type() === 'error' && !/favicon/.test(message.location().url)) errors.push(message.text()); });
      const run = (act, given) => page.evaluate(act, given), goto = path => page.goto(url + path);
      const spots = (...list) => run(list => list.map(([t, p]) => spot(t, p)), list);
      const middle = selector => run(selector => { const r = document.querySelector(selector).getBoundingClientRect(); return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2)}; }, selector);
      const hold = async (shift, act) => { if (shift) await page.keyboard.down('Shift'); await act(); if (shift) await page.keyboard.up('Shift'); };
      const drag = (from, to, {button = 'left', shift = false} = {}) => hold(shift, async () => { await page.mouse.move(from.x, from.y); await page.mouse.down({button}); await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2); await page.mouse.move(to.x, to.y); await page.mouse.up({button}); });
      const click = (at, {shift = false} = {}) => hold(shift, () => page.mouse.click(at.x, at.y));
      try {
        await goto('/');
        await check({page, run, goto, spots, middle, drag, click}, name);
        assert.deepEqual(errors, []);
        console.log('ok   ' + name + ': ' + title);
      } catch (error) { failed.push(name + ': ' + title); console.error('FAIL ' + name + ': ' + title + '\n' + (error.stack ?? error).split('\n').slice(0, 14).join('\n') + (errors.length ? '\n  page errors: ' + errors.join(' | ') : '')); }
      await context.close();
      done++;
    }
    await browser.close();
    if (!done) throw new Error('No check has "' + only + '" in its name.');
    console.log(name + ': ' + done + ' checks in ' + ((Date.now() - began) / 1000).toFixed(1) + ' s');
  }
} finally { server.close(); }
if (failed.length) { console.error('\nFAILED\n' + failed.join('\n')); process.exitCode = 1; }
else console.log('PASS XenRoll: ' + names.join(', '));
