// XenRoll's own page: a roll to try, made with the published library as any page can. The least a page needs is
// in the README.
import {createXenRoll, math, music, project, transport} from './lib/xenroll.browser.js';

const $ = id => document.getElementById(id), buttons = group => [...$(group).querySelectorAll('button')];

// ---- A short piece in just intonation, over a held 1/1 -------------------------------------------------
const ROOT = 220, pitch = ratio => math.hzToPitch(ROOT * ratio);
/** [start, seconds, ratio], or a list of [seconds, ratio] for a curve. */
const NOTES = [
  [0, 8, 1],
  [0, 2, 5 / 4], [2, 4, 7 / 6], [6, 2, 5 / 4],
  [0, 2, 3 / 2], [2, 2, 7 / 5], [4, 2, 4 / 3], [6, 2, 3 / 2],
  [0, 4, 7 / 4], [4, 2, 5 / 3], [6, 2, [[0, 5 / 3], [.8, 2]]],
];
const CHORDS = [[0, 2, '4:5:6:7'], [2, 4, '1/(7:6:5:4)'], [4, 6, '6:7:8:10'], [6, 8, '4:5:6:8']];

const TUNINGS = {
  just: {family: 'just', ratios: '1/1 7/6 5/4 4/3 7/5 3/2 5/3 7/4'},
  ...Object.fromEntries([12, 22, 31].map(divisions => [divisions, {family: 'equal', divisions}])),
  free: null,
};
/** What to change in a project's tuning to get one of these, or null when it has it already. */
const planTuning = (context, name) => project.planRail(context, {rootHz: ROOT, period: '2/1', tuning: TUNINGS[name], scale: null});

const session = project.createPitchWorkstationSession(project.createPitchDocument({project: music.createPitchContourProject({
  context: planTuning(null, 'just').context,
  events: NOTES.map(([start, duration, ratio], i) => music.createSecondsEvent({id: 'n' + i, start, duration, amplitude: .14,
    pitchCurve: (Array.isArray(ratio) ? ratio : [[0, ratio]]).map(([offsetSeconds, ratio]) => ({offsetSeconds, pitch: pitch(ratio)}))})),
})}));
const piece = () => session.snapshot().realized;

// ---- The roll ------------------------------------------------------------------------------------------
const roll = createXenRoll($('roll'), {
  session,
  navigators: {time: $('overview')},
  // Play what is being drawn or moved, unless the piece is playing.
  audition(hz) {
    if (!audio || audio.getStatus().state !== 'running' || playing()) return null;
    const voice = audio.startVoiceHz(hz, {groupId: 'draw', wave: 'triangle', gain: .12});
    return {retuneHz: voice.retuneHz, finish: voice.release, release: voice.release};
  },
});

function say(message, error = false) {
  $('said').textContent = message;
  $('said').dataset.error = String(error);
}
roll.on('notice', ({message, error}) => say(message, error));

// A lane with the name of each chord, for as long as those are the notes there.
function sounds([start, end, name]) {
  const [, under, list] = /^(1\/)?\(?([\d:]+)\)?$/.exec(name), numbers = list.split(':').map(Number), at = end - .1;
  const notes = piece().events.filter(e => e.start < end && e.start + e.duration > start + 1e-6);
  if (notes.length !== numbers.length || notes.some(e => e.start > at || e.start + e.duration < at)) return false;
  const heard = notes.map(e => music.pitchAt(e, at - e.start)).sort((a, b) => a - b);
  return numbers.every((n, i) => Math.abs(heard[i] - heard[0] - math.ratioToCents(under ? numbers[0] / n : n / numbers[0])) < .01);
}
roll.addLane((layer, {node, text, x, top, bottom, pixel, plot}) => {
  const widest = Math.max(...CHORDS.map(([, , name]) => name.length)) * .6;   // in ems
  for (const [start, end, name] of CHORDS.filter(sounds)) {
    // The name stays in the middle of what is on screen of its chord, and gets smaller before it runs out of it.
    const left = Math.max(x(start), plot.left), right = Math.min(x(end), plot.right), size = Math.min(12, ((x(end) - x(start)) / pixel.x - 6) / widest);
    if (right <= left) continue;
    layer.append(node('rect', {class: 'chord', x: left, y: top, width: right - left, height: bottom - top}));
    if (right - left > name.length * size * .6 * pixel.x) layer.append(text((left + right) / 2, (top + bottom) / 2 + size * .34 * pixel.y, name, {class: 'chord-name', 'font-size': size}));
  }
}, {height: 26});

// ---- Tools, tunings and undo ---------------------------------------------------------------------------
const ZOOM = matchMedia('(pointer: coarse)').matches ? ' Pinch to zoom.' : ' Scroll to look around, with Ctrl to zoom.';
const HINTS = {
  note: 'Drag to draw a note.' + ZOOM,
  curve: 'Draw a note that bends, in one stroke.',
  select: 'Choose a note, or drag a box around some. Then move them, or pull an end.',
  erase: 'Drag across notes to erase them.',
  pan: 'Drag to look around.' + ZOOM,
};
const press = (group, chosen) => { for (const b of buttons(group)) b.setAttribute('aria-pressed', String(b === chosen)); };
for (const b of buttons('tools')) b.addEventListener('click', () => { roll.setTool(b.dataset.tool); say(HINTS[b.dataset.tool]); });
const showTool = () => press('tools', buttons('tools').find(b => b.dataset.tool === roll.tool));
roll.on('tool', showTool);

