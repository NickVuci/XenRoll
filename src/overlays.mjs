// Drawings that a page adds to the roll: under the notes, over them, or on top of everything.
import {node} from './dom.mjs';

export function createOverlays(core) {
  const all = new Set();
  return {
    /** Draw every overlay again. */
    draw() { for (const overlay of all) overlay.redraw(); },
    /**
     * `draw(layer, geometry)` gets an empty layer each time the roll is drawn, or when the page calls `redraw()`.
     * `place` is 'under' the notes, 'over' them, or on 'top' of the playhead too. Overlays are cut to the plot
     * unless `clip` is false, and never catch the pointer.
     */
    add(draw, {place = 'over', clip = true} = {}) {
      const host = {under: core.layers.under, over: core.layers.over, top: core.layers.top}[place];
      if (!host || typeof draw !== 'function') throw new TypeError('An overlay needs a drawing function, and a place: under, over or top.');
      const element = node('g', {'pointer-events': 'none', ...(clip ? {'clip-path': core.clip} : {})});
      host.append(element);
      const overlay = Object.freeze({
        element,
        redraw() { element.replaceChildren(); draw(element, core.geometry()); },
        remove() { all.delete(overlay); element.remove(); },
      });
      all.add(overlay);
      return overlay;
    },
  };
}
