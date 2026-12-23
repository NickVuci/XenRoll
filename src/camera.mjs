// Which part of the project is on screen, and where things are drawn.
//
// The drawing is 1000 × 440 units, stretched to whatever size the page gives the roll. `plot` is the area the
// notes are in, in those units: the pitch labels are to its left and the time ruler is above it. Lanes that a
// page adds take their room from the plot.
import {MAX_FREQUENCY, MIN_FREQUENCY, hzToPitch, pitchToHz} from 'xencore';
import {MAX_PITCH, MIN_PITCH} from 'xencore/project';
import {MIN_PITCH_RANGE, MIN_TIME_SPAN} from './viewport.mjs';
import {clamp} from './dom.mjs';

export const WIDTH = 1000, HEIGHT = 440, RULER = 28, FOOT = 418;

/** The frequency of a pitch, exact at both ends of the range. */
export const hz = pitch => pitch === MIN_PITCH ? MIN_FREQUENCY : pitch === MAX_PITCH ? MAX_FREQUENCY : pitchToHz(pitch);

/** `end()` is when the last thing on the timeline stops, in seconds. `clip` is the rectangle notes are cut to. */
export function createCamera(svg, {end, clip}) {
  const plot = {left: 82, top: RULER, right: 984, bottom: FOOT, width: 902, height: FOOT - RULER}, lanes = {top: [], bottom: []};
  const camera = {
    plot, lanes,
    view: {start: 0, span: 8, low: hzToPitch(110), range: 3600},
    x: t => plot.left + (t - camera.view.start) / camera.view.span * plot.width,
    y: pitch => plot.bottom - (pitch - camera.view.low) / camera.view.range * plot.height,
    timeAt: x => camera.view.start + (clamp(x, plot.left, plot.right) - plot.left) / plot.width * camera.view.span,
    pitchAt: y => clamp(camera.view.low + (plot.bottom - clamp(y, plot.top, plot.bottom)) / plot.height * camera.view.range, MIN_PITCH, MAX_PITCH),
    inside: p => p.x >= plot.left && p.x <= plot.right && p.y >= plot.top && p.y <= plot.bottom,
    size: () => svg.getBoundingClientRect(),
    /** Where a pointer is, in drawing units. */
    point(e) {
      const r = camera.size();
      return {x: (e.clientX - r.left) * WIDTH / r.width, y: (e.clientY - r.top) * HEIGHT / r.height};
    },
    /** How far across and up the plot a point is, from 0 to 1. */
    fraction: p => ({t: clamp((p.x - plot.left) / plot.width, 0, 1), p: clamp((plot.bottom - p.y) / plot.height, 0, 1)}),
    /** Make room for pitch labels this many CSS pixels wide, at the size the roll has now. */
    measure(labels) {
      const r = camera.size();
      if (!r.width || !r.height) return;
      plot.left = Math.min(380, labels * WIDTH / r.width);
      plot.right = Math.max(plot.left + 1, WIDTH - 10 * WIDTH / r.width);
      plot.width = plot.right - plot.left;
      // Lanes are measured in CSS pixels. However many there are, two fifths stay for the notes.
      const wanted = [...lanes.top, ...lanes.bottom].reduce((sum, lane) => sum + lane.height, 0) * HEIGHT / r.height;
      const unit = HEIGHT / r.height * Math.min(1, (FOOT - RULER) * .6 / Math.max(1, wanted));
      plot.top = RULER; plot.bottom = FOOT;
      for (const lane of lanes.top) lane.at = {top: plot.top, bottom: plot.top += lane.height * unit};
      for (const lane of lanes.bottom) lane.at = {bottom: plot.bottom, top: plot.bottom -= lane.height * unit};
      plot.height = plot.bottom - plot.top;
      for (const [name, value] of Object.entries({x: plot.left, y: plot.top, width: plot.width, height: plot.height})) clip.setAttribute(name, value);
    },
    /** The longest time that fits on screen: two minutes, or a little more than everything there is. */
    longest: span => Math.max(120, Math.min(Number.MAX_VALUE, end() * 1.1), span),
    widest: MAX_PITCH - MIN_PITCH,
    /** The nearest view the roll can show, or null when the numbers are out of reach. */
    limit(next, {explicit = false} = {}) {
      const span = clamp(next.span, MIN_TIME_SPAN, Math.max(camera.longest(camera.view.span), explicit ? next.span : 0));
      const range = clamp(next.range, MIN_PITCH_RANGE, camera.widest);
      const start = clamp(next.start, 0, Number.MAX_VALUE - span);
      if (![start, span, next.low, range].every(Number.isFinite) || !Number.isFinite(start + span) || start + span <= start) return null;
      return {start, span, low: clamp(next.low, MIN_PITCH, MAX_PITCH - range), range};
    },
  };
  return camera;
}
