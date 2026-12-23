// A piano roll on a page of its own: XenCore and this folder, nothing else.
// Open it with `npm start`, at /xenroll/example/.
import {createPitchContourProject} from 'xencore/music';
import {createPitchDocument, createPitchWorkstationSession} from 'xencore/project';
import {createXenRoll} from '../index.mjs';

// The project lives in a XenCore session. The roll shows it and edits it.
const session = createPitchWorkstationSession(createPitchDocument({project: createPitchContourProject()}));
const roll = createXenRoll(document.getElementById('roll'), {session});

// Everything below is optional: buttons, and a line that says what happened.
const tools = document.getElementById('tools');
function button(label, act, tool) {
  const made = document.createElement('button');
  made.type = 'button';
  made.textContent = label;
  made.addEventListener('click', act);
  if (tool) { made.dataset.tool = tool; made.setAttribute('aria-pressed', String(tool === roll.tool)); }
  tools.append(made);
}
for (const tool of ['note', 'curve', 'select', 'erase', 'pan']) button(tool[0].toUpperCase() + tool.slice(1), () => roll.setTool(tool), tool);
button('Undo', roll.undo);
button('Redo', roll.redo);
button('Fit', () => roll.fit());

roll.on('tool', ({tool}) => { for (const b of tools.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === tool)); });
roll.on('notice', ({message}) => { document.getElementById('said').textContent = message; });
