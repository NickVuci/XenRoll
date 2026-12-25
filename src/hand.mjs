// The hand tool: one tool for a finger, without picking others first. Tap to add a note or to choose one, drag a
// note to move it, drag beside the notes to draw, and drag a grip to change a length. `gestures` calls this.
//
// Tuning steps and beats can be closer together on screen than a finger can tell apart. So the first few of them
// take a longer drag each, whatever the zoom, and words above the finger say how far it has gone. `nudge` and
// `stretch` are the same edits for a page's own buttons.
//
// A finger that rests before it moves carries the note instead: the note, or a new one, stays under the finger at the
// step and the line nearest to it. The page is told where it is, and can show that part larger beside the finger.
import {addBeats, inverseProjectedBeat, projectBeat} from 'xencore/rhythm';
import {createNote, findEvent, stretchedEvent} from 'xencore/music';
import {MAX_PITCH, MIN_PITCH} from 'xencore/project';
import {HEIGHT, WIDTH, hz} from './camera.mjs';
import {moveCommand, resizeCommand} from './commands.mjs';
import {resizeFromLeft} from './precision.mjs';
import {groupBounds} from './selection.mjs';

const START = 7;                    // CSS pixels before a tap becomes a drag
const RESTED = 140, LIFTING = 110;  // milliseconds: a finger was at rest for this long, and rolls for this long as it lifts
const SLOW = 6;                     // how many steps or lines are slow
const STEP = 14, LINE = 26;         // CSS pixels for each of them
const OTHER = 34;                   // a drag keeps to one direction until it goes this far in the other
const SHORTEST = .025, MOMENT = .5; // seconds; a moment is a tapped note's length while there is no tempo
const count = (n, word) => Math.abs(n) + ' ' + word + (Math.abs(n) === 1 ? '' : 's');

