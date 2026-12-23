# Working on XenRoll

For people and coding assistants. If something here stops being true, fix it in the same pull request.

## What this repository owns

The piano roll, on any page: notes and curves over time and pitch, tuning and rhythm guides, tools, gestures,
snapping, selection, clipboard, keys, zoom, overview bars, the playhead, and room for a page's own overlays and
lanes. Also its public page, in `site/`.

Something new on the roll, like chords or a spectrum, is an overlay or a lane that a page adds. It only goes in here
if every page would want it.

Elsewhere: tuning maths, notes, rhythm, and the project file with its edits and undo are in
[XenCore](https://github.com/NickVuci/XenCore); sound is in [XenSound](https://github.com/NickVuci/XenSound); panels,
files, recording and lessons are in [XenStudio](https://github.com/NickVuci/XenStudio).

## What it may import

Only XenCore, as `xencore`, `xencore/music`, `xencore/rhythm` and `xencore/project`. It is a peer dependency, so an app
and the roll share one copy; the version tests run with is pinned under `devDependencies`. Never XenSound, XenStudio
or any other package at run time, and nothing in `src/` looks for something on the page: the page hands it over.
`tests/boundary.test.mjs` enforces this.

`site/` is a page like any other. It uses the built library, and XenSound's published one for its sound.

## Rules

- **What `src/index.mjs` exports, and the roll's methods and events, are the API.** `tests/api-surface.json` freezes
  them and the [README](README.md) explains them. A change to that list is a deliberate API change: the pull request
  says so.
- **Tests are strict.** Whatever the roll does has a check in `tests/browser.mjs`, done with a real pointer or key.
  Add one with every change. Don't weaken one, or widen a tolerance, to get a change through.
- **Nothing is rounded unless the page asks to snap.** A note lands exactly under the pointer.
- **Musical logic goes in XenCore**, and is released there first. Colours and the font come from the page.

## Test

```sh
npm ci
npm test                         # Node tests, a second
npx playwright install chromium  # once
npm run test:browser             # everything, in Chromium, about 10 seconds
npm start                        # the public page, from your copy
```

## Ship

Work on a branch and open a pull request; don't push to `main`. CI runs everything in Chromium, Firefox and WebKit
(about 2 minutes). Merge when it is green. Merging publishes the page and the library at
<https://nickvuci.github.io/XenRoll/>, after the same tests pass again on `main`.

If `src/` or `package.json` changed, the merge also gets a version tag: `v0.1.0`, then `v0.1.1` and so on by itself.
When a change breaks apps (something in the API removed, renamed or doing something else), raise the second number of
`version` in `package.json` in the same pull request, and the next tag is `v0.2.0`.

XenStudio keeps the tag it is pinned to until `npm run libraries` is run there. To see a change in it before releasing
anything, run `npm run libraries -- ../XenRoll` there.

To move to another XenCore, name the tag: `npm install --save-dev xencore@github:NickVuci/XenCore#v0.1.1`.
