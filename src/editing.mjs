// The tool in hand, the chosen notes, and what can be done with them: copy, paste, duplicate, delete, undo.
// Keys are here too.
const TOOLS = ['note', 'curve', 'select', 'erase', 'pan', 'hand'];
const LETTERS = {n: 'note', c: 'curve', v: 'select', e: 'erase', h: 'pan'};
const ARROWS = {ArrowLeft: {time: -.2}, ArrowRight: {time: .2}, ArrowUp: {pitch: .2}, ArrowDown: {pitch: -.2}};

export function createEditing(core) {
  const {element, session, emit, notice} = core, coarse = matchMedia('(pointer: coarse)');
  let clipboard = null;   // {source, ids}: the project the notes were copied from, and which ones
  const events = () => session.snapshot().realized.events;
  const chosen = () => core.selection.size ? {source: session.snapshot().value, ids: [...core.selection]} : null;

  /** Pick a tool. The page hears about it each time, also when it is the same one again. */
  function setTool(tool) {
    if (!TOOLS.includes(tool)) throw new RangeError('XenRoll has no "' + tool + '" tool. It has: ' + TOOLS.join(', ') + '.');
    core.hideCell();
    if (tool === core.tool) { emit('tool', {tool}); return; }
    core.cancel();
    // On a touch screen a tap adds to the selection, so the note just drawn must not already be in it.
    if (tool === 'select' && core.justDrawn && coarse.matches) core.select([]);
    core.tool = tool; core.overlap = []; core.several = false;
    for (const name of ['select', 'pan', 'erase', 'hand']) element.classList.toggle(name, name === tool);
    emit('tool', {tool});
    core.drawNotes();
    core.tip.refresh();
  }

  // Notes can be chosen with either of these. The hand stays in hand.
  const chooser = () => { if (core.tool !== 'hand') setTool('select'); };
  /** Choose these notes, and no others. */
  function select(ids) { core.cancel(); core.select(ids); core.overlap = []; core.drawNotes(); }
  function selectAll() { chooser(); select(events().map(e => e.id)); }
  /** Where notes overlap, choose the next one under the last click. */
  function cycle() {
    core.cancel();
    const {overlap, selection} = core;
    if (overlap.length < 2) return;
    core.select([overlap[(overlap.indexOf(selection.size === 1 ? [...selection][0] : null) + 1) % overlap.length]]);
    core.drawNotes();
  }

  function remove() {
    core.cancel();
    if (!core.selection.size) return;
    core.deleteNotes([...core.selection]);
    core.render();
  }
  function copy() {
    const clip = chosen();
    if (!clip) return;
    clipboard = clip;
    emit('clipboard');
    notice('Copied ' + core.count(clip.ids.length) + '. Place the playhead and paste.');
  }
  // The new notes are chosen, and brought into view if they are not all on screen.
  function insert(clip, command, does, did) {
    if (!clip) return;
    core.cancel();
    emit('editstart');
    const newIds = clip.ids.map(() => core.freshId()), added = core.count(newIds.length);
    try {
      if (!core.commit(session.prepare({...command, ...clip, newIds}), does + ' ' + added)) return;
      chooser(); select(newIds);
      let first = Infinity, last = 0;
      for (const e of events()) if (core.selection.has(e.id)) { first = Math.min(first, e.start); last = Math.max(last, e.start + e.duration); }
      const {view} = core.camera;
      if (first < view.start || last > view.start + view.span) core.setView({...view, start: Math.max(0, first - view.span * .08)});
      if (command.kind === 'paste') { core.movePlayhead(last); emit('seek', {phase: 'jump', time: last}); }   // so the next paste follows it
      core.render();
      notice(did + ' ' + added + '.', {edit: true});
    } catch (error) { notice(error.message, {error: true}); }
  }
  const paste = () => insert(clipboard, {kind: 'paste', target: core.playhead}, 'Paste', 'Pasted');
  const duplicate = () => insert(chosen(), {kind: 'duplicate'}, 'Duplicate', 'Duplicated');

  function step(direction) {
    core.cancel();
    emit('editstart');
    if (!session[direction]()) return;
    core.render();
    notice(session.snapshot().lastAction + '.', {edit: true});
  }
  const undo = () => step('undo'), redo = () => step('redo');

  // What a key does here, or null. `again` also works while the key is held down.
  function action(e) {
    const letter = e.key?.toLowerCase() ?? '';
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      if (letter === 'a') return {run: selectAll};
      if (letter === 'z' || letter === 'y') return {run: e.shiftKey || letter === 'y' ? redo : undo, again: true};
      if (!e.shiftKey && core.selection.size && (letter === 'c' || letter === 'd')) return {run: letter === 'c' ? copy : duplicate};
      if (!e.shiftKey && clipboard && letter === 'v') return {run: paste};
    }
    if (e.key === 'Delete' || e.key === 'Backspace') return {run: remove};
    if (e.key === 'Escape') return {run: core.busy() ? () => core.cancel({revert: true}) : () => select([]), again: true};
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    if (Object.hasOwn(LETTERS, letter)) return {run: () => setTool(LETTERS[letter]), again: true};
    if (letter === 'f' && !e.shiftKey) return {run: () => core.fit()};
    if (Object.hasOwn(ARROWS, e.key)) return {run: () => core.pan(ARROWS[e.key]), again: true};
    return null;
  }
  /** Do what a key does on the roll. False when it does nothing here, so the page can use it. */
  function key(e) {
    const found = action(e);
    if (!found) return false;
    e.preventDefault();
    if (!e.repeat || found.again) found.run();
    return true;
  }

  return {
    setTool, select, selectAll, cycle, delete: remove, copy, paste, duplicate, undo, redo, key,
    canPaste: () => !!clipboard,
    forget() { if (clipboard) { clipboard = null; emit('clipboard'); } },
  };
}
