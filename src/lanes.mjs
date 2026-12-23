// Strips along the time axis, between the ruler and the plot or below it, for a page to fill: chords, words, a
// curve. They pan and zoom with the notes.
import {WIDTH} from './camera.mjs';
import {node} from './dom.mjs';

let count = 0;

export function createLanes(core) {
  const {camera, layers} = core, all = [];

  function place(lane) {
    const {plot} = camera, {top, bottom} = lane.at;
    for (const [rect, box] of [[lane.surface, {x: 0, width: plot.right}], [lane.cut, {x: plot.left, width: plot.width}]]) {
      for (const [name, value] of Object.entries({...box, y: top, height: Math.max(0, bottom - top)})) rect.setAttribute(name, value);
    }
    const geometry = core.geometry(), {pixel} = geometry;
    lane.name.replaceChildren(...(lane.label ? [geometry.text(plot.left - 7 * pixel.x, (top + bottom) / 2 + 4 * pixel.y, lane.label, {'text-anchor': 'end', class: 'tick-label'})] : []));
    lane.content.replaceChildren();
    lane.draw(lane.content, {...geometry, top, bottom});
  }

  return {
    draw() { all.forEach(place); },
    /**
     * `height` is in CSS pixels. `draw(layer, geometry)` gets an empty layer each time the roll is drawn, or when
     * the page calls `redraw()`; the geometry also has the lane's `top` and `bottom`. The roll leaves the pointer
     * alone there: listen on the lane's `element`, and ask the roll to `locate` the event.
     */
    add(draw, {side = 'top', height = 24, label = ''} = {}) {
      if (typeof draw !== 'function' || !['top', 'bottom'].includes(side) || !(height > 0)) throw new TypeError('A lane needs a drawing function, a side (top or bottom) and a height.');
      const id = 'xenroll-lane-' + ++count, element = node('g', {class: 'xenroll-lane'}), clip = node('clipPath', {id});
      const lane = {draw, height, label, at: {top: 0, bottom: 0}, surface: node('rect', {class: 'lane-surface', width: WIDTH}), cut: node('rect'), name: node('g'), content: node('g', {'clip-path': 'url(#' + id + ')'})};
      clip.append(lane.cut);
      element.append(lane.surface, clip, lane.name, lane.content);
      layers.lanes.append(element);
      all.push(lane);
      camera.lanes[side].push(lane);
      core.render();
      return Object.freeze({
        element,
        redraw() { place(lane); },
        remove() {
          if (!all.includes(lane)) return;
          all.splice(all.indexOf(lane), 1);
          camera.lanes[side].splice(camera.lanes[side].indexOf(lane), 1);
          element.remove();
          core.render();
        },
      });
    },
  };
}