export function createHand(core) {
  const {session, camera, snap} = core;
  const tuned = () => session.snapshot().settings.snapSource === 'tonal';
  const perPixel = () => { const r = camera.size(), {plot, view} = camera; return {time: WIDTH / r.width / plot.width * view.span, pitch: HEIGHT / r.height / plot.height * view.range}; };
  const chosen = () => session.snapshot().realized.events.filter(e => core.selection.has(e.id));
  const clampPitch = p => Math.max(MIN_PITCH, Math.min(MAX_PITCH, p));

  // ---- Steps and lines ---------------------------------------------------------------------------------
  /** The pitch `n` steps of the tuning away, or as near as it goes. Without a tuning a step is 100 cents. */
  function step(pitch, n) {
    if (!tuned()) return clampPitch(pitch + n * 100);
    const way = Math.sign(n);
    for (let i = 0; i < Math.abs(n); i++) {
      let next = null;
      // The nearest step to a point that moves away twice as far each time: the first new one is the next one.
      for (let d = .5; next === null && d < MAX_PITCH - MIN_PITCH; d *= 2) {
        const found = snap.pitch(clampPitch(pitch + way * d)).pitch;
        if ((found - pitch) * way > 1e-6) next = found;
      }
      if (next === null) break;
      pitch = next;
    }
    return pitch;
  }
  /** The time `n` lines of the rhythm away. Without lines to snap to, a line is a quarter of a beat. */
  function line(time, n) {
    const way = Math.sign(n);
    for (let i = 0; i < Math.abs(n); i++) {
      let next;
      if (snap.on()) {
        const from = time + way * 1e-6 * Math.max(1, time);
        if (from < 0) break;
        try { next = snap.time(from, {direction: way > 0 ? 'next' : 'previous'}); } catch { break; }
      } else next = Math.max(0, time + way * beat(time) / 4);
      if ((next - time) * way <= 1e-7) break;
      time = next;
    }
    return time;
  }
  function beat(time) {
    const map = session.snapshot().value.project.tempoMap;
    return map ? projectBeat(map, addBeats(inverseProjectedBeat(map, time), '1')).seconds - time : MOMENT;
  }
  function length(seconds, at) {
    if (!session.snapshot().value.project.tempoMap) return Math.abs(seconds).toFixed(2) + ' s';
    const n = Math.round(Math.abs(seconds) / beat(at) * 100) / 100;
    return n === .5 ? '½ beat' : String(n).replace(/\.5$/, '½') + (n === 1 ? ' beat' : ' beats');
  }

  // How many steps or lines a drag of `d` pixels is, when they are `gap` pixels apart. The one it is on holds
  // until the finger is clearly past it, so letting go doesn't change it.
  function along(d, gap, slow, was) {
    gap = Math.max(4, gap); slow = Math.max(slow, gap);
    const far = Math.abs(d), at = Math.sign(d) * (far < slow * SLOW ? far / slow : SLOW + (far - slow * SLOW) / gap);
    return Math.abs(at - was) < .68 ? was : Math.round(at);
  }

  // ---- A drag ------------------------------------------------------------------------------------------
  const far = (e, g) => Math.hypot(e.clientX - g.clientX, e.clientY - g.clientY) >= START;
  /** The finger has gone far enough to mean something. What it is doing from now on is an ordinary gesture. */
  function decide(g, e) {
    const {realized} = session.snapshot();
    Object.assign(g, {hand: true, dragged: true, steps: 0, lines: 0, sideways: Math.abs(e.clientX - g.clientX) >= Math.abs(e.clientY - g.clientY)});
    if (g.grip) {
      g.original = findEvent(realized, [...core.selection][0]);
      Object.assign(g, {tool: 'resize', side: g.grip, id: g.original.id});
    } else {
      g.original = findEvent(realized, g.hit);
      g.originals = core.selection.has(g.hit) ? chosen() : [g.original];
      Object.assign(g, {tool: 'move', id: g.hit, bounds: groupBounds(g.originals)});
    }
    core.justDrawn = null;
    core.emit('editstart');
  }
  const cents = d => (d > 0 ? '+' : '−') + Math.abs(d).toFixed(1) + '¢';
  function move(g, e) {
    let dx = e.clientX - g.clientX, dy = g.clientY - e.clientY;
    if (Math.abs(g.sideways ? dy : dx) > OTHER) g.both = true;
    if (!g.both) { if (g.sideways) dy = 0; else dx = 0; }
    const unit = perPixel(), from = g.original.pitchCurve[0].pitch, start = g.bounds.start;
    let to = from, time = start;
    if (tuned()) {
      if (dy) g.steps = along(dy, Math.abs(step(from, Math.sign(dy)) - from) / unit.pitch, STEP, g.steps);
      to = step(from, dy ? g.steps : 0);
    } else to = clampPitch(from + dy * unit.pitch);
    if (snap.on()) {
      if (dx) g.lines = along(dx, Math.abs(line(start, Math.sign(dx)) - start) / unit.time, LINE, g.lines);
      time = line(start, dx ? g.lines : 0);
    } else time = Math.max(0, start + dx * unit.time);
    const words = [to !== from && (tuned() ? (g.steps > 0 ? 'Up ' : 'Down ') + count(g.steps, 'step') : cents(to - from)),
      time !== start && length(time - start, start) + (time > start ? ' later' : ' earlier')].filter(Boolean);
    g.words = words.join(', ') || 'Where it was';
    g.previewEvents = null;
    g.moveCommand = words.length ? shift(g.originals, g.original, to, time - start) : null;
  }
  function shift(events, lead, to, seconds) {
    const from = lead.pitchCurve[0].pitch;
    return moveCommand(session.snapshot().value, events, from, groupBounds(events), seconds, to - from,
      {vertical: to !== from, horizontal: seconds !== 0, snap: snap.on(), pitchSource: session.snapshot().settings.snapSource, pitchSnap: () => to});
  }
  /** One end of a note at another time. The note as it would be, or null when that is where it is. */
  function reach(note, side, time) {
    const left = side === 'left', end = note.start + note.duration;
    if (Math.abs(time - (left ? note.start : end)) < 1e-9) return null;
    return left ? resizeFromLeft(note, time, SHORTEST) : stretchedEvent(note, time - note.start);
  }
  function resize(g, e) {
    const {original: note, side} = g, left = side === 'left', edge = left ? note.start : note.start + note.duration, dx = e.clientX - g.clientX, unit = perPixel();
    let time;
    if (snap.on()) {
      g.lines = along(dx, Math.abs(line(edge, Math.sign(dx) || 1) - edge) / unit.time, LINE, g.lines);
      time = line(edge, g.lines);
    } else time = Math.max(0, edge + dx * unit.time);
    const longer = left ? edge - time : time - edge;
    if (note.duration + longer < SHORTEST) return;   // it stays as short as it was
    g.previewEvent = reach(note, side, time);
    g.words = g.previewEvent ? length(longer, note.start) + (longer > 0 ? ' longer' : ' shorter') : 'As it was';
  }

  // ---- Carrying a note -----------------------------------------------------------------------------------
  /** The finger has rested on a note, or beside the notes: take that note, or a new one, along from here. */
  function lift(g) {
    const {realized} = session.snapshot();
    if (g.hit) {
      g.original = findEvent(realized, g.hit);
      g.originals = core.selection.has(g.hit) ? chosen() : [g.original];
      Object.assign(g, {tool: 'move', id: g.hit, bounds: groupBounds(g.originals), to: g.original.pitchCurve[0].pitch});
      g.raw = g.to; g.at = g.from = g.bounds.start;
      if (!core.selection.has(g.hit)) core.select([g.hit]);
    } else {
      Object.assign(g, {tool: 'note', id: core.freshId(), raw: g.startPitch, to: snap.pitch(g.startPitch).pitch});
      g.at = g.from = snap.on() ? snap.cellStart(g.startTime) : g.startTime;
      core.select([]);
    }
    Object.assign(g, {hand: true, dragged: true, carried: true, rests: [{to: g.to, at: g.at, since: performance.now()}]});
    core.justDrawn = null;
    core.emit('editstart');
  }
  /** The step and the line nearest to the finger. False when they are the ones it has. */
  function follow(g, e) {
    const unit = perPixel(), {view} = camera, was = [g.to, g.at];
    const pitch = Math.max(view.low, Math.min(view.low + view.range, g.raw + (g.clientY - e.clientY) * unit.pitch)), time = Math.max(0, g.from + (e.clientX - g.clientX) * unit.time);
    // Halfway between two, a finger that rests would flicker. So it holds on to the one it has a hair longer.
    const nearer = (next, now, want, hair) => Math.abs(want - next) + Math.min(.12 * Math.abs(next - now), hair) < Math.abs(want - now) ? next : now;
    g.to = tuned() ? nearer(snap.pitch(pitch).pitch, g.to, pitch, unit.pitch) : clampPitch(pitch);
    if (snap.on()) { try { g.at = nearer(snap.time(time), g.at, time, 2 * unit.time); } catch { /* no line there */ } } else g.at = time;
    const apart = tuned() ? Math.abs(step(g.to, pitch > g.to ? 1 : -1) - g.to) : 0;
    g.between = apart ? Math.max(-.5, Math.min(.5, (pitch - g.to) / apart)) : 0;
    if (g.to === was[0] && g.at === was[1]) return false;
    g.rests.push({to: g.to, at: g.at, since: performance.now()});
    return true;
  }
  /** A finger rolls a little as it lifts. Go back to where it rested just before that. True when that is somewhere else. */
  function settle(g) {
    const now = performance.now(), {to, at} = g;
    for (let i = g.rests.length - 1; i >= 0; i--) {
      const until = g.rests[i + 1]?.since ?? now;
      if (now - until > LIFTING) break;
      if (until - g.rests[i].since >= RESTED) { g.to = g.rests[i].to; g.at = g.rests[i].at; break; }
    }
    return g.to !== to || g.at !== at;
  }
  function carry(g) {
    if (g.tool === 'note') { g.startPitch = g.to; g.draft = noteAt(g.id, g.at, g.to); return; }
    g.previewEvents = null;
    const moves = g.to !== g.original.pitchCurve[0].pitch || g.at !== g.bounds.start;
    g.moveCommand = moves ? shift(g.originals, g.original, g.to, g.at - g.bounds.start) : null;
  }

  // ---- A tap -------------------------------------------------------------------------------------------
  /** Choose the note under the finger. Beside the notes, let go of the chosen ones; with none chosen, or right
   * after adding one, return the note to add there. */
  function tap(g) {
    if (g.grip) return null;
    if (g.hit) {
      const ids = new Set(core.selection), had = ids.has(g.hit), alone = ids.size === 1;
      if (!core.several) ids.clear();
      if (core.several && had) ids.delete(g.hit); else if (core.several || !had || !alone) ids.add(g.hit);
      core.select(ids);
      return null;
    }
    if (core.selection.size && !(core.justDrawn && core.selection.has(core.justDrawn))) { core.several = false; core.select([]); return null; }
    return noteAt(core.freshId(), snap.on() ? snap.cellStart(g.startTime) : g.startTime, snap.pitch(g.startPitch).pitch);
  }
  /** A new note, a beat long. */
  function noteAt(id, start, pitch) {
    const wanted = start + beat(start), end = snap.on() ? snap.time(wanted, {minSeconds: start + SHORTEST}) : wanted;
    return createNote({id, start, duration: end - start, pitch});
  }

  // ---- For a page's buttons ----------------------------------------------------------------------------
  /** Sound a pitch for a moment. */
  function hear(pitch, id = null) {
    let voice = null;
    try { voice = core.audition?.(hz(pitch), {id, pointerType: 'touch'}) ?? null; } catch (error) { core.notice('Audition: ' + error.message, {error: true}); }
    if (voice) setTimeout(() => voice.finish(), 300);
  }
  function edit(change) {
    core.cancel();
    const events = chosen();
    if (!events.length) return false;
    core.emit('editstart');
    try { return change(events); }
    catch (error) { core.notice(error.message, {error: true}); return false; }
    finally { core.render(); }
  }
  /** Move the chosen notes by steps of the tuning, octaves, and lines of the rhythm. Each keeps its place among them. */
  const nudge = ({steps = 0, octaves = 0, lines = 0} = {}) => edit(events => {
    const [lead] = events, from = lead.pitchCurve[0].pitch, {start} = groupBounds(events);
    let to = from;
    if (octaves) { to = clampPitch(from + 1200 * octaves); if (tuned()) to = snap.pitch(to).pitch; }
    if (steps) to = step(to, steps);
    const seconds = lines ? line(start, lines) - start : 0;
    if (to === from && !seconds) return false;
    const changed = core.commit(session.prepare(shift(events, lead, to, seconds)), 'Move ' + core.count(events.length));
    if (to !== from) hear(to, lead.id);
    return changed;
  });
  /** Move the end of each chosen note by lines of the rhythm: longer, or shorter when it is less than 0. */
  const stretch = lines => edit(events => {
    let changed = false;
    for (const {id} of events) {
      const note = findEvent(session.snapshot().realized, id), end = line(note.start + note.duration, lines);
      const next = end - note.start >= SHORTEST ? reach(note, 'right', end) : null;
      if (next) changed = core.commit(session.prepare(resizeCommand(session.snapshot().value, note, 'right', next, {snap: snap.on(), selection: session.snapshot().settings.rhythmTargets})), 'Resize event') || changed;
    }
    return changed;
  });

  return {far, decide, move, resize, lift, follow, settle, carry, tap, length, hear, nudge, stretch};
}
