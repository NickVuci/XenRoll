// What is under the pointer, in a small label beside it: seconds, hertz, and the tuning step there.
import {HEIGHT, hz} from './camera.mjs';

/** Where to put a label of this `size` beside a point or a box, so that it stays inside the window. */
export function tooltipPosition(anchor, size, viewport, {gap = 12, margin = 8} = {}) {
  const right = anchor.right ?? anchor.x, bottom = anchor.bottom ?? anchor.y, left = anchor.left ?? anchor.x, top = anchor.top ?? anchor.y;
  const maxX = Math.max(margin, viewport.width - size.width - margin), maxY = Math.max(margin, viewport.height - size.height - margin);
  let x = right + gap, y = bottom + gap;
  if (x > maxX) x = left - size.width - gap;
  if (y > maxY) y = top - size.height - gap;
  return {x: Math.max(margin, Math.min(maxX, x)), y: Math.max(margin, Math.min(maxY, y))};
}

export function createTip(core) {
  const {element, session, camera} = core, box = document.createElement('div');
  box.className = 'xenroll-tip';
  box.setAttribute('aria-hidden', 'true');
  box.hidden = true;
  const [time, pitch, effective, tuning] = ['time', 'pitch', 'effective', 'tuning'].map(name => {
    const line = document.createElement('span');
    line.className = 'tip-' + name;
    box.append(line);
    return line;
  });
  document.body.append(box);
  let pointer = null;

  const draws = () => core.tool === 'note' || core.tool === 'curve';
  /** The pitch the gesture or tool would really use here. */
  function effectivePitch(raw) {
    const g = core.gesture;
    const used = g?.tool === 'note' ? g.startPitch : (g?.previewEvents?.get(g.id) ?? g?.previewEvent)?.pitchCurve[0].pitch;
    if (used !== undefined) return used;
    if (!draws()) return raw;
    try { return core.snap.pitch(raw).pitch; } catch { return raw; }
  }

  // With the hand tool it says how far a drag has gone, above the finger.
  function words() {
    const text = core.gesture?.words;
    box.hidden = !text;
    if (!text) return;
    box.classList.add('says');
    for (const line of [pitch, effective, tuning]) line.hidden = true;
    time.hidden = false; time.textContent = text;
    box.style.left = Math.max(8, Math.min(innerWidth - box.offsetWidth - 8, pointer.clientX - box.offsetWidth / 2)) + 'px';
    box.style.top = Math.max(8, pointer.clientY - box.offsetHeight - (pointer.pointerType === 'touch' ? 54 : 18)) + 'px';
  }

  function hide() { pointer = null; box.hidden = true; }

  function refresh() {
    if (!pointer) return;
    if (core.tool === 'hand') { words(); return; }
    box.classList.remove('says'); for (const line of [time, pitch]) line.hidden = false;
    const p = camera.point(pointer);
    if (!camera.inside(p) || !element.contains(document.elementFromPoint(pointer.clientX, pointer.clientY))) { hide(); return; }
    const raw = camera.pitchAt(p.y), used = effectivePitch(raw), g = core.gesture;
    time.textContent = camera.timeAt(p.x).toFixed(4) + ' s';
    pitch.textContent = hz(raw).toFixed(4) + ' Hz';
    // The label says where the pointer is. If a note goes to another pitch, that gets a line of its own.
    effective.hidden = Math.abs(raw - used) < 1e-7;
    if (!effective.hidden) effective.textContent = (g?.tool === 'move' || g?.tool === 'resize' ? 'Event: ' : 'Draw: ') + hz(used).toFixed(4) + ' Hz';
    let step = '';
    if (draws() && session.snapshot().settings.snapSource === 'tonal') {
      try { step = core.grid.describe(core.snap.pitch(raw)); } catch (error) { step = error.message; }
    } else {
      const near = core.grid.nearest(raw), reach = camera.view.range * 8 / Math.max(1, camera.size().height * camera.plot.height / HEIGHT);
      if (near && Math.abs(near.pitch - raw) <= reach) step = core.grid.describe(near);
    }
    tuning.hidden = !step;
    tuning.textContent = step;
    box.hidden = false;
    const at = tooltipPosition({x: pointer.clientX, y: pointer.clientY}, {width: box.offsetWidth, height: box.offsetHeight}, {width: innerWidth, height: innerHeight}, {gap: pointer.pointerType === 'touch' ? 24 : 14});
    box.style.left = at.x + 'px';
    box.style.top = at.y + 'px';
  }

  return {
    hide, refresh, effectivePitch,
    follow(e) { pointer = {clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType}; refresh(); },
    remove() { box.remove(); },
  };
}