const context = () => session.snapshot().value.project.context;
/** Change the lines that notes snap to. The notes that are there keep their pitch. */
function tune(name) {
  const plan = planTuning(context(), name);
  if (!plan) return;
  roll.cancel();
  const {value} = session.snapshot(), bound = project.affectedDependencies(value.project, plan);
  const options = project.dependencyOptions(value.project, plan, bound.map(({eventId, canRetain}) => canRetain ? {eventId, kind: 'retain', mode: 'preserve'} : {eventId, kind: 'detach'}));
  session.commit(session.prepareReference(plan.context, options), 'Tuning');
}
function showTuning() {
  const now = project.readRail(context()).tuning, tuned = !!now;
  session.configure({pitchVisible: 'all', pitchTargets: 'all', snapSource: tuned ? 'tonal' : 'off'});
  press('tunings', buttons('tunings').find(b => b.dataset.tuning === (!tuned ? 'free' : now.family === 'just' ? 'just' : String(now.divisions))));
}
for (const b of buttons('tunings')) b.addEventListener('click', () => {
  tune(b.dataset.tuning);
  say(b.dataset.tuning === 'free' ? 'New notes go exactly where you draw them.' : 'New notes land on the lines. The ones here stay as they are.');
});

const showUndo = () => { const {canUndo, canRedo} = session.snapshot(); $('undo').disabled = !canUndo; $('redo').disabled = !canRedo; };
$('undo').addEventListener('click', roll.undo);
$('redo').addEventListener('click', roll.redo);
$('fit').addEventListener('click', () => roll.fit());
// Undo can bring back another tuning, so its button follows the project and not the click.
session.subscribe(({before, after}) => queueMicrotask(() => {
  showUndo();
  if (before.value.project.context !== after.value.project.context) showTuning();
}));

// ---- Sound: XenSound's published library. Without it the page still works, in silence --------------------
let audio = null, player = null;
const playing = () => ['playing', 'starting'].includes(player?.snapshot().state);
const loaded = import('https://nickvuci.github.io/XenSound/lib/xensound.browser.js').then(({createXenAudioEngine}) => {
  audio = createXenAudioEngine({onError: error => say('Sound: ' + error.message, true)});
  player = transport.createXenTransport({audio, onChange: showPlayer,
    // A triangle wave has the overtones that make a pure chord lock and a tempered one beat.
    prepareRun: events => ({events: events.map(e => ({...e, wave: 'triangle'})), schedule: audio.scheduleFrequencyVoices, latencySeconds: 0, tailSeconds: .1})});
});
loaded.catch(() => {});

function showPlayer({state, reason, position, error}) {
  $('play').textContent = playing() ? 'Pause' : 'Play';
  if (state === 'playing') requestAnimationFrame(follow);
  if (reason === 'finished') roll.setPlayhead(0, {follow: true}); else if (state === 'paused') roll.setPlayhead(position);
  if (error) say(error.message, true);
}
function follow() {
  if (player.snapshot().state !== 'playing') return;
  roll.setPlayhead(player.currentPosition(), {follow: true});
  requestAnimationFrame(follow);
}
$('play').addEventListener('click', async () => {
  if (playing()) { player.pause(); return; }
  if (!player) {
    say('Loading the sound…');
    try { await loaded; say(''); } catch { say('The sound could not be loaded. Reload the page to try again.', true); return; }
  }
  if (piece().events.length) await player.play(piece()); else say('There is nothing to play yet.');
});
roll.on('editstart', () => { if (playing()) player.pause(); });
roll.on('seek', ({phase, time}) => {
  if (phase === 'start' && playing()) player.pause();
  if (phase === 'end' || phase === 'jump') void player?.seek(time, piece());
});
// Browsers start sound only from a click or tap: the first one anywhere does it, so drawing is heard too.
addEventListener('click', () => {
  if (!audio || audio.getStatus().state === 'running') return;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* iPhones only: play even when set to silent */ }
  audio.prepare({retryResume: true}).catch(() => {});
}, {capture: true});

// ---- Light and dark ------------------------------------------------------------------------------------
// Follows the device until pressed; the choice is kept under `theme`, as on every Nick Vuci page.
const toggle = $('theme'), media = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : media.matches;
function showTheme() {
  const dark = isDark(), label = dark ? 'Switch to light theme' : 'Switch to dark theme';
  toggle.classList.toggle('is-dark', dark);
  toggle.setAttribute('aria-pressed', String(dark));
  toggle.setAttribute('aria-label', label);
  toggle.title = label;
}
toggle.addEventListener('click', () => {
  const next = isDark() ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('theme', next); } catch { /* storage blocked */ }
  showTheme();
});
media.addEventListener('change', showTheme);

// ---- Begin ---------------------------------------------------------------------------------------------
showTuning(); showTool(); showUndo(); showTheme(); say(HINTS.note);
roll.fit();
