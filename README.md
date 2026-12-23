# XenRoll

The piano roll: the notes and curves of a [XenCore](https://github.com/NickVuci/XenCore) project over time and
pitch, to see and to edit, on any page. It is plain JavaScript and uses XenCore and nothing else. XenStudio is the
app around it. It lives in XenStudio's repository until it gets one of its own.

```js
import {createPitchContourProject} from 'xencore/music';
import {createPitchDocument, createPitchWorkstationSession} from 'xencore/project';
import {createXenRoll} from './xenroll/index.mjs';

const session = createPitchWorkstationSession(createPitchDocument({project: createPitchContourProject()}));
const roll = createXenRoll(document.getElementById('roll'), {session});
```

The page also needs `xenroll.css`, and an element with a size. [`example/`](example/example.mjs) is that page with a
few buttons: `npm start`, then open `/xenroll/example/`.

The session has the project, its edits and its undo history. The roll shows whatever is in it, whoever changed it,
so a page can edit the same session, or put two rolls on it.

## Options

All but `session` can be left out.

| Option | What it is |
|---|---|
| `session` | A XenCore workstation session |
| `settings` | What the page decides, as an object or a function that returns one, read each time: `timeGuides` and `timeSnap` (both on), `newNotes` (`'seconds'`, or `'beats'` to follow the tempo), `track` (the one being edited; notes on others are faded) |
| `audition(hz, {id, pointerType})` | Play a pitch while it is drawn or moved. Return `{retuneHz, finish, release}`, or nothing. `id` is the note being moved, `null` for a new one |
| `extras` | What else is on the timeline: `end()` in seconds, and `events()`, a list of `{start, duration, pitchCurve}` that Fit should show |
| `navigators` | Elements for the overview bars: `time`, `pitch`, and `end()` if the timeline goes on after the last note |
| `labels` | `guide(member)` returns `{text, root}` to name tuning steps in another way |
| `keys` | `false` when the page listens for keys itself and passes them on with `roll.key(event)` |

## What it tells the page

`roll.on(type, listener)` returns a function that stops it.

| Event | When |
|---|---|
| `view` | Everything was drawn again. `rhythm.hidden` and `tuning.dense` say what there was no room for |
| `notes` | The notes were drawn again: they, or the selection, changed |
| `editstart`, `edit` | Just before the roll changes the project (a good time to pause playback), and after: `{kind, label, changed}` |
| `seek` | The ruler is being scrubbed: `phase` is `start`, `move`, then `end` or `cancel`. `jump` when a paste moves the playhead |
| `tool`, `clipboard` | A tool was picked; there is something, or no longer anything, to paste |
| `pointer` | The pointer is over `{time, pitch}`, drawing or changing `note` |
| `press` | A finger came down to draw. Some browsers allow sound to start only then |
| `timeline` | The overview bar changed: `{end, whole}` |
| `notice` | Something to tell the person: `{message, error, edit}` |

## What the page can ask

- **Look:** `view`, `setView`, `pan`, `zoom`, `fit`, `fitSelection`, `resetView`, `setPlayhead(seconds, {follow})`
- **Edit:** `tool`, `setTool`, `selection`, `select`, `selectAll`, `cycle`, `copy`, `paste`, `duplicate`, `delete`, `undo`,
  `redo`, `cancel`
- **Know:** `busy`, `overlapping`, `canPaste`, `geometry()`, `locate(event)`
- **Draw:** `render`, `addOverlay`, `addLane`, `drawNavigators`, `destroy`

Tools are `note`, `curve`, `select`, `erase` and `pan`. Their keys are N, C, V, E and H; F fits, the arrows pan, and
copy, paste, duplicate, undo and delete are where you expect them.

## Drawing on it

An overlay is drawn `under` the notes, `over` them, or on `top` of everything, and lets the pointer through. A lane is a
strip above or below the notes that pans and zooms with them. The roll leaves its pointer events to the page.

```js
const chords = [{start: 0, end: 4, name: '4:5:6'}, {start: 4, end: 8, name: '6:7:9'}];
const lane = roll.addLane((layer, {node, text, x, top, bottom, pixel}) => {
  for (const {start, end, name} of chords) {
    layer.append(node('rect', {x: x(start), y: top, width: x(end) - x(start), height: bottom - top, fill: 'none', stroke: 'currentColor'}),
      text(x(start) + 6 * pixel.x, bottom - 7 * pixel.y, name));
  }
}, {height: 26, label: 'Chords'});
lane.element.addEventListener('pointerdown', event => console.log(roll.locate(event).time));
```

The drawing function gets an empty layer each time. After changing what it shows, call `redraw()`; `remove()` takes it
away. `geometry()` describes what it is given: `x(seconds)` and `y(pitch)`, `path(note)`, `pixel` (one CSS pixel in
drawing units), and `text`, because the drawing is stretched and plain text would be too.

## Looks

Colours are the page's `--accent`, `--selected`, `--cursor`, `--grid`, `--axis`, `--text`, `--muted`, `--panel` and
`--border`. Without them the roll has its own, for light and dark. To change only the roll, set `--xenroll-accent` and
so on. The font is the page's.

## Changing it

It is strict: `npm test`, and `npm run test:roll`, which draws, moves, pinches and types on an empty page and takes a few
seconds. CI runs that in Chromium, Firefox and WebKit. `index.mjs` lists what a page may import; everything else can
change without notice. Tests keep both sides of that line: the roll imports only XenCore, and XenStudio only `index.mjs`.

| File | What is in it |
|---|---|
| `roll` | Puts the parts together: events, drawing order, the view |
| `camera`, `viewport`, `navigator` | What is on screen, exact ranges, the overview bars |
| `grid`, `guide-style`, `notes` | What is drawn |
| `gestures`, `snapping`, `commands`, `selection`, `precision` | What the pointer does, and the edit it becomes |
| `editing` | Tools, selection, clipboard, keys |
| `overlays`, `lanes`, `tip` | Drawings a page adds; the label beside the pointer |
