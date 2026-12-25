# XenRoll

A piano roll for any tuning: the notes and curves of a [XenCore](https://github.com/NickVuci/XenCore) project over
time and pitch, to see and to edit, on any page. It is plain JavaScript and uses XenCore and nothing else.
[XenStudio](https://github.com/NickVuci/XenStudio) is the app around it.

**[Try it](https://nickvuci.github.io/XenRoll/)** · How to test and ship a change: [AGENTS.md](AGENTS.md)

## On a page

This is a whole page:

```html
<!doctype html>
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="https://nickvuci.github.io/XenRoll/lib/xenroll.css">
<div id="roll" style="height: 400px"></div>
<script type="module">
  import {createXenRoll, music, project} from 'https://nickvuci.github.io/XenRoll/lib/xenroll.browser.js';

  const {createPitchDocument, createPitchWorkstationSession} = project;
  const session = createPitchWorkstationSession(createPitchDocument({project: music.createPitchContourProject()}));
  const roll = createXenRoll(document.getElementById('roll'), {session});
</script>
```

The session has the project, its edits and its undo history. The roll shows whatever is in it, whoever changed it,
so a page can edit the same session, or put two rolls on it. The element needs a size.

`lib/xenroll.browser.js` is one ES module, always the latest `main` that passed every test
([version.json](https://nickvuci.github.io/XenRoll/lib/version.json) names the commit). XenCore is inside, in the
version the roll was tested with, as `math`, `music`, `rhythm`, `transport` and `project`. Make the project with
those: the roll doesn't know the notes of another copy. A page that can't load scripts from here, like a Claude
artifact, carries the two files of `lib/` beside it.

## In an app

Install a [version tag](https://github.com/NickVuci/XenRoll/tags) of it and of XenCore as ordinary packages. Nothing
has to be built:

```json
"xencore": "github:NickVuci/XenCore#v0.1.1",
"xenroll": "github:NickVuci/XenRoll#v0.1.0"
```

```js
import {createPitchContourProject} from 'xencore/music';
import {createPitchDocument, createPitchWorkstationSession} from 'xencore/project';
import {createXenRoll} from 'xenroll';   // and xenroll/xenroll.css
```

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
| `carry` | A finger that rested carries a note with the hand tool: `phase` is `start`, `move`, then `end` or `cancel`. `note` is the note where it is now, `isNew` says that it is a new one, `between` how far the finger is from that step towards the next, from -½ to ½, and `clientX` and `clientY` where it is on the page |
| `press` | A finger came down to draw. Some browsers allow sound to start only then |
| `timeline` | The overview bar changed: `{end, whole}` |
| `notice` | Something to tell the person: `{message, error, edit}` |

## What the page can ask

- **Look:** `view`, `setView`, `pan`, `zoom`, `fit`, `fitSelection`, `resetView`, `setPlayhead(seconds, {follow})`
- **Edit:** `tool`, `setTool`, `selection`, `select`, `selectAll`, `cycle`, `several`, `nudge`, `stretch`, `copy`, `paste`,
  `duplicate`, `delete`, `undo`, `redo`, `cancel`
- **Know:** `element`, `busy`, `overlapping`, `canPaste`, `geometry()`, `locate(event)`
- **Draw:** `render`, `addOverlay`, `addLane`, `drawNavigators`, `destroy`

Tools are `note`, `curve`, `select`, `erase`, `pan` and `hand`. The first five have the keys N, C, V, E and H; F fits, the arrows pan, and
copy, paste, duplicate, undo and delete are where you expect them.

`hand` is one tool for a finger. Tap beside the notes to add one, a beat long; tap a note to choose it, and beside it to
let go. Drag a note to move it, beside the notes to draw, or a round grip to change a length. The first six tuning
steps or rhythm lines take 14 and 26 pixels each, however close together they are drawn, and words above the finger
count them. Rest the finger first, and the note goes along right under it, or a new one does, at the step and the line
nearest to it. A finger hides those, so the page can use `carry` to show them larger beside it. For buttons of your own, `roll.nudge({steps, octaves, lines})` moves the chosen notes and
`roll.stretch(lines)` makes them longer or shorter. While `roll.several` is on, taps add to the chosen notes.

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
so on. The font is the one of the element it is in.

## What is where

A page uses what [`src/index.mjs`](src/index.mjs) exports: `createXenRoll`, and a few helpers for controls of its own,
such as exact view ranges and note fields. Everything else in `src/` can change without notice.

| File | What is in it |
|---|---|
| `roll` | Puts the parts together: events, drawing order, the view |
| `camera`, `viewport`, `navigator` | What is on screen, exact ranges, the overview bars |
| `grid`, `guide-style`, `notes` | What is drawn |
| `gestures`, `hand`, `snapping`, `commands`, `selection`, `precision` | What the pointer does, and the edit it becomes |
| `editing` | Tools, selection, clipboard, keys |
| `overlays`, `lanes`, `tip` | Drawings a page adds; the label beside the pointer |

It grew inside XenStudio until December 2026. [Its earlier history is there.](https://github.com/NickVuci/XenStudio/commits/16864d9d92cea12163252482a70028ab24145ad2/xenroll)
