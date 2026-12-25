// XenRoll: the notes and curves of a XenCore project over time and pitch, on any page.
import {projectDuration} from 'xencore/music';
import {FOOT, HEIGHT, RULER, WIDTH, createCamera} from './camera.mjs';
import {createEditing} from './editing.mjs';
import {createGestures} from './gestures.mjs';
import {createGrid} from './grid.mjs';
import {createHand} from './hand.mjs';
import {createLanes} from './lanes.mjs';
import {createNavigators} from './navigator.mjs';
import {createNotes} from './notes.mjs';
import {createOverlays} from './overlays.mjs';
import {anchoredView} from './precision.mjs';
import {createSnapping} from './snapping.mjs';
import {createTip} from './tip.mjs';
import {fitEvents} from './viewport.mjs';
import {node} from './dom.mjs';

const EVENTS = ['view', 'notes', 'edit', 'editstart', 'clipboard', 'tool', 'pointer', 'carry', 'press', 'seek', 'timeline', 'notice'];
const report = globalThis.reportError?.bind(globalThis) ?? (error => setTimeout(() => { throw error; }));
let count = 0;

export function createXenRoll(element, {session, settings = {}, extras = {}, labels = {}, navigators = {}, audition, keys = true}) {
  // ---- The drawing, from back to front -----------------------------------------------------------------
  const clipId = 'xenroll-plot-' + ++count, clip = 'url(#' + clipId + ')';
  const cut = node('rect', {class: 'xenroll-plot', x: 82, y: 28, width: 902, height: 390});
  const layers = {
    grid: node('g', {class: 'xenroll-grid'}),
    lanes: node('g'),
    under: node('g'),
    cell: node('g', {class: 'xenroll-cell', 'aria-hidden': 'true'}),
    notes: node('g', {class: 'xenroll-notes', 'clip-path': clip}),
    over: node('g'),
    playhead: node('g', {class: 'xenroll-playhead', 'pointer-events': 'none'}),
    grips: node('g'),
    top: node('g'),
  };
  const svg = node('svg', {viewBox: `0 0 ${WIDTH} ${HEIGHT}`, preserveAspectRatio: 'none', role: 'none'});
  const defs = node('defs'), plotClip = node('clipPath', {id: clipId});
  plotClip.append(cut); defs.append(plotClip); svg.append(defs, ...Object.values(layers));
  element.classList.add('xenroll');
  for (const [name, value] of [['role', 'application'], ['tabindex', '0'], ['aria-label', 'Piano roll']]) if (!element.hasAttribute(name)) element.setAttribute(name, value);
  element.replaceChildren(svg);

  // ---- Telling the page --------------------------------------------------------------------------------
  const listeners = new Map(EVENTS.map(type => [type, new Set()]));
  function on(type, listener) {
    const list = listeners.get(type);
    if (!list) throw new RangeError('XenRoll has no "' + type + '" event. It has: ' + EVENTS.join(', ') + '.');
    list.add(listener);
    return () => { list.delete(listener); };
  }
  // A page listener that fails is reported like any other page error. It never stops the roll.
  function emit(type, detail = {}) {
    for (const listener of listeners.get(type)) try { listener(detail); } catch (error) { report(error); }
  }
  /** Something to tell the person: `edit` for what an edit did, `error` for what went wrong. */
  const notice = (message, {error = false, edit = false} = {}) => emit('notice', {message, error, edit});

  // ---- What every part shares --------------------------------------------------------------------------
  // When the last note stops. Kept until the notes change.
  let measured = null, notesEnd = 0;
  function length() {
    const {realized} = session.snapshot();
    if (realized !== measured) { measured = realized; notesEnd = projectDuration(realized); }
    return Math.max(notesEnd, extras.end?.() ?? 0);
  }
  const stopped = new AbortController(), {signal} = stopped, camera = createCamera(svg, {end: length, clip: cut});
  const core = {
    element, session, camera, layers, clip, labels, audition, emit, notice, length, signal,
    settings: () => ({timeGuides: true, timeSnap: true, newNotes: 'seconds', track: null, ...(typeof settings === 'function' ? settings() : settings)}),
    // The tool in hand, the notes chosen, the ones under the last click (nearest first), the note just drawn,
    // what the pointer is doing, and where the playhead is. `several`: with the hand tool, taps add to the chosen notes.
    several: false, tool: 'note', selection: new Set(), overlap: [], justDrawn: null, gesture: null, playhead: 0,
    /** Choose exactly these notes. The set is replaced, never changed. */
    select(ids) { core.justDrawn = null; core.selection = new Set(ids); if (!core.selection.size) core.several = false; },
    count: n => n === 1 ? 'event' : n + ' events',
    freshId() {
      const {events} = session.snapshot().realized;
      let id;
      do id = globalThis.crypto?.randomUUID?.() ?? 'event-' + Date.now() + '-' + Math.random().toString(36).slice(2);
      while (events.some(e => e.id === id));
      return id;
    },
    commit(plan, label) {
      const started = performance.now(), changed = session.commit(plan, label);
      emit('edit', {kind: plan.kind, label, changed, started});
      return changed;
    },
    deleteNotes(ids) {
      if (!ids.length) return;
      emit('editstart');
      core.commit(session.prepare({kind: 'delete', ids}), 'Delete ' + core.count(ids.length));
      core.overlap = [];
      notice(ids.length === 1 ? 'Event deleted.' : 'Deleted ' + ids.length + ' events.', {edit: true});
    },
    movePlayhead(seconds) { core.playhead = seconds; drawPlayhead(); },
    cancel, busy, setView, pan, zoom, fit, geometry, render, drawNotes, queueNotes, hideCell: () => gestures.hideCell(),
  };
  core.snap = createSnapping(core);
  core.grid = createGrid(core);
  core.notes = createNotes(core);
  core.tip = createTip(core);
  core.hand = createHand(core);
  const overlays = createOverlays(core), lanes = createLanes(core), bars = createNavigators(core, navigators);
  const gestures = createGestures(core), editing = createEditing(core);

  // ---- Drawing -----------------------------------------------------------------------------------------
  let pending = 0, pendingNotes = 0;
  function drawNotes() {
    if (pendingNotes) { cancelAnimationFrame(pendingNotes); pendingNotes = 0; }
    core.notes.draw();
    emit('notes');
  }
  /** Draw the notes again on the next frame. */
  function queueNotes() { pendingNotes ||= requestAnimationFrame(() => { pendingNotes = 0; drawNotes(); }); }

  function drawPlayhead() {
    const {view, x} = camera, t = core.playhead;
    layers.playhead.replaceChildren();
    if (t >= view.start && t <= view.start + view.span) {
      const px = x(t);
      layers.playhead.append(node('line', {x1: px, x2: px, y1: RULER, y2: FOOT, class: 'playhead'}),
        node('path', {d: 'M' + (px - 5) + ' 23H' + (px + 5) + 'L' + px + ' 29Z', class: 'playhead-mark'}));
    }
    bars.mark();
  }

  /** Draw everything now. */
  function render() {
    const started = performance.now();
    if (pending) { cancelAnimationFrame(pending); pending = 0; }
    const missing = core.grid.draw();
    gestures.hideCell();   // the pointer shows it again when it moves
    bars.draw();
    drawNotes();
    drawPlayhead();
    lanes.draw();
    overlays.draw();
    core.tip.refresh();
    emit('view', {...missing, ms: performance.now() - started});
  }
  const queue = () => { pending ||= requestAnimationFrame(() => { pending = 0; render(); }); };

  // Whoever changes the project, the roll follows on the next frame, unless the page draws it sooner. Changes to
  // the sound and saved files don't show here.
  const unfollow = session.subscribe(({kind, before, after}) => {
    if (kind === 'load') {
      gestures.abort({redraw: false}); gestures.clearPan();
      core.select([]); core.overlap = []; editing.forget();
    } else if (kind !== 'settings' && kind !== 'save') {
      const ids = new Set(after.realized.events.map(e => e.id));
      core.select([...core.selection].filter(id => ids.has(id)));
      core.overlap = core.overlap.filter(id => ids.has(id));
    }
    if (before.settings === after.settings && ['project', 'rhythm', 'guides', 'tracks'].every(part => before.value[part] === after.value[part])) return;
    queue();
  });
  const watch = new ResizeObserver(render);
  watch.observe(element);

  /**
   * Where things are now. `x` and `y` place seconds and pitches in the drawing, in the units of `plot`; `timeAt`
   * and `pitchAt` go back; `path` and `visible` are for a whole note. `pixel` is one CSS pixel in drawing units.
   * The drawing is stretched, so `text` makes text in its own shape, with attributes in CSS pixels from that
   * point. The last two are for things beside the drawing, and null while the roll is not on screen: `margins`
   * are the CSS pixels around the plot, and `client` is where its left and right edges are on the page.
   */
  function geometry() {
    const {view, plot, x, y, timeAt, pitchAt} = camera, r = camera.size(), shown = r.width > 0 && r.height > 0;
    const across = units => units / WIDTH * r.width, down = units => units / HEIGHT * r.height;
    const pixel = shown ? {x: WIDTH / r.width, y: HEIGHT / r.height} : {x: 1, y: 1};
    return {
      view: {...view}, plot: {...plot}, x, y, timeAt, pitchAt, path: core.notes.path, visible: core.notes.visible, node, pixel,
      text: (x, y, string, attributes) => node('text', {...attributes, transform: `translate(${x} ${y}) scale(${pixel.x} ${pixel.y})`}, string),
      margins: shown ? {left: across(plot.left), top: down(plot.top), right: across(WIDTH - plot.right), bottom: down(HEIGHT - plot.bottom)} : null,
      client: shown ? {left: r.left + across(plot.left), right: r.left + across(plot.right)} : null,
    };
  }

  /** What a pointer event is over: {time, pitch}, and whether that is `inside` the plot. */
  function locate(e) {
    const p = camera.point(e);
    return {time: camera.timeAt(p.x), pitch: camera.pitchAt(p.y), inside: camera.inside(p)};
  }

  // ---- The view ----------------------------------------------------------------------------------------
  /** `explicit` allows more time on screen than there is music. `keep` is for a gesture that moves the view. */
  function setView(next, {explicit = false, keep = false} = {}) {
    if (!keep) cancel();
    const view = camera.limit(next, {explicit});
    if (!view) { notice('View: numerical limits exceeded.', {error: true}); return; }
    camera.view = view;
    render();
  }
  /** Move by a fraction of what is on screen: {time: .2} is a fifth of it to the right. */
  function pan({time = 0, pitch = 0}) {
    const {view} = camera;
    setView({...view, start: view.start + view.span * time, low: view.low + view.range * pitch});
  }
  /** Show `time` or `pitch` times as much; less than 1 zooms in. `at` is what stays in place, from 0 to 1. */
  function zoom({time = 1, pitch = 1, at = .5}) {
    const {view} = camera, span = time === 1 ? view.span : Math.max(.25, Math.min(camera.longest(view.span), view.span * time));
    const range = pitch === 1 ? view.range : Math.max(120, Math.min(camera.widest, view.range * pitch));
    setView(anchoredView(view, {span, range, timeFraction: time === 1 ? .5 : at, pitchFraction: pitch === 1 ? .5 : at}));
  }
  /** Fit everything on the timeline. `axis` 'time' or 'pitch' leaves the other as it is. */
  function fit({axis} = {}) {
    const all = fitEvents([...session.snapshot().realized.events, ...(extras.events?.() ?? [])], {all: true}), {view} = camera;
    if (axis !== 'pitch') bars.shrink();
    setView(axis === 'time' ? {...view, start: all.start, span: all.span} : axis === 'pitch' ? {...view, low: all.low, range: all.range} : all);
  }
  function fitSelection() {
    cancel();
    const chosen = session.snapshot().realized.events.filter(e => core.selection.has(e.id));
    if (chosen.length) setView(fitEvents(chosen));
  }
  /** The view a new project starts with. */
  function resetView() { bars.shrink(); setView(fitEvents([], {all: true})); }

  /** `follow` keeps a playhead that leaves the screen in view, unless the pointer is using the view. */
  function setPlayhead(seconds, {follow = false} = {}) {
    core.playhead = seconds;
    const {view} = camera;
    if (follow && !busy() && (seconds < view.start || seconds > view.start + view.span * .9)) setView({...view, start: Math.max(0, seconds - view.span * .15)});
    else drawPlayhead();
  }

  // ---- Keys --------------------------------------------------------------------------------------------
  // With `keys: false` the page listens, and hands the roll what it doesn't use itself: `roll.key(e)`.
  if (keys) element.addEventListener('keydown', e => {
    if (!e.defaultPrevented && !e.isComposing && !e.target.closest('input, textarea, select, [contenteditable]')) editing.key(e);
  }, {signal});

  // ---- Stopping ----------------------------------------------------------------------------------------
  function busy() { return gestures.busy() || bars.dragging(); }
  /** Drop whatever the pointer is doing. `revert` also puts back a view that an overview bar was moving. */
  function cancel({revert = false} = {}) { bars.stop({revert}); gestures.abort(); gestures.clearPan(); }
  function destroy() {
    cancel(); unfollow(); watch.disconnect(); stopped.abort(); core.tip.remove(); bars.remove();
    cancelAnimationFrame(pending); cancelAnimationFrame(pendingNotes);
    element.replaceChildren();
    element.classList.remove('xenroll', 'select', 'pan', 'erase');
  }
  const leave = () => { cancel({revert: true}); core.tip.hide(); };
  window.addEventListener('blur', leave, {signal});
  window.addEventListener('pagehide', leave, {signal});
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); else core.tip.hide(); }, {signal});

  return Object.freeze({
    element, on, render, geometry, locate, destroy,
    get view() { return {...camera.view}; },
    setView, pan, zoom, fit, fitSelection, resetView, setPlayhead,
    get tool() { return core.tool; },
    setTool: editing.setTool,
    /** The ids of the chosen notes. A new set each time they change; don't change it yourself. */
    get selection() { return core.selection; },
    select: editing.select, selectAll: editing.selectAll,
    /** Is there more than one note under the last click? Then `cycle` goes through them. */
    get overlapping() { return core.tool === 'select' && core.selection.size === 1 && core.overlap.length > 1; },
    cycle: editing.cycle,
    /** With the hand tool, does a tap on another note add it to the chosen ones? Letting go of them turns it off. */
    get several() { return core.several; },
    set several(on) { cancel(); core.several = !!on; drawNotes(); },
    nudge: core.hand.nudge, stretch: core.hand.stretch,
    copy: editing.copy, paste: editing.paste, duplicate: editing.duplicate, delete: editing.delete, undo: editing.undo, redo: editing.redo,
    /** Is there anything to paste? */
    get canPaste() { return editing.canPaste(); },
    key: editing.key,
    /** Is the pointer in the middle of something? `cancel` drops it. */
    get busy() { return busy(); },
    cancel,
    addOverlay: overlays.add, addLane: lanes.add,
    /** Draw the overview bars again: the page's end of the timeline has changed. */
    drawNavigators: bars.draw,
  });
}
