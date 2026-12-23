// Exact edits of one note, zooming around a point, and how far a point is from a line.
import {MAX_FREQUENCY,MIN_FREQUENCY,hzToPitch,pitchToHz} from 'xencore';
import {createEvent,stretchedEvent,shiftedEvent} from 'xencore/music';
import {MIN_PITCH,MAX_PITCH} from 'xencore/project';
export function resizeFromLeft(event,start,minDuration=.025){
  if(!Number.isFinite(start)||!Number.isFinite(minDuration)||minDuration<=0)throw new RangeError('Invalid resize.');
  if(start===event.start)return event;
  const end=event.start+event.duration;
  const next=Math.max(0,Math.min(start,end-Math.min(minDuration,event.duration)));
  if(next===event.start)return event;
  return createEvent({...stretchedEvent(event,end-next),start:next});
}
export function numericalEdit(event,{start,duration,frequencyHz,gain}){
  if(!Number.isFinite(start)||!Number.isFinite(duration)||!Number.isFinite(gain)||
     !Number.isFinite(frequencyHz)||frequencyHz<MIN_FREQUENCY||frequencyHz>MAX_FREQUENCY)
    throw new RangeError('Enter finite event values and a frequency within 15–16000 Hz.');
  const old=event.pitchCurve[0].pitch;
  const originalHz=old===MIN_PITCH?MIN_FREQUENCY:old===MAX_PITCH?MAX_FREQUENCY:pitchToHz(old);
  const delta=frequencyHz===originalHz?0:hzToPitch(frequencyHz)-old;
  const scaled=stretchedEvent(event,duration);
  const shifted=shiftedEvent(scaled,{deltaCents:delta});
  if(shifted.pitchCurve.some(p=>p.pitch<MIN_PITCH||p.pitch>MAX_PITCH))
    throw new RangeError('The complete curve must remain within the audible range.');
  return createEvent({...shifted,start,amplitude:gain});
}
// Preserve the world coordinate under a pointer as its fractional viewport position changes.
export function anchoredView(view,{timeFraction=.5,pitchFraction=.5,span=view.span,range=view.range,
  nextTimeFraction=timeFraction,nextPitchFraction=pitchFraction}={}){
  return {start:view.start+timeFraction*view.span-nextTimeFraction*span,span,
    low:view.low+pitchFraction*view.range-nextPitchFraction*range,range};
}
export function segmentDistance(px,py,ax,ay,bx,by){
  const dx=bx-ax,dy=by-ay,den=dx*dx+dy*dy;
  const u=den?Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/den)):0;
  return Math.hypot(px-ax-u*dx,py-ay-u*dy);
}
