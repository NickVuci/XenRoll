import test from 'node:test';
import assert from 'node:assert/strict';
import {hzToPitch} from 'xencore';
import {createNote,createEvent} from 'xencore/music';
import {viewportFromRanges,viewportRanges,fitEvents} from '../src/viewport.mjs';
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
test('exact viewport conversions, boundaries, and invalid drafts',()=>{
 const input={start:2.125,end:7.75,lowHz:157.25,highHz:907.5},v=viewportFromRanges(input),r=viewportRanges(v);
 for(const key of Object.keys(input))close(r[key],input[key]);
 const limits=viewportRanges(viewportFromRanges({start:0,end:.25,lowHz:15,highHz:16000}));
 assert.equal(limits.lowHz,15);assert.equal(limits.highHz,16000);
 for(const patch of [{start:-1},{end:2.126},{end:Infinity},{lowHz:0},{highHz:16001},{highHz:150},{highHz:158},{lowHz:NaN}])
   assert.throws(()=>viewportFromRanges({...input,...patch}));
});
test('fit all preserves origin and minimum width, fit selection includes complete held curves',()=>{
 const a=createNote({id:'a',start:1,duration:.25,pitch:hzToPitch(220)});
 const b=createEvent({id:'b',start:10,duration:2,amplitude:.14,pitchCurve:[{offsetSeconds:0,pitch:hzToPitch(440)},{offsetSeconds:1,pitch:hzToPitch(880)}]});
 const all=fitEvents([a,b],{all:true});assert.equal(all.start,0);close(all.span,13.2);
 const v=fitEvents([b]);assert.ok(v.start<10&&v.start>9&&v.start+v.span>12);
 assert.ok(v.low<hzToPitch(440)&&v.low+v.range>hzToPitch(880));
 assert.equal(fitEvents([],{all:true}).span,8);
 assert.equal(fitEvents([a],{all:true}).span,8);
});
test('fit at audible endpoints and short events remains within valid bounds',()=>{
 for(const hz of [15,16000]){
   const v=fitEvents([createNote({id:'a',start:0,duration:.001,pitch:hzToPitch(hz)})]);
   const r=viewportRanges(v);assert.equal(r.start,0);assert.ok(v.span>=.25&&v.range>=600);
   assert.ok(r.lowHz>=15&&r.highHz<=16000);assert.ok(r.lowHz<=hz&&r.highHz>=hz);
 }
});
