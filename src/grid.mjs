// Everything behind the notes: the time ruler, rhythm guides, tuning guides and the pitch labels.
import {projectCollectionGuides, secondsToBeat} from 'xencore/rhythm';
import {guideLabelFor, readGuides, tonalStyleKey, tonalStyleKeys} from 'xencore/project';
import {dashFor, densityTiers, effectiveStyle, guideStyle, minimumGuides} from './guide-style.mjs';
import {HEIGHT, RULER, WIDTH, hz} from './camera.mjs';
import {clamp, fmt, node} from './dom.mjs';

const MOST_GUIDES = 512;   // rhythm guides drawn at once
const ROLE_WEIGHT = Object.freeze({cycle: 1, meter: .65, group: .65, pulse: .57, subdivision: .36});

/** What a tuning guide stands for, in words. */
export function describeGuide(guide) {
  if (!guide?.members?.length) return '';
  const {members} = guide, names = members.slice(0, 6).map(m => m.referenceId + '/' + m.memberId + ' @ ' + String(m.periodIndex));
  return names.join(', ') + (members.length > 6 ? ' + ' + (members.length - 6) + ' more' : '') +
    (members.length > 1 ? (guide.coincidence === 'exact' ? ' · exact aliases' : ' · numerical coincidence (distinct roots)') : '');
}

// A style saved in the project is set on the line itself, only for the fields the user chose; xenroll.css has the rest.
function styleGuide(line, style, weight) {
  if (style.color) line.style.stroke = style.color;
  if (style.opacity !== null) line.style.strokeOpacity = String(Math.min(1, style.opacity * weight));
  const dash = dashFor(style.line);
  if (dash) line.style.strokeDasharray = dash;
}

