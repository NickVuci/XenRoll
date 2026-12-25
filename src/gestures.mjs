// What a pointer does on the roll: draw, move, resize, erase, choose with a box, scrub, pan and pinch.
//
// `core.gesture` is what one pointer is doing until it lets go. The project doesn't change before then: the
// gesture asks the session to prepare the edit, shows the result, and commits it once at the end. Escape, a
// second finger or a lost pointer drops it.
import {MAX_POINTS, createEvent, createNote, findEvent, stretchedEvent} from 'xencore/music';
import {HEIGHT, WIDTH, hz} from './camera.mjs';
import {drawCommand, moveCommand, resizeCommand} from './commands.mjs';
import {anchoredView, resizeFromLeft} from './precision.mjs';
import {groupBounds, marqueeIds, selectionRect} from './selection.mjs';
import {clamp, node} from './dom.mjs';

const SHORTEST = .025;   // seconds
const HOLD = 170;        // milliseconds before a finger that rests carries a note
const draws = tool => tool === 'note' || tool === 'curve';

export function createGestures(core) {
  const {element, session, camera, snap, tip, hand, layers: {cell}, emit, notice} = core, {plot, point, inside, timeAt, pitchAt} = camera;
  const fingers = new Map();   // the pointers that pan or pinch, and where they are
  let held = null;             // where they, and the view, were when the first or second one came down
  const listen = (target, type, handler, options) => target.addEventListener(type, handler, {signal: core.signal, ...options});
  const focus = () => element.focus({preventScroll: true});
  const letGo = pointer => { if (element.hasPointerCapture(pointer)) element.releasePointerCapture(pointer); };
  const distance = (e, g) => Math.hypot(e.clientX - g.clientX, e.clientY - g.clientY);

  // ---- The cell a click would fill ---------------------------------------------------------------------
  const hideCell = () => cell.replaceChildren();
  function showCell(p) {
    if (core.gesture || !draws(core.tool) || !snap.on() || !inside(p)) { hideCell(); return; }
    try {
      const t = timeAt(p.x), start = snap.cellStart(t), end = snap.cellEnd(t, start + SHORTEST);
      const a = Math.max(plot.left, camera.x(start)), b = Math.min(plot.right, camera.x(end));
      if (!(b > a)) { hideCell(); return; }
      const rect = cell.firstChild ?? cell.appendChild(node('rect', {class: 'snap-cell'}));
      for (const [name, value] of Object.entries({x: a, width: b - a, y: plot.top, height: plot.height})) rect.setAttribute(name, value);
      rect.dataset.start = String(start);
      rect.dataset.end = String(end);
    } catch { hideCell(); }
  }

  // ---- What a gesture needs ----------------------------------------------------------------------------
  // The page may play the pitch being drawn or moved.
  function sound(g, pitch, pointerType) {
    try { g.voice = core.audition?.(hz(pitch), {id: g.tool === 'move' ? g.id : null, pointerType}) ?? null; }
    catch (error) { notice('Audition: ' + error.message, {error: true}); }
  }
  function retune(g, pitch) {
    if (!g.voice) return;
    try { g.voice.retuneHz(hz(pitch)); } catch (error) { notice('Audition: ' + error.message, {error: true}); }
  }
  // Drawing and choosing change the selection as they go. This puts it back.
  function restore(g) {
    if (!g.selectionBefore) return;
    core.select(g.selectionBefore);
    core.justDrawn = g.drawnBefore ?? null;
    core.overlap = g.overlapBefore;
  }
  function say(p) {
    if (!inside(p)) return;
    const g = core.gesture;
    emit('pointer', {time: timeAt(p.x), pitch: tip.effectivePitch(pitchAt(p.y)), note: g?.draft ?? g?.previewEvents?.get(g.id) ?? g?.previewEvent ?? null});
  }

  // The note or curve being drawn. With time snapping it fills the cells the pointer has covered: from the
  // guide at or before it to the guide after it, so it is always under the pointer.
  function draft(g) {
    if (g.tool === 'note') {
      if (!snap.on()) {
        const start = Math.min(g.startTime, g.lastTime), finish = Math.max(g.startTime, g.lastTime);
        return createNote({id: g.id, start, duration: Math.max(SHORTEST, finish - start), pitch: g.startPitch});
      }
      // To the right it grows to the end of the pointer's cell. To the left it starts there and keeps the first cell.
      const left = g.lastTime < g.rawStartTime, start = left ? snap.cellStart(g.lastTime) : g.startTime;
      const finish = snap.cellEnd(left ? g.rawStartTime : g.lastTime, start + SHORTEST);
      return createNote({id: g.id, start, duration: finish - start, pitch: g.startPitch});
    }
    const last = g.points.at(-1);
    if (!snap.on()) return createEvent({id: g.id, start: g.startTime, duration: Math.max(SHORTEST, last.offsetSeconds), amplitude: .14, pitchCurve: g.points});
    // The whole stroke is stretched over the snapped time, so moving its start neither holds a pitch nor loses
    // what was drawn before it.
    const end = snap.cellEnd(g.rawStartTime + last.offsetSeconds, g.startTime + SHORTEST), duration = end - g.startTime;
    const pitchCurve = last.offsetSeconds === 0 ? g.points : g.points.map((p, i) => ({
      offsetSeconds: i === g.points.length - 1 ? duration : p.offsetSeconds / last.offsetSeconds * duration, pitch: p.pitch}));
    return createEvent({id: g.id, start: g.startTime, duration, amplitude: .14, pitchCurve});
  }

  // Ask the session what the edit would do. What is shown from here on is its answer.
  function prepare(g) {
    const {value: doc, settings} = session.snapshot(), options = {snap: snap.on(), selection: settings.rhythmTargets, guideBeats: g.guideBeats};
    if (g.draft) g.prepared = session.prepare(drawCommand(doc, g.draft, doc.project.tempoMap ? core.settings().newNotes : 'seconds', options));
    else if (g.previewEvent) {
      g.prepared = session.prepare(resizeCommand(doc, g.original, g.side, g.previewEvent, options));
      g.previewEvent = findEvent(g.prepared.realized, g.id);
    } else if (g.moveCommand) {
      g.prepared = session.prepare(g.moveCommand);
      g.previewEvents = new Map(g.prepared.realized.events.filter(e => g.originals.some(o => o.id === e.id)).map(e => [e.id, e]));
    }
  }

  // Everything the eraser has passed over, looked for every 5 CSS pixels so a quick stroke misses nothing.
  function erase(g, e) {
    const from = g.lastPointer ?? e, count = Math.max(1, Math.ceil(Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) / 5));
    for (let i = 1; i <= count; i++) {
      const t = i / count, p = point({clientX: from.clientX + (e.clientX - from.clientX) * t, clientY: from.clientY + (e.clientY - from.clientY) * t});
      const [id] = inside(p) ? core.notes.at(p, g.radius) : [];
      if (id) g.erased.add(id);
    }
    g.lastPointer = {x: e.clientX, y: e.clientY, clientX: e.clientX, clientY: e.clientY};
    core.queueNotes();
  }

  // ---- One stroke, from start to end -------------------------------------------------------------------
  function begin(e) {
    const p = point(e), {tool} = core;
    if (p.x >= plot.left && p.x <= plot.right && p.y >= 0 && p.y < plot.top && !fingers.size) {
      e.preventDefault(); focus();
      const target = timeAt(p.x);
      core.gesture = {pointer: e.pointerId, tool: 'seek', origin: core.playhead, target};
      if (e.pointerType !== 'touch') element.setPointerCapture(e.pointerId);
      emit('seek', {phase: 'start', time: target});
      core.movePlayhead(target);
      return;
    }
    if (tool === 'pan' && e.button !== 2) { beginPan(e); return; }
    // A grip of the hand tool can lie outside the plot, when the note begins or ends at its edge.
    const grip = tool === 'hand' && e.button !== 2 ? e.target.closest('[data-grip]')?.dataset.grip : null;
    if (grip) { e.preventDefault(); focus(); }
    else {
      if (p.x < plot.left || p.x > plot.right || p.y > plot.bottom) return;
      e.preventDefault(); focus();
      if (p.y < plot.top) return;
    }
    const t = timeAt(p.x), pitch = pitchAt(p.y), touch = e.pointerType === 'touch';
    const before = {selectionBefore: [...core.selection], overlapBefore: core.overlap.slice()};
    if (tool === 'erase' || e.button === 2) {
      core.gesture = {pointer: e.pointerId, tool: 'erase', erased: new Set(), radius: touch ? 10 : 6};
      erase(core.gesture, e);
    } else if (tool === 'hand') {
      core.gesture = {pointer: e.pointerId, tool: 'hand', contact: e, startTime: t, startPitch: pitch, clientX: e.clientX, clientY: e.clientY, ...before, touch, guideBeats: new Map(),
        grip, hit: grip ? null : core.notes.at(p, touch ? 23 : 10)[0] ?? null};
      const g = core.gesture;
      if (touch && !grip && !core.several) g.rest = setTimeout(() => lift(g), HOLD);
    } else if (tool === 'select') {
      const additive = e.shiftKey || touch, left = e.target.closest('[data-left-resize-id]')?.dataset.leftResizeId;
      const resize = e.shiftKey ? null : left ?? e.target.closest('[data-resize-id]')?.dataset.resizeId;
      core.overlap = core.notes.at(p);
      const hit = resize ?? core.overlap[0];
      const common = {pointer: e.pointerId, startTime: t, startPitch: pitch, clientX: e.clientX, clientY: e.clientY, ...before, additive, touch, guideBeats: new Map()};
      if (!hit) {
        if (!additive) core.select([]);
        core.gesture = {...common, tool: 'marquee'};
      } else if (e.shiftKey) core.gesture = {...common, tool: 'toggle', id: hit};   // never moves the note by accident
      else {
        if (!touch && !core.selection.has(hit)) core.select([hit]);
        const {realized} = session.snapshot(), original = findEvent(realized, hit);
        const originals = core.selection.has(hit) ? realized.events.filter(n => core.selection.has(n.id)) : [original];
        const g = core.gesture = {...common, tool: resize ? 'resize' : 'move', side: left ? 'left' : 'right', id: hit, original, originals, bounds: groupBounds(originals)};
        if (!resize && originals.length === 1) sound(g, original.pitchCurve[0].pitch, e.pointerType);
      }
    } else if (!beginDrawing(e, tool, t, pitch, before)) return;
    if (!touch) element.setPointerCapture(e.pointerId);
    core.drawNotes();
  }
  /** Start a note or a curve. False when there is nothing to snap to. */
  function beginDrawing(e, tool, t, pitch, before) {
    let drawn, onset;
    try { drawn = snap.pitch(pitch).pitch; } catch (error) { notice(error.message, {error: true}); core.drawNotes(); return false; }
    const drawnBefore = core.justDrawn;
    emit('editstart');
    core.select([]); core.overlap = [];
    try { onset = snap.on() ? snap.cellStart(t) : t; } catch (error) { notice(error.message, {error: true}); return false; }
    const g = core.gesture = {pointer: e.pointerId, tool, id: core.freshId(), startTime: onset, rawStartTime: t, lastTime: t, startPitch: drawn, ...before, drawnBefore,
      points: [{offsetSeconds: 0, pitch: drawn}], guideBeats: new Map()};
    try {
      if (snap.on()) snap.time(t);
      g.draft = draft(g);
      sound(g, drawn, e.pointerType);
      prepare(g);
    } catch (error) { abort(); notice(error.message, {error: true}); return false; }
    return true;
  }

  // With the hand tool, a finger that has rested carries the note under it, or a new one.
  function lift(g) {
    if (core.gesture !== g || g.tool !== 'hand') return;
    try {
      hand.lift(g);
      if (g.tool === 'note' || g.originals.length === 1) sound(g, g.to, 'touch');
      hand.follow(g, g.reached ?? g);
      place(g);
    } catch (error) { abort(); notice(error.message, {error: true}); return; }
    carried(g, 'start');
    core.drawNotes();
  }
  // Prepare the edit for where the note is now.
  function place(g) {
    if (g.prepared) session.cancel(g.prepared);
    g.prepared = null; g.moveCommand = null;
    hand.carry(g);
    prepare(g);
    retune(g, g.to);
  }
  function carried(g, phase) {
    const note = g.draft ?? g.previewEvents?.get(g.id) ?? g.original;
    emit('carry', {phase, note, isNew: !!g.draft, between: g.between ?? 0, clientX: g.reached?.clientX ?? g.clientX, clientY: g.reached?.clientY ?? g.clientY});
  }

  function update(e) {
    let g = core.gesture;
    if (!g || e.pointerId !== g.pointer) return;
    g.reached = {clientX: e.clientX, clientY: e.clientY};
    if (g.tool === 'hand') {
      if (!hand.far(e, g)) return;
      if (g.grip || g.hit) {
        hand.decide(g, e);
        if (g.tool === 'move' && g.originals.length === 1) sound(g, g.original.pitchCurve[0].pitch, e.pointerType);
      } else {
        const {touchPoint} = g;
        core.gesture = null;
        if (!beginDrawing(g.contact, 'note', g.startTime, g.startPitch, {selectionBefore: g.selectionBefore, overlapBefore: g.overlapBefore})) return;
        core.gesture.touchPoint = touchPoint;
        g = core.gesture;
      }
    }
    const p = point(e), t = timeAt(p.x), pitch = pitchAt(p.y);
    if (g.tool === 'erase') { erase(g, e); return; }
    if (g.carried) {
      g.lastPointer = {x: e.clientX, y: e.clientY};
      try { if (hand.follow(g, e)) { g.error = null; place(g); say(p); core.queueNotes(); } }
      catch (error) { g.error = error; g.prepared = null; g.previewEvents = null; notice(error.message, {error: true}); core.queueNotes(); }
      carried(g, 'move');
      return;
    }
    if (g.tool === 'seek') { g.target = t; g.lastPointer = {x: e.clientX, y: e.clientY}; core.movePlayhead(t); emit('seek', {phase: 'move', time: t}); return; }
    try {
      if (g.prepared) session.cancel(g.prepared);
      g.prepared = null; g.moveCommand = null; g.lastPointer = {x: e.clientX, y: e.clientY};
      if (g.guideBeats) {
        const onset = g.guideBeats.get(g.startTime);
        g.guideBeats.clear();
        if (onset !== undefined) g.guideBeats.set(g.startTime, onset);
      }
      if (g.tool === 'note') { g.lastTime = t; g.draft = draft(g); if (core.tool === 'hand') g.words = hand.length(g.draft.duration, g.draft.start); }
      else if (g.tool === 'curve') {
        const snapped = snap.pitch(pitch).pitch, offset = t - g.rawStartTime;
        if (offset > g.points.at(-1).offsetSeconds && g.points.length < MAX_POINTS) { g.points.push({offsetSeconds: offset, pitch: snapped}); retune(g, snapped); }
        g.draft = draft(g);
      } else if (g.tool === 'marquee') {
        if (distance(e, g) >= (g.touch ? 6 : 3)) g.dragged = true;
        if (g.dragged) {
          g.marquee = selectionRect(g.startTime, g.startPitch, t, pitch);
          core.select(marqueeIds(session.snapshot().realized.events, g.marquee, g.additive ? g.selectionBefore : []));
        }
      } else if (g.hand) hand[g.tool](g, e);
      else if (g.tool === 'move') move(g, e, t, pitch);
      else if (g.tool === 'resize' && !resize(g, e, t)) return;
      prepare(g);
      if (g.tool === 'move' && g.previewEvents) retune(g, g.previewEvents.get(g.id).pitchCurve[0].pitch);
      g.error = null;
      say(p);
      core.queueNotes();
    } catch (error) {
      if (g.prepared) session.cancel(g.prepared);
      g.error = error; g.prepared = null; g.previewEvent = null; g.previewEvents = null;
      notice(error.message, {error: true});
      core.queueNotes();
    }
  }
  function move(g, e, t, pitch) {
    if (distance(e, g) >= (g.touch ? 6 : 3)) g.dragged = true;
    if (!g.dragged) return;
    if (g.touch && !core.selection.has(g.id)) core.select([g.id]);
    emit('editstart');
    g.moveCommand = moveCommand(session.snapshot().value, g.originals, g.original.pitchCurve[0].pitch, g.bounds, t - g.startTime, pitch - g.startPitch, {
      vertical: Math.abs(e.clientY - g.clientY) >= 2, horizontal: e.clientX !== g.clientX, snap: snap.on(),
      pitchSource: session.snapshot().settings.snapSource, pitchSnap: (raw, min, max) => snap.pitch(raw, min, max).pitch});
    g.previewEvents = null;
  }
  // False while a finger has not moved far enough to mean it.
  function resize(g, e, t) {
    if (g.touch && !g.dragged && Math.abs(e.clientX - g.clientX) < 4) return false;
    g.dragged = true;
    if (e.clientX === g.clientX) { g.previewEvent = null; return true; }
    emit('editstart');
    const {original} = g, end = original.start + original.duration, min = Math.min(SHORTEST, original.duration), left = g.side === 'left';
    let target = (left ? original.start : end) + t - g.startTime;
    if (snap.on()) {
      target = left ? snap.time(Math.max(0, Math.min(target, end - min)), {maxSeconds: end - min}) : snap.time(Math.max(original.start + min, target), {minSeconds: original.start + min});
    }
    g.previewEvent = left ? resizeFromLeft(original, target, SHORTEST) : stretchedEvent(original, Math.max(min, target - original.start));
    return true;
  }

  // Turn the gesture into one edit, or a choice of notes.
  function finish(g) {
    if (g.tool === 'hand') {
      const added = hand.tap(g);
      if (!added) return;
      emit('editstart');
      Object.assign(g, {id: added.id, draft: added});
      prepare(g);
      hand.hear(added.pitchCurve[0].pitch);
    }
    if (g.tool === 'erase') core.deleteNotes([...g.erased]);
    else if (g.draft) {
      if (!g.prepared) throw Error('Missing validated draw preview.');
      core.commit(g.prepared, 'Draw event');
      core.select([g.id]); core.justDrawn = g.id;
      notice('Event added.', {edit: true});
    } else if (g.touch && g.tool === 'marquee' && !g.dragged) { core.select([]); core.overlap = []; }
    else if (g.tool === 'toggle' || g.touch && !g.dragged && (g.tool === 'move' || g.tool === 'resize')) {
      const ids = new Set(g.selectionBefore);
      if (!ids.delete(g.id)) ids.add(g.id);
      core.select(ids);
    } else if (g.tool === 'move') {
      const n = g.originals.length;
      if (!g.dragged) core.select([g.id]);
      else if (g.previewEvents && g.prepared && core.commit(g.prepared, 'Move ' + core.count(n))) notice(n === 1 ? 'Event moved.' : 'Moved ' + n + ' events.', {edit: true});
    } else if (g.previewEvent && g.prepared && core.commit(g.prepared, 'Resize event')) notice('Event resized.', {edit: true});
  }
  function end(e) {
    const g = core.gesture;
    if (g.lastPointer?.x !== e.clientX || g.lastPointer?.y !== e.clientY) update(e);
    if (g.carried && !g.error && hand.settle(g)) try { place(g); } catch (error) { g.error = error; }
    clearTimeout(g.rest);
    core.gesture = null;
    if (g.error) g.voice?.release(); else g.voice?.finish();
    if (g.tool === 'seek') { letGo(e.pointerId); emit('seek', {phase: 'end', time: g.target}); return; }
    try {
      if (g.error) throw g.error;
      finish(g);
    } catch (error) { restore(g); notice(error.message, {error: true}); }
    letGo(e.pointerId);
    if (g.carried) carried(g, 'end');
    core.render();
  }
  /** Drop what the pointer is doing. `redraw` false leaves the drawing to the caller. */
  function abort({keepCapture = false, redraw = true} = {}) {
    const g = core.gesture;
    if (!g) return;
    core.gesture = null;
    cancelAnimationFrame(g.waiting); clearTimeout(g.rest);
    g.voice?.release();
    if (g.prepared && redraw) session.cancel(g.prepared);
    restore(g);
    if (g.tool === 'seek') { core.movePlayhead(g.origin); emit('seek', {phase: 'cancel', time: g.origin}); }
    if (g.carried) carried(g, 'cancel');
    if (!keepCapture) letGo(g.pointer);
    if (redraw) core.drawNotes();
  }

  // ---- Panning and pinching ----------------------------------------------------------------------------
  function spread() {
    const [p, q = p] = fingers.values(), size = camera.size();   // the drawing is stretched, so measure on screen
    return {x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, distance: Math.hypot((q.x - p.x) * size.width / WIDTH, (q.y - p.y) * size.height / HEIGHT)};
  }
  const hold = () => { held = fingers.size ? {...spread(), view: {...camera.view}} : null; };
  function beginPan(e) {
    const p = point(e);
    if (!fingers.size && !inside(p) || fingers.size >= 2) return;
    e.preventDefault(); focus();
    fingers.set(e.pointerId, p);
    element.setPointerCapture(e.pointerId);
    hold();
  }
  function movePan(e) {
    fingers.set(e.pointerId, point(e));
    // One finger left over from a pinch doesn't go back to drawing or panning.
    if (!held || core.tool !== 'pan' && fingers.size < 2) return;
    const now = spread(), a = camera.fraction(held), b = camera.fraction(now), {view} = held;
    const scale = fingers.size === 2 && held.distance > 0 ? held.distance / Math.max(1, now.distance) : 1;
    const span = clamp(view.span * scale, .25, camera.longest(view.span)), range = clamp(view.range * scale, 120, camera.widest);
    core.setView(anchoredView(view, {timeFraction: a.t, pitchFraction: a.p, span, range, nextTimeFraction: b.t, nextPitchFraction: b.p}), {keep: true});
  }
  function endPan(e) { fingers.delete(e.pointerId); letGo(e.pointerId); hold(); }
  function clearPan() {
    const pointers = [...fingers.keys()];
    fingers.clear(); held = null;
    pointers.forEach(letGo);
  }

  // ---- The pointer -------------------------------------------------------------------------------------
  // A finger waits one frame, in case a second one makes it a pinch. Moving or lifting it settles that sooner.
  function startTouch(g) {
    if (core.gesture !== g) return;
    cancelAnimationFrame(g.waiting);
    core.gesture = null;
    begin(g.contact);
    if (core.gesture) core.gesture.touchPoint = g.touchPoint;
  }
  listen(element, 'contextmenu', e => { if (inside(point(e))) e.preventDefault(); });
  const inLane = e => !!e.target.closest?.('.xenroll-lane');   // the page's own strips
  listen(element, 'pointerdown', e => {
    if (inLane(e)) return;
    if (e.button !== 0 && !(e.button === 2 && e.pointerType === 'mouse' && inside(point(e)))) return;
    if (e.pointerType === 'touch') {
      if (core.gesture?.touchPoint) {   // the second finger: drop the stroke, keep the finger
        const {pointer, touchPoint} = core.gesture;
        abort({keepCapture: true});
        fingers.set(pointer, touchPoint);
      }
      if (fingers.size) {
        e.preventDefault(); tip.hide(); hideCell();
        if (fingers.size < 2) beginPan(e);
        return;
      }
      if (core.gesture || !e.isPrimary) return;
      const p = point(e);
      if (core.tool !== 'pan' || !inside(p)) {
        e.preventDefault(); focus(); element.setPointerCapture(e.pointerId);
        const g = core.gesture = {pointer: e.pointerId, tool: 'touch', touchPoint: p, contact: e};
        if (inside(p) && (draws(core.tool) || core.tool === 'hand')) emit('press', {tool: core.tool, pointerType: e.pointerType});
        g.waiting = requestAnimationFrame(() => startTouch(g));
        return;
      }
    }
    if (!core.gesture) begin(e);
  });
  listen(element, 'pointermove', e => {
    if (fingers.size) {
      if (fingers.has(e.pointerId)) movePan(e);
      return;
    }
    const g = core.gesture;
    if (g?.pointer === e.pointerId && g.touchPoint) {
      g.touchPoint = point(e);
      if (g.tool === 'touch') {
        if (distance(e, g.contact) < 4) return;
        startTouch(g);
      }
    }
    if (core.gesture) update(e);
    else { const p = point(e); say(p); showCell(p); }
    tip.follow(e);
  });
  listen(element, 'pointerdown', e => { if (!fingers.size) tip.follow(e); hideCell(); });
  listen(element, 'pointerup', e => {
    if (e.pointerType === 'touch') tip.hide(); else if (!fingers.size) tip.follow(e);
    if (fingers.has(e.pointerId)) { endPan(e); return; }
    if (core.gesture?.pointer === e.pointerId && core.gesture.tool === 'touch') startTouch(core.gesture);
    if (core.gesture?.pointer === e.pointerId) end(e);
  });
  listen(element, 'pointerleave', () => { tip.hide(); hideCell(); });
  for (const type of ['pointercancel', 'lostpointercapture']) listen(element, type, e => {
    tip.hide();
    if (fingers.has(e.pointerId)) endPan(e);
    if (core.gesture?.pointer === e.pointerId) abort();
  });
  listen(window, 'scroll', tip.hide, {capture: true});
  listen(document, 'pointerdown', e => { if (!element.contains(e.target)) tip.hide(); }, {capture: true});

  // Over the ruler, a lane or the pitch labels the wheel keeps to that axis. With Ctrl or Cmd it zooms.
  listen(element, 'wheel', e => {
    e.preventDefault();
    const p = point(e), f = camera.fraction(p), zooms = e.ctrlKey || e.metaKey, delta = e.deltaY || e.deltaX;
    if (!delta) return;
    const scale = by => by > 0 ? 1.12 : 1 / 1.12;
    if (inLane(e) || p.x >= plot.left && p.x <= plot.right && p.y < plot.top) { if (zooms) core.zoom({time: scale(delta), at: f.t}); else core.pan({time: delta > 0 ? .15 : -.15}); }
    else if (p.x < plot.left && p.y >= plot.top && p.y <= plot.bottom) { if (zooms) core.zoom({pitch: scale(delta), at: f.p}); else core.pan({pitch: delta > 0 ? -.12 : .12}); }
    else if (zooms && e.shiftKey) core.zoom({pitch: scale(e.deltaY), at: f.p});
    else if (zooms) core.zoom({time: scale(e.deltaY), at: f.t});
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) core.pan({time: (e.deltaX || e.deltaY) > 0 ? .15 : -.15});
    else core.pan({pitch: e.deltaY > 0 ? -.12 : .12});
  }, {passive: false});

  return {
    abort, clearPan, hideCell,
    busy: () => !!core.gesture || fingers.size > 0,
  };
}
