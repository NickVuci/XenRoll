// B.07.6 snap and quantize audit (R-031): time snap and pitch snap are
// independent. In each of the four combinations the axis that is not snapped
// keeps exactly the value it has with both snaps off. Group quantize is one
// common translation. Oracles are literal values or the both-off result.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as music from 'xencore/music';
import * as r from 'xencore/rhythm';
import {createPitchDocument,createPitchWorkstationSession} from 'xencore/project';
import {moveCommand,resizeCommand} from '../src/commands.mjs';
import {groupBounds} from '../src/selection.mjs';

const grid=r.createReferenceCollection([{id:'main',grid:r.createReferenceGrid({period:4,levels:[r.equalReferenceLevel(4,4,{id:'pulse',parentId:'cycle'})]})}]);
const pulse=[{gridId:'main',levelId:'pulse'}];
function fixture(){
 const a=music.createSecondsEvent({id:'a',start:.3,duration:.5,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:6037.3}]});
 const b=music.createSecondsEvent({id:'b',start:.9,duration:.4,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:6100},{offsetSeconds:.4,pitch:6250}]});
 const c=music.createBeatEvent({anchor:'beats',id:'c',startBeat:'5/2',durationBeats:'1/2',amplitude:.1,pitchCurve:[{offsetBeats:'0',pitch:6400},{offsetBeats:'1/2',pitch:6450}]});
 return createPitchDocument({project:music.createPitchContourProject({tempoMap:r.createConstantTempoMap(60),events:[a,b,c]}),rhythm:grid});
}
// A stand-in tonal snap: nearest multiple of 100 cents inside the bounds.
const toHundred=(p,min,max)=>Math.min(max,Math.max(min,Math.round(p/100)*100));
function moved(ids,dSec,dCents,{time,pitch}){
 const d=fixture(),h=createPitchWorkstationSession(d);h.configure({rhythmTargets:pulse});
 const originals=h.snapshot().realized.events.filter(e=>ids.includes(e.id)),b=groupBounds(originals);
 const op=moveCommand(d,originals,originals[0].pitchCurve[0].pitch,b,dSec,dCents,{snap:time,pitchSource:pitch?'tonal':'off',pitchSnap:toHundred});
 const p=h.prepare(op);assert.equal(h.commit(p),true);
 return {op,events:Object.fromEntries(p.realized.events.map(e=>[e.id,e])),native:p.document.project.events};
}
const shape=e=>e.pitchCurve.map(k=>[k.offsetSeconds,k.pitch]);

test('R-031 move: four snap combinations, the unaffected axis is exact',()=>{
 const off=moved(['a','b'],.47,33.3,{time:false,pitch:false}),time=moved(['a','b'],.47,33.3,{time:true,pitch:false});
 const pitch=moved(['a','b'],.47,33.3,{time:false,pitch:true}),both=moved(['a','b'],.47,33.3,{time:true,pitch:true});
 // Both off: the raw delta on both axes.
 assert.equal(off.events.a.start,.3+.47);assert.equal(off.events.a.pitchCurve[0].pitch,6037.3+33.3);
 // Time only: onset on the nearest pulse (0.77 s → beat 1 = 1 s); pitch identical to both-off.
 assert.equal(time.events.a.start,1);assert.equal(time.events.b.start-time.events.a.start,.9-.3,'spacing kept');
 for(const id of ['a','b'])assert.deepEqual(time.events[id].pitchCurve.map(k=>k.pitch),off.events[id].pitchCurve.map(k=>k.pitch));
 // Pitch only: anchor pitch on 6100 (6070.6 rounded), shape kept; time identical to both-off.
 assert.equal(pitch.events.a.pitchCurve[0].pitch,6100);
 assert.equal(pitch.events.b.pitchCurve[1].pitch-pitch.events.b.pitchCurve[0].pitch,150,'curve shape kept');
 for(const id of ['a','b']){assert.equal(pitch.events[id].start,off.events[id].start);assert.equal(pitch.events[id].duration,off.events[id].duration);}
 // Both: time equals time-only, pitch equals pitch-only.
 for(const id of ['a','b']){
  assert.equal(both.events[id].start,time.events[id].start);
  assert.deepEqual(both.events[id].pitchCurve.map(k=>k.pitch),pitch.events[id].pitchCurve.map(k=>k.pitch));
 }
 // The unselected beat note is untouched in every case.
 for(const x of [off,time,pitch,both])assert.deepEqual(x.native.find(e=>e.id==='c'),fixture().project.events[2]);
});

test('R-031 beat-anchored move keeps exact beats: snapped onset lands on an exact guide beat',()=>{
 const time=moved(['c'],.37,0,{time:true,pitch:false}),off=moved(['c'],.37,0,{time:false,pitch:false});
 const c=x=>x.native.find(e=>e.id==='c');
 assert.equal(c(time).startBeat,'3/1');assert.equal(c(time).durationBeats,'1/2');assert.deepEqual(c(time).pitchCurve,fixture().project.events[2].pitchCurve);
 assert.equal(c(off).durationBeats,'1/2','length in beats is kept without snap');assert.deepEqual(c(off).pitchCurve,fixture().project.events[2].pitchCurve);
});

test('R-031 vertical-only and horizontal-only drags never touch the other axis',()=>{
 const d=fixture(),h=createPitchWorkstationSession(d),[a]=h.snapshot().realized.events,b=groupBounds([a]);
 const vertical=moveCommand(d,[a],a.pitchCurve[0].pitch,b,.25,40,{horizontal:false,snap:true,pitchSource:'tonal',pitchSnap:toHundred});
 assert.deepEqual(vertical,{kind:'move',ids:['a'],deltaCents:62.69999999999982});
 const horizontal=moveCommand(d,[a],a.pitchCurve[0].pitch,b,.25,40,{vertical:false,snap:false,pitchSource:'tonal',pitchSnap:toHundred});
 assert.deepEqual(horizontal,{kind:'move',ids:['a'],time:{domain:'seconds',delta:.25},deltaCents:0});
});

test('resize changes time only, whatever the pitch mode',()=>{
 const d=fixture(),h=createPitchWorkstationSession(d);h.configure({rhythmTargets:pulse});
 const old=h.snapshot().realized.events.find(e=>e.id==='b');
 const p=h.prepare(resizeCommand(d,old,'right',{...old,duration:1.1-old.start+.07},{snap:true,selection:pulse}));
 assert.equal(h.commit(p),true);const e=p.realized.events.find(x=>x.id==='b');
 assert.equal(e.start,.9);assert.deepEqual(e.pitchCurve.map(k=>k.pitch),[6100,6250]);
});

test('group quantize is one common translation; shape, spacing and other notes are kept',()=>{
 const d=fixture(),h=createPitchWorkstationSession(d);h.configure({rhythmTargets:pulse});
 const before=h.snapshot().realized.events;
 const p=h.prepare({kind:'move-rhythm',ids:['a','b'],snap:true});assert.equal(h.commit(p),true);
 const after=Object.fromEntries(p.realized.events.map(e=>[e.id,e])),shift=after.a.start-.3;
 assert.equal(after.a.start,0,'0.3 s → nearest pulse at 0');
 assert.equal(after.b.start-after.a.start,.9-.3);
 for(const id of ['a','b']){const e=before.find(x=>x.id===id);assert.deepEqual(shape(after[id]),shape(e));assert.equal(after[id].duration,e.duration);}
 assert.deepEqual(p.document.project.events[2],d.project.events[2]);assert.ok(shift<0);
});
