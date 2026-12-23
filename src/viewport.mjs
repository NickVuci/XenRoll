// Views: from exact ranges and back, and the one that fits some notes.
import {MAX_FREQUENCY,MIN_FREQUENCY,hzToPitch,pitchToHz} from 'xencore';
import {MIN_PITCH,MAX_PITCH} from 'xencore/project';
export const MIN_TIME_SPAN=.25, MIN_PITCH_RANGE=120;
export function viewportFromRanges({start,end,lowHz,highHz}){
  if(![start,end,lowHz,highHz].every(Number.isFinite)||start<0||end-start<MIN_TIME_SPAN||!Number.isFinite(end-start))
    throw new RangeError('Time range must be finite, nonnegative and at least 0.25 s wide.');
  if(lowHz<MIN_FREQUENCY||highHz>MAX_FREQUENCY||highHz<=lowHz)
    throw new RangeError('Pitch range must be increasing within 15–16000 Hz.');
  const low=hzToPitch(lowHz),range=hzToPitch(highHz)-low;
  if(range<MIN_PITCH_RANGE-1e-9)throw new RangeError('Pitch range must span at least 120 cents.');
  return {start,span:end-start,low,range:Math.max(MIN_PITCH_RANGE,range)};
}
export function viewportRanges(view){
  const hz=p=>p<=MIN_PITCH?MIN_FREQUENCY:p>=MAX_PITCH?MAX_FREQUENCY:pitchToHz(p);
  return {start:view.start,end:view.start+view.span,lowHz:hz(view.low),highHz:hz(view.low+view.range)};
}
export function fitEvents(events,{all=false}={}){
  let low=hzToPitch(110),high=hzToPitch(880),start=0,end=0;
  if(events.length){
    low=Infinity;high=-Infinity;start=Infinity;
    for(const e of events){start=Math.min(start,e.start);end=Math.max(end,e.start+e.duration);
      for(const p of e.pitchCurve){low=Math.min(low,p.pitch);high=Math.max(high,p.pitch);}}
    low=Math.max(MIN_PITCH,low-300);high=Math.min(MAX_PITCH,high+300);
  }
  const range=Math.max(600,high-low);
  low=Math.max(MIN_PITCH,Math.min(low,MAX_PITCH-range));
  if(all||!events.length)return {start:0,span:Math.max(8,Math.min(Number.MAX_VALUE,end*1.1)),low,range};
  const duration=end-start,pad=Math.max(.125,duration*.1);
  const left=Math.max(0,start-pad),right=Math.min(Number.MAX_VALUE,end+pad);
  return {start:left,span:Math.max(MIN_TIME_SPAN,right-left),low,range};
}
