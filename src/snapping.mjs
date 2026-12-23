// Where a gesture lands: on the rhythm's guides in time, and on the tuning's steps in pitch. The two are
// independent, and what is drawn makes no difference to either.
import {snapCollectionTime} from 'xencore/rhythm';
import {MAX_PITCH, MIN_PITCH} from 'xencore/project';

export function createSnapping(core) {
  const {session} = core;
  let kept = null;

  /** Does time snap? Only if the page wants it and the project has levels to snap to. */
  function on() {
    const {value, settings} = session.snapshot();
    return core.settings().timeSnap && !!value.rhythm && settings.rhythmTargets.length > 0;
  }

  /** The guide nearest `t`, in seconds; the `direction` option takes the previous or next one instead. */
  function time(t, options = {}) {
    if (!on()) return t;
    const {value: {rhythm, project}, settings} = session.snapshot();
    const guide = snapCollectionTime(rhythm, project.tempoMap, t, {selection: settings.rhythmTargets, minSeconds: 0, ...options});
    if (!guide) throw new RangeError('No eligible snap guide.');
    core.gesture?.guideBeats?.set(guide.seconds, guide.beat);   // the exact beat, for the edit this becomes
    return guide.seconds;
  }

  return {
    on, time,
    /** The cell of the grid a pointer is in goes from the guide at or before it to the guide after it. */
    cellStart(t) { try { return time(t, {direction: 'previous'}); } catch { return time(t); } },
    cellEnd: (t, soonest) => time(Math.max(t, soonest), {direction: 'next', minSeconds: soonest}),
    /** The tuning step a pitch snaps to, or the pitch itself when pitch snapping is off. */
    pitch(raw, min = MIN_PITCH, max = MAX_PITCH) {
      const {value: {project: {context}}, settings, settingsRevision} = session.snapshot();
      if (settings.snapSource === 'off') return {pitch: raw, source: 'off'};
      if (kept?.context === context && kept.settings === settingsRevision && kept.raw === raw && kept.min === min && kept.max === max) return kept.guide;
      const guide = session.snap(raw, min, max);
      if (!guide) throw new RangeError('No eligible tonal target.');
      kept = {context, settings: settingsRevision, raw, min, max, guide};
      return guide;
    },
  };
}
