// What the browser tests load into an empty page: the roll, XenCore, and a few helpers to use it with.
import {pitchToHz, hzToPitch} from 'xencore';
import * as music from 'xencore/music';
import * as rhythm from 'xencore/rhythm';
import * as project from 'xencore/project';
import {createXenRoll} from '../src/index.mjs';

/** A project from plain notes: [id, start, duration, pitch] or [id, start, duration, [[offset, pitch], …]]. */
function document_(notes = [], {tempo = null, grids = null, context = null} = {}) {
  const events = notes.map(([id, start, duration, pitch]) => music.createSecondsEvent({id, start, duration, amplitude: .14,
    pitchCurve: Array.isArray(pitch) ? pitch.map(([offsetSeconds, pitch]) => ({offsetSeconds, pitch})) : [{offsetSeconds: 0, pitch}]}));
  return project.createPitchDocument({
    project: music.createPitchContourProject({events, ...(tempo ? {tempoMap: rhythm.createConstantTempoMap(tempo)} : {}), ...(context ? {context} : {})}),
    ...(grids ? {rhythm: rhythm.createReferenceCollection(grids)} : {}),
  });
}

/** 5edo from 220 Hz. */
const fiveEdo = () => project.proposeTonalContext(null, {kind: 'create', spec: {kind: 'equal', referenceId: 'edo5', period: '2/1', divisions: '5', newRoot: true, rootId: 'root', rootHz: 220, mode: '', transpose: '1/1'}}).context;

/** Put a roll on the page. Everything it says is kept in `log`. */
function make({notes, music: musical, on = 'roll', session, ...options} = {}) {
  const used = session ?? project.createPitchWorkstationSession(document_(notes, musical));
  const roll = createXenRoll(document.getElementById(on), {session: used, ...options}), log = [];
  for (const type of ['edit', 'editstart', 'clipboard', 'tool', 'press', 'seek', 'timeline', 'notice']) {
    roll.on(type, detail => log.push([type, detail.kind ?? detail.tool ?? detail.phase ?? detail.message ?? '', detail.changed ?? detail.time ?? detail.error ?? null]));
  }
  roll.render();
  return Object.assign(window, {roll, session: used, log});
}

const events = () => session.snapshot().realized.events;
const note = id => events().find(e => e.id === id);
const steps = () => { let n = 0; while (session.undo()) n++; for (let i = 0; i < n; i++) session.redo(); return n; };

/** Where a time and pitch are on the page, in whole CSS pixels, and what the roll takes that pixel for. */
function spot(time, pitch, which = roll) {
  const {x, y, pixel, timeAt, pitchAt} = which.geometry(), box = which.element.getBoundingClientRect();
  const left = Math.round(x(time) / pixel.x), top = Math.round(y(pitch) / pixel.y);
  return {x: box.left + left, y: box.top + top, time: timeAt(left * pixel.x), pitch: pitchAt(top * pixel.y)};
}

// Fingers, the same in every browser: Playwright can only tap. The roll captures the pointers it follows, which
// a browser allows only for real ones, so that is stood in for.
const down = new Map();
function finger(id, type, x, y) {
  const {element} = roll, held = element.held ??= new Set();
  element.setPointerCapture = pointer => held.add(pointer);
  element.hasPointerCapture = pointer => held.has(pointer);
  element.releasePointerCapture = pointer => held.delete(pointer);
  if (type === 'down') down.set(id, down.size === 0);
  const target = held.has(id) ? element : document.elementFromPoint(x, y) ?? element;
  const made = new PointerEvent('pointer' + type, {pointerId: id, pointerType: 'touch', isPrimary: down.get(id) ?? false, clientX: x, clientY: y, button: type === 'move' ? -1 : 0, buttons: type === 'up' || type === 'cancel' ? 0 : 1, bubbles: true, cancelable: true, composed: true});
  target.dispatchEvent(made);
  if (type === 'up' || type === 'cancel') down.delete(id);
  return made.defaultPrevented;
}
const frame = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));

Object.assign(window, {make, events, note, steps, spot, finger, frame, document_, fiveEdo, createXenRoll, pitchToHz, hzToPitch, music, rhythm, project});
