// What a gesture asks XenCore to do. Only newly drawn notes start from seconds on the screen: notes that
// exist are changed by commands on their own beats or seconds, so nothing exact is lost by moving them.
import {BigRational,pitchToHz} from 'xencore';
import {createSecondsEvent,createBeatEvent,anchorEventToBeats,isPitchAnchoredContour} from 'xencore/music';
import {inverseProjectedBeat,addBeats,subtractBeats,scaleBeats,snapCollectionTime} from 'xencore/rhythm';
import {nativeEventId,MIN_PITCH,MAX_PITCH} from 'xencore/project';
import {groupShift} from './selection.mjs';
import {numericalEdit} from './precision.mjs';
export function findNative(doc,id){return doc.project.events.find(e=>nativeEventId(e)===id);}
export function canvasBeat(doc,seconds,{snap=false,selection='all',guideBeats}={}){
 if(!doc.project.tempoMap)throw RangeError('A tempo map is required.');
 if(snap&&doc.rhythm){
  if(guideBeats){
   const exact=guideBeats.get(seconds);if(exact!==undefined)return exact;
   const close=[...guideBeats].filter(([s])=>Math.abs(s-seconds)<=Math.max(1,Math.abs(seconds))*Number.EPSILON*8);
   if(close.length===1)return close[0][1];
  }
  const g=snapCollectionTime(doc.rhythm,doc.project.tempoMap,seconds,{selection,minSeconds:0});
  if(g&&Math.abs(g.seconds-seconds)<=Math.max(1,Math.abs(seconds))*Number.EPSILON*8)return g.beat;
 }
 return inverseProjectedBeat(doc.project.tempoMap,seconds);
}
function ratio(a,b){const [an,ad]=a.split('/').map(BigInt),[bn,bd]=b.split('/').map(BigInt);return BigRational.from(an*bd,ad*bn).toFractionString();}
export function drawCommand(doc,draft,anchor,options){
 const e=createSecondsEvent(draft);
 if(anchor==='seconds')return {kind:'draw',event:e};
 const converted=anchorEventToBeats(e,doc.project.tempoMap,{mode:'numerical'});
 if(!options.snap)return {kind:'draw',event:converted};
 const startBeat=canvasBeat(doc,draft.start,options),end=canvasBeat(doc,draft.start+draft.duration,options),durationBeats=subtractBeats(end,startBeat);
 const factor=ratio(durationBeats,converted.durationBeats);
 return {kind:'draw',event:createBeatEvent({...converted,startBeat,durationBeats,pitchCurve:converted.pitchCurve.map(p=>({...p,offsetBeats:scaleBeats(p.offsetBeats,factor)}))})};
}
export function moveCommand(doc,originals,anchor,bounds,deltaSeconds,deltaCents,{vertical=true,horizontal=true,snap=false,pitchSource='off',pitchSnap}={}){
 const ids=originals.map(e=>e.id),native=ids.map(id=>findNative(doc,id));
 if(native.some(e=>!e))throw RangeError('Unknown selected event.');
 const mixed=native.some(e=>e.anchor!==native[0].anchor),strict=mixed||native.some(isPitchAnchoredContour);
 if(strict&&(deltaCents<MIN_PITCH-bounds.low||deltaCents>MAX_PITCH-bounds.high))throw RangeError('Requested translation exceeds complete contour bounds.');
 if(strict&&horizontal&&deltaSeconds< -bounds.start)throw RangeError('Requested time translation precedes the canvas origin.');
 let shift;
 if(pitchSource==='tonal'){
  const min=MIN_PITCH-bounds.low,max=MAX_PITCH-bounds.high;
  const cents=vertical?Math.max(min,Math.min(max,deltaCents)):0;
  if(vertical&&typeof pitchSnap!=='function')throw RangeError('Tonal snap requires selected targets.');
  const snapped=vertical?pitchSnap(anchor+cents,anchor+min,anchor+max):anchor;
  if(!Number.isFinite(snapped))throw RangeError('No tonal guide can accommodate this selection.');
  shift={deltaSeconds:Math.max(-bounds.start,deltaSeconds)||0,deltaCents:snapped-anchor};
 }else if(pitchSource==='off')shift=groupShift(bounds,deltaSeconds,deltaCents);
 else throw RangeError('Unknown pitch source.');
 if(!horizontal||shift.deltaSeconds===0)return {kind:'move',ids,deltaCents:shift.deltaCents};
 if(mixed)throw RangeError('Move same temporal-anchor groups separately.');
 if(native[0].anchor==='beats'||snap)return {kind:'move-rhythm',ids,targetSeconds:bounds.start+shift.deltaSeconds,snap,deltaCents:shift.deltaCents};
 return {kind:'move',ids,time:{domain:'seconds',delta:shift.deltaSeconds},deltaCents:shift.deltaCents};
}
export function resizeCommand(doc,original,side,preview,options){
 const e=findNative(doc,original.id);
 if(!e)throw RangeError('Unknown selected event.');
 const edge=side==='left'?preview.start:preview.start+preview.duration;
 const originalEdge=side==='left'?original.start:original.start+original.duration;
 const nativeEdge=e.anchor==='seconds'?edge:edge===originalEdge?(side==='left'?e.startBeat:addBeats(e.startBeat,e.durationBeats)):canvasBeat(doc,edge,options);
 return {kind:'resize',id:original.id,side,edge:nativeEdge};
}
export function inspectorCommand(doc,original,fields,options){
 const e=findNative(doc,original.id);
 if(!e)throw RangeError('Unknown selected event.');
 // The host supplies only edited fields. Missing values never come back
 // through a DOM number or a seconds-to-beat inverse.
 const own=k=>Object.hasOwn(fields,k),command={kind:'set-event',id:original.id};
 if(Object.keys(fields).some(k=>!['start','duration','frequencyHz','gain'].includes(k)))throw RangeError('Unknown inspector field.');
 if(!Object.keys(fields).length)return command;
 const pitch=original.pitchCurve[0].pitch,frequency=pitch===MIN_PITCH?15:pitch===MAX_PITCH?16000:pitchToHz(pitch);
 const next=numericalEdit(original,{start:own('start')?fields.start:original.start,duration:own('duration')?fields.duration:original.duration,frequencyHz:own('frequencyHz')?fields.frequencyHz:frequency,gain:own('gain')?fields.gain:original.amplitude});
 if(own('gain')&&next.amplitude!==original.amplitude)command.amplitude=next.amplitude;
 if(own('frequencyHz')&&next.pitchCurve[0].pitch!==pitch)command.firstPitch=next.pitchCurve[0].pitch;
 const changedStart=own('start')&&next.start!==original.start,changedDuration=own('duration')&&next.duration!==original.duration;
 if(e.anchor==='seconds'){
  if(changedStart)command.start=next.start;
  if(changedDuration)command.duration=next.duration;
 }else{
  const nativeStart=changedStart?canvasBeat(doc,next.start,options):e.startBeat;
  if(changedStart)command.start=nativeStart;
  if(changedDuration)command.duration=subtractBeats(canvasBeat(doc,next.start+next.duration,options),nativeStart);
 }
 return command;
}