export function createGrid(core) {
  const {session, camera, layers: {grid: layer}} = core, {plot, x, y} = camera;
  const label = core.labels.guide ?? (member => guideLabelFor(session.snapshot().value.project.context, member));
  let projection = null, named = [], shown = [];

  function add(tag, attributes, text) {
    const element = node(tag, attributes, text);
    layer.append(element);
    return element;
  }

  // Seconds between two numbers on the ruler: 1, 2 or 5 times a power of ten.
  function timeStep(span, width) {
    const count = Math.max(2, Math.min(16, Math.floor(width / 95)));
    const raw = span / count, unit = 10 ** Math.floor(Math.log10(raw)), n = raw / unit;
    return unit * (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10);
  }

  // The tuning guides in view. Kept until the view, the tuning or the choice of guides changes.
  function tuningGuides(context, settings) {
    const min = camera.view.low, max = min + camera.view.range;
    if (projection?.context === context && projection.settings === settings && projection.min === min && projection.max === max) return projection.result;
    let result;
    try { result = session.guides(min, max, Math.min(512, 128 * Math.max(1, tonalStyleKeys(context).length))); }
    catch (error) { result = {guides: [], dense: false, error: error.message}; }
    projection = {context, settings, min, max, result};
    return result;
  }

  // Seconds are numbered in the ruler. Their lines are off unless the project asks for them.
  function drawSeconds(look, width) {
    const {view} = camera, step = timeStep(view.span, width), first = Math.ceil(view.start / step);
    for (let i = 0; i < 24; i++) {
      const t = (first + i) * step;
      if (t > view.start + view.span + 1e-10) break;
      if (look.grid) add('line', {x1: x(t), x2: x(t), y1: plot.top, y2: plot.bottom, class: 'grid-line'});
      const edge = 22 * WIDTH / Math.max(1, width);   // the page may show the exact ends of the view there
      if (x(t) > plot.left + edge && x(t) < plot.right - edge) add('text', {x: x(t), y: 18, 'text-anchor': 'middle', class: 'tick-label', 'data-axis-tick': 'time'}, fmt(t) + ' s');
    }
  }

  // Roles are told apart by opacity and dashes, never by colour alone. When there is not room for every level,
  // the finest visible ones go first. Snapping and clicks are not affected by what is drawn.
  function drawRhythm(doc, look, visible) {
    const {rhythm, project: {tempoMap}} = doc, {view} = camera, end = view.start + view.span;
    const order = rhythm.grids.map(g => g.id);
    const beats = secondsToBeat(tempoMap, end) - secondsToBeat(tempoMap, view.start);
    const selection = visible.filter(p => !look.rhythm[p.gridId]?.hidden);
    const possible = densityTiers(rhythm, selection).filter(tier => minimumGuides(rhythm, tier.selection, beats) <= MOST_GUIDES);
    let guides = null, hidden = [], error = possible.length ? null : new RangeError('even the coarsest chosen level is too dense at this zoom.');
    for (const tier of possible) {
      try { guides = projectCollectionGuides(rhythm, tempoMap, view.start, end, {maxGuides: MOST_GUIDES, selection: tier.selection}); hidden = tier.hidden; break; }
      catch (problem) { error = problem; }
    }
    if (!guides) return {hidden: [], error};
    for (const g of guides) {
      const style = guideStyle(g.members, order), weight = ROLE_WEIGHT[style.role] ?? .5;
      const line = node('line', {x1: x(g.seconds), x2: x(g.seconds), y1: plot.top, y2: plot.bottom,
        class: 'rhythm-guide role-' + style.role + (style.role === 'cycle' ? ' cycle-guide' : '') + (style.gridIndex > 0 ? ' alt-grid' : ''),
        'data-beat': g.beat, 'data-role': style.role, 'data-grid-ids': style.gridIds.join(' ')});
      if (style.gridIndex > 0) line.setAttribute('data-grid-index', String(style.gridIndex));
      const sharing = style.gridIds.filter(id => !look.rhythm[id]?.hidden), owner = sharing[0] ?? style.gridIds[0];
      styleGuide(line, effectiveStyle(look.rhythm[owner], order.indexOf(owner), 'rhythm'), weight);
      layer.append(line);
      // Lanes with a line in the same place would be hidden under the first one: each gets its share of the
      // dashes, in its own colour.
      sharing.forEach((id, k) => {
        if (id === owner) return;
        const own = effectiveStyle(look.rhythm[id], order.indexOf(id), 'rhythm');
        const share = add('line', {x1: x(g.seconds), x2: x(g.seconds), y1: plot.top, y2: plot.bottom, class: 'rhythm-guide-share role-' + style.role, 'data-beat': g.beat, 'data-grid-id': id});
        if (own.color) share.style.stroke = own.color;
        share.style.strokeOpacity = String(Math.min(1, (own.opacity ?? own.defaultOpacity) * weight));
        share.style.strokeDasharray = '6 ' + 6 * (sharing.length - 1);
        share.style.strokeDashoffset = String(-6 * k);
      });
    }
    return {hidden, error: null};
  }

  // Tuning steps are named beside the plot like the notes of a keyboard. Without steps there, it shows hertz.
  function drawPitch(context, look, tuning, size) {
    const {view} = camera, keys = tonalStyleKeys(context);
    const unit = HEIGHT / Math.max(1, size.height), gutter = plot.left - 7 * WIDTH / Math.max(1, size.width);
    // A guide is drawn unless every reference it belongs to is hidden.
    const keyOf = g => g.members.map(m => tonalStyleKey(m.referenceId, context)).find(k => !look.tonal[k]?.hidden) ?? null;
    shown = tuning.guides.filter(g => keyOf(g) !== null);
    named = [];
    const steps = [];
    for (const g of shown) {
      // Tunings that meet share one line, which names each one's step: 4\22 · 5/4.
      const labels = g.members.map(label).filter(Boolean);
      if (!labels.length) continue;
      const name = labels.find(l => l.named);
      if (name) named.push({pitch: g.pitch, name: name.text});
      const texts = [...new Set(labels.map(l => l.text))];
      if (texts.join(' · ').length > 12) texts.splice(1, texts.length - 1, '+' + (texts.length - 1));
      steps.push({...labels[0], text: texts.join(' · '), root: labels.some(l => l.root), y: y(g.pitch), pitch: g.pitch});
    }
    const labelled = steps.length >= 2, ticks = Math.max(3, Math.min(12, Math.floor(size.height / 65)));
    for (let i = 0; i <= ticks; i++) {
      const pitch = view.low + view.range * i / ticks, py = y(pitch);
      if (look.grid) add('line', {x1: plot.left, x2: plot.right, y1: py, y2: py, class: 'grid-line'});
      if (!labelled && i > 0 && i < ticks) add('text', {x: gutter, y: py + 4, 'text-anchor': 'end', class: 'tick-label', 'data-axis-tick': 'pitch'}, fmt(hz(pitch)));
    }
    const roots = new Set(steps.filter(l => l.root).map(l => l.pitch));
    for (const g of shown) {
      const py = y(g.pitch), key = keyOf(g), root = roots.has(g.pitch);
      const line = node('line', {x1: plot.left, x2: plot.right, y1: py, y2: py,
        class: 'tonal-guide' + (g.members.length > 1 ? ' coincident' : '') + (root ? ' root-guide' : ''),
        'data-tonal-pitch': g.pitch, 'data-tonal-count': g.members.length, 'data-tonal-coincidence': g.coincidence, 'data-tonal-key': key});
      styleGuide(line, effectiveStyle(look.tonal[key], keys.indexOf(key), 'tonal'), root ? 1.6 : 1);
      line.append(node('title', {}, describeGuide(g)));
      layer.append(line);
      if (g.members.length > 1 && !labelled) add('text', {x: plot.left + 4, y: clamp(py - 3, plot.top + 10, plot.bottom - 3), class: 'guide-label', 'data-tonal-alias-count': g.members.length}, '×' + g.members.length);
    }
    if (labelled) {
      const placed = [], gap = 13 * unit;
      // Roots first, so every period keeps its label where there is not room for all of them.
      for (const l of [...steps].sort((a, b) => Number(b.root) - Number(a.root))) {
        if (l.y < plot.top + 15 * unit || l.y > plot.bottom - 15 * unit || placed.some(q => Math.abs(q - l.y) < gap)) continue;
        placed.push(l.y);
        add('text', {x: gutter, y: l.y + 4 * unit, 'text-anchor': 'end', class: 'degree-label' + (l.root ? ' root' : ''), 'data-axis-tick': 'degree', 'data-degree': l.index}, l.text);
      }
    }
    return !labelled ? 'Hz' : new Set(steps.map(l => l.family)).size > 1 ? 'Tuning' : steps[0].family === 'just' ? 'Ratio' : steps.some(l => l.named) ? 'Note' : 'Step';
  }

  return {
    describe: describeGuide,
    /** Names of the tuning steps in view, for notes that sit exactly on one. */
    named: () => named,
    /** The drawn tuning guide nearest a pitch, or null when there is none. */
    nearest: pitch => shown.reduce((best, g) => !best || Math.abs(g.pitch - pitch) < Math.abs(best.pitch - pitch) ? g : best, null),
    /** Returns what could not be drawn: {rhythm: {hidden, error}, tuning: {guides, dense, error}}. */
    draw() {
      const {value: doc, settings, settingsRevision} = session.snapshot(), {context} = doc.project, look = readGuides(doc.guides);
      camera.measure(tonalStyleKeys(context).length > 1 ? 82 : 56);
      layer.replaceChildren();
      const size = camera.size();
      drawSeconds(look, size.width);
      const rhythm = doc.rhythm && core.settings().timeGuides ? drawRhythm(doc, look, settings.rhythmVisible) : {hidden: [], error: null};
      const tuning = tuningGuides(context, settingsRevision);
      const heading = drawPitch(context, look, tuning, size);
      add('path', {d: 'M' + plot.left + ' ' + plot.top + 'V' + plot.bottom + 'H' + plot.right, fill: 'none', class: 'axis'});
      add('text', {x: 5 * WIDTH / Math.max(1, size.width), y: 12 * (HEIGHT / Math.max(1, size.height)), class: 'tick-label', 'data-axis-title': 'pitch'}, heading);
      add('rect', {x: plot.left, y: 0, width: plot.width, height: RULER, class: 'ruler-surface', 'aria-hidden': 'true'});
      add('rect', {x: 0, y: plot.top, width: plot.left, height: plot.height, class: 'pitch-surface', 'aria-hidden': 'true'});
      // The drawing is stretched, so text is drawn back to its own shape.
      const sx = Math.max(1, size.width) / WIDTH, sy = Math.max(1, size.height) / HEIGHT;
      for (const text of layer.querySelectorAll('text')) {
        const a = Number(text.getAttribute('x')), b = Number(text.getAttribute('y'));
        text.style.fontSize = '12px';
        text.setAttribute('transform', 'translate(' + a + ' ' + b + ') scale(' + 1 / sx + ' ' + 1 / sy + ') translate(' + -a + ' ' + -b + ')');
      }
      return {rhythm, tuning};
    },
  };
}
