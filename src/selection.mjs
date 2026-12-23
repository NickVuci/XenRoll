// Pure geometry and group transform helpers. Coordinates are seconds / absolute cents.
import {shiftedEvent} from 'xencore/music';
import {MIN_PITCH,MAX_PITCH} from 'xencore/project';
export function selectionRect(t1,p1,t2,p2){
  if(![t1,p1,t2,p2].every(Number.isFinite))throw new RangeError('Invalid selection bounds.');
  return {left:Math.min(t1,t2),right:Math.max(t1,t2),low:Math.min(p1,p2),high:Math.max(p1,p2)};
}
// Liang-Barsky clipping includes touching edges, horizontal segments and points.
export function segmentIntersectsRect(ax,ay,bx,by,r){
  let lo=0,hi=1;
  for(const [a,b,min,max] of [[ax,bx,r.left,r.right],[ay,by,r.low,r.high]]){
    const d=b-a;
    if(d===0){if(a<min||a>max)return false;continue;}
    const s=(min-a)/d,t=(max-a)/d;
    lo=Math.max(lo,Math.min(s,t));hi=Math.min(hi,Math.max(s,t));
    if(lo>hi)return false;
  }
  return true;
}
export function eventIntersectsRect(event,r){
  if(event.start>r.right||event.start+event.duration<r.left)return false;
  const points=event.pitchCurve;
  let a=points[0];
  for(let i=1;i<=points.length;i++){
    const b=points[i]??{offsetSeconds:event.duration,pitch:a.pitch};
    if(segmentIntersectsRect(event.start+a.offsetSeconds,a.pitch,event.start+b.offsetSeconds,b.pitch,r))return true;
    a=b;
  }
  return false;
}
export function marqueeIds(events,r,base=[]){
  const ids=new Set(base);
  for(const e of events)if(eventIntersectsRect(e,r))ids.add(e.id);
  return ids;
}
export function groupBounds(events){
  if(!events.length)throw new RangeError('No events selected.');
  let start=Infinity,low=Infinity,high=-Infinity;
  for(const e of events){
    start=Math.min(start,e.start);
    for(const p of e.pitchCurve){low=Math.min(low,p.pitch);high=Math.max(high,p.pitch);}
  }
  return {start,low,high};
}
// Clamp a *common* shift before applying it to every event; the pitches are
// never independently quantized.
export function groupShift(bounds,deltaSeconds,deltaCents){
  if(![deltaSeconds,deltaCents].every(Number.isFinite))throw new RangeError('Invalid group shift.');
  const min=MIN_PITCH-bounds.low,max=MAX_PITCH-bounds.high;
  const cents=Math.max(min,Math.min(max,deltaCents));
  return {deltaSeconds:Math.max(-bounds.start,deltaSeconds)||0,deltaCents:cents||0};
}
export function previewGroup(events,shift){
  const result=new Map();
  for(const e of events)result.set(e.id,shiftedEvent(e,shift));
  return result;
}
