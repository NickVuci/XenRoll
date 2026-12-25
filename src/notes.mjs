// The notes and curves: drawing them, with their names, link marks and resize handles, and finding the ones
// under a pointer.
import {findEvent, isPitchAnchoredContour} from 'xencore/music';
import {anchorName, nativeEventId, readTracks, trackOf} from 'xencore/project';
import {segmentDistance} from './precision.mjs';
import {HEIGHT, WIDTH} from './camera.mjs';
import {node} from './dom.mjs';

const heights = new WeakMap();
/** The lowest and highest pitch of a note or curve. */
export function pitchSpan(event) {
  let span = heights.get(event);
  if (!span) {
    let low = Infinity, high = -Infinity;
    for (const {pitch} of event.pitchCurve) { low = Math.min(low, pitch); high = Math.max(high, pitch); }
    heights.set(event, span = {low, high});
  }
  return span;
}

export function createNotes(core) {
  const {session, camera, layers: {notes: layer, grips}} = core, {plot, x, y} = camera;
  const drawn = new Map(), handles = node('g'), drafts = node('g');
  layer.append(handles, drafts);
  let named = null, kinds = new Map(), names = new Map();

  function path(event) {
    const points = event.pitchCurve, last = points.at(-1);
    const corners = points.map(p => [x(event.start + p.offsetSeconds), y(p.pitch)]);
    if (last.offsetSeconds < event.duration) corners.push([x(event.start + event.duration), y(last.pitch)]);
    return corners.map(([a, b], i) => (i ? 'L' : 'M') + a + ' ' + b).join(' ');
  }

  function visible(event) {
    const {view} = camera;
    if (event.start + event.duration < view.start || event.start > view.start + view.span) return false;
    const {low, high} = pitchSpan(event), margin = view.range * .04;
    return high >= view.low - margin && low <= view.low + view.range + margin;
  }

  // What each note's pitch is tied to, and the name that gives it.
  function readNames(project) {
    if (project === named) return;
    named = project;
    kinds = new Map(project.events.map(e => [nativeEventId(e), isPitchAnchoredContour(e) ? e.pitchAnchor.kind : 'absolute']));
    names = new Map(project.events.flatMap(e => {
      const name = isPitchAnchoredContour(e) ? anchorName(project.context, e.pitchAnchor) : null;
      return name ? [[nativeEventId(e), name]] : [];
    }));
  }

  // The link mark of a note tied to a tuning, round on screen however the drawing is stretched.
  function placeLink(entry, event, size) {
    if (!entry.link) {
      entry.link = node('path', {class: 'binding-link', 'aria-hidden': true, d: 'M-1 -2H-3a2 2 0 0 0 0 4h2M1 -2h2a2 2 0 0 1 0 4H1M-2 0h4'});
      entry.group.append(entry.link);
    }
    const sx = WIDTH / size.width, sy = HEIGHT / size.height;
    const start = Math.max(plot.left, x(event.start)), end = Math.min(plot.right, x(event.start + event.duration));
    const scale = Math.min(1, Math.max(.65, (end - start) / (12 * sx)));
    const cx = Math.min(plot.right - 6 * sx, Math.max(plot.left + 6 * sx, start + Math.min(8 * sx, (end - start) / 2)));
    const offset = camera.timeAt(cx) - event.start;
    let before = event.pitchCurve[0], {pitch} = before;
    for (const next of event.pitchCurve) {
      if (next.offsetSeconds > offset) {
        if (offset > before.offsetSeconds) pitch += (next.pitch - before.pitch) * (offset - before.offsetSeconds) / (next.offsetSeconds - before.offsetSeconds);
        break;
      }
      before = next; ({pitch} = next);
    }
    const cy = y(pitch), dy = cy < plot.top + 15 * sy ? 10 : -10;
    entry.link.setAttribute('transform', `translate(${cx} ${cy + dy * sy}) scale(${sx * scale} ${sy * scale}) rotate(-35)`);
  }

  // A note is named by the tuning step it is tied to. A free note, or one being moved, takes the name of a
  // drawn step at exactly its pitch.
  function nameOf(event, moving) {
    return (moving ? null : names.get(event.id)) ||
      (core.grid.named().find(g => Math.abs(g.pitch - event.pitchCurve[0].pitch) < 1e-7)?.name ?? null);
  }

  // The name stands above the start of the note, after its link mark if it has one.
  function placeName(entry, event, size, name) {
    if (!name) {
      if (entry.name) { entry.name.remove(); entry.name = null; }
      return;
    }
    if (!entry.name) { entry.name = node('text', {class: 'note-name', 'aria-hidden': true}); entry.group.append(entry.name); }
    if (entry.name.textContent !== name) entry.name.textContent = name;
    const sx = WIDTH / size.width, sy = HEIGHT / size.height;
    const start = Math.max(plot.left, x(event.start)) + (entry.link ? 17 : 2) * sx;
    const py = y(event.pitchCurve[0].pitch), dy = py < plot.top + 18 * sy ? 17 : -7;
    entry.name.style.display = (Math.min(plot.right, x(event.start + event.duration)) - start) / sx < 12 ? 'none' : '';
    entry.name.setAttribute('transform', `translate(${start} ${py + dy * sy}) scale(${sx} ${sy})`);
  }

  // A note as it looks now: where the gesture has it, or as it is in the project.
  const shape = (stored, gesture) => gesture?.previewEvents?.get(stored.id) ?? (gesture?.previewEvent?.id === stored.id ? gesture.previewEvent : stored);

  function draw() {
    const {gesture, selection, tool} = core, {value: doc, realized} = session.snapshot(), {view} = camera;
    const size = camera.size(), laidOut = size.width && size.height;
    const place = [view.start, view.span, view.low, view.range, plot.left, plot.right, plot.top, plot.bottom].join('/');
    const sized = [place, size.width, size.height].join('/');
    const tracks = readTracks(doc.tracks), activeTrack = core.settings().track, seen = new Set();
    readNames(doc.project);
    let previous = null;
    for (const stored of realized.events) {
      const e = shape(stored, gesture);
      if (!visible(e)) continue;
      seen.add(e.id);
      let entry = drawn.get(e.id);
      if (!entry) {
        const group = node('g'), line = node('path', {'data-event-id': e.id, class: 'event'}), hit = node('path', {'data-hit-id': e.id, class: 'event-hit'});
        group.append(line, hit);
        drawn.set(e.id, entry = {group, path: line, hit});
      }
      if (entry.event !== e || entry.place !== place) {
        const d = path(e);
        entry.path.setAttribute('d', d); entry.hit.setAttribute('d', d);
        entry.event = e; entry.place = place;
      }
      const kind = kinds.get(e.id) ?? 'absolute';
      if (entry.kind !== kind) {
        entry.path.dataset.pitchIdentity = kind;
        entry.path.classList.toggle('identity-bound', kind !== 'absolute');
        entry.kind = kind;
      }
      if (kind === 'absolute') {
        if (entry.link) { entry.link.remove(); entry.link = null; entry.linkedEvent = null; }
      } else if (laidOut && (entry.linkedEvent !== e || entry.linkedAt !== sized)) {
        placeLink(entry, e, size);
        entry.linkedAt = sized; entry.linkedEvent = e;
      }
      if (laidOut && (names.size || core.grid.named().length || entry.name)) {
        const name = nameOf(e, e !== stored), at = sized + '/' + !!entry.link + '/' + name;
        if (entry.namedEvent !== e || entry.namedAt !== at) { placeName(entry, e, size, name); entry.namedEvent = e; entry.namedAt = at; }
      }
      const active = selection.has(e.id);
      if (entry.active !== active) { entry.path.classList.toggle('selected', active); entry.active = active; }
      const other = !!activeTrack && tracks.length > 1 && trackOf(tracks, e.id).id !== activeTrack;
      if (entry.other !== other) { entry.path.classList.toggle('other-track', other); entry.group.classList.toggle('other-track', other); entry.other = other; }
      const erasing = gesture?.erased?.has(e.id) ?? false;
      if (entry.erasing !== erasing) { entry.path.classList.toggle('erasing', erasing); entry.erasing = erasing; }
      if (entry.tool !== tool) { entry.hit.style.display = tool === 'select' ? '' : 'none'; entry.tool = tool; }
      const next = previous ? previous.nextSibling : layer.firstChild;
      if (next !== entry.group) layer.insertBefore(entry.group, next ?? handles);
      previous = entry.group;
    }
    for (const [id, entry] of drawn) if (!seen.has(id)) { entry.group.remove(); drawn.delete(id); }
    drawHandles(realized, gesture, size);
    drafts.replaceChildren();
    if (gesture?.draft) drafts.append(node('path', {d: path(gesture.prepared ? findEvent(gesture.prepared.realized, gesture.id) : gesture.draft), class: 'event draft'}));
    if (gesture?.marquee) {
      const r = gesture.marquee;
      drafts.append(node('rect', {x: x(r.left), y: y(r.high), width: x(r.right) - x(r.left), height: y(r.low) - y(r.high), class: 'marquee', 'pointer-events': 'none'}));
    }
  }

  // One selected note can be resized from both ends. Very short ones keep their handles apart.
  function drawHandles(project, gesture, size) {
    handles.replaceChildren(); grips.replaceChildren();
    if (core.tool === 'hand') drawGrips(project, gesture, size);
    if (core.tool !== 'select' || core.selection.size !== 1 || !size.width || !size.height) return;
    const stored = findEvent(project, core.selection.values().next().value), e = stored && shape(stored, gesture);
    if (!e || !visible(e)) return;
    const w = 14 * WIDTH / size.width, h = 22 * HEIGHT / size.height, left = x(e.start), right = x(e.start + e.duration);
    const grip = Math.min(w, Math.max(2, (right - left) * .45));
    for (const [px, pitch, side] of [[left, e.pitchCurve[0].pitch, 'data-left-resize-id'], [right, e.pitchCurve.at(-1).pitch, 'data-resize-id']]) {
      handles.append(node('rect', {x: px - grip / 2, y: y(pitch) - h / 2, width: grip, height: h, rx: 2, class: 'handle', [side]: e.id}));
    }
  }

  // The hand tool has a round grip off each end instead, so a finger on it doesn't hide the note.
  // Where the edge of the drawing keeps one from going past the end, it goes below the note, or above it at the bottom.
  function drawGrips(project, gesture, size) {
    if (core.selection.size !== 1 || !size.width || !size.height || gesture && gesture.tool !== 'resize' && gesture.tool !== 'hand') return;
    const stored = findEvent(project, core.selection.values().next().value), e = stored && shape(stored, gesture);
    if (!e || !visible(e)) return;
    const sx = WIDTH / size.width, sy = HEIGHT / size.height, edge = 19 * sx;
    for (const [side, px, pitch] of [['left', x(e.start) - 20 * sx, e.pitchCurve[0].pitch], ['right', x(e.start + e.duration) + 20 * sx, e.pitchCurve.at(-1).pitch]]) {
      const cy = y(pitch);
      if (cy < plot.top || cy > plot.bottom || px < plot.left - 40 * sx || px > plot.right + 40 * sx) continue;
      const across = Math.max(edge, Math.min(WIDTH - edge, px)), aside = Math.abs(across - px) > 3 * sx ? (cy + 45 * sy > plot.bottom ? -26 : 26) * sy : 0;
      const grip = node('g', {class: 'grip', 'data-grip': side, transform: `translate(${across} ${cy + aside}) scale(${sx} ${sy})`});
      grip.append(node('circle', {class: 'grip-reach', r: 24}), node('circle', {class: 'grip-knob', r: 17}), node('path', {d: 'M-4 -5l-5 5 5 5M4 -5l5 5-5 5'}));
      grips.append(grip);
    }
  }

  /** The notes within `radius` CSS pixels of a point, nearest first. Notes on other tracks don't count. */
  function at(p, radius = 12) {
    const size = camera.size(), sx = size.width / WIDTH, sy = size.height / HEIGHT, px = p.x * sx, py = p.y * sy, found = [];
    for (const [id, {event, other}] of drawn) {
      if (other) continue;
      const points = event.pitchCurve;
      let ax = x(event.start) * sx, ay = y(points[0].pitch) * sy, distance = Infinity;
      for (let i = 1; i <= points.length; i++) {
        const bx = x(event.start + (points[i]?.offsetSeconds ?? event.duration)) * sx, by = y(points[i]?.pitch ?? points.at(-1).pitch) * sy;
        distance = Math.min(distance, segmentDistance(px, py, ax, ay, bx, by));
        ax = bx; ay = by;
      }
      if (distance <= radius) found.push({id, distance});
    }
    found.sort((a, b) => a.distance - b.distance || Number(core.selection.has(b.id)) - Number(core.selection.has(a.id)));
    return found.map(f => f.id);
  }

  return {draw, at, path, visible};
}
