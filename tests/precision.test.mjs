import test from 'node:test';
import assert from 'node:assert/strict';
import {hzToPitch,pitchToHz} from 'xencore';
import {createEvent,createNote} from 'xencore/music';
import {resizeFromLeft,numericalEdit,anchoredView,segmentDistance} from '../src/precision.mjs';
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
const e=createEvent({id:'a',start:2,duration:2,amplitude:.14,pitchCurve:[
 {offsetSeconds:0,pitch:hzToPitch(220)},{offsetSeconds:1,pitch:hzToPitch(440)}]});
test('left resize anchors the end, stretches contour and clamps start',()=>{
 const r=resizeFromLeft(e,1);assert.equal(r.start,1);assert.equal(r.duration,3);
 assert.equal(r.pitchCurve[1].offsetSeconds,1.5);assert.equal(r.pitchCurve[1].pitch,e.pitchCurve[1].pitch);
 assert.equal(resizeFromLeft(e,-1).start,0);assert.equal(resizeFromLeft(e,2),e);
 close(resizeFromLeft(e,10).duration,.025);
});
test('numerical editing preserves contour intervals, respects boundaries and retains exact unchanged pitch',()=>{
 const r=numericalEdit(e,{start:.123456,duration:3.25,frequencyHz:317.25,gain:.2});
 assert.equal(r.start,.123456);assert.equal(r.duration,3.25);assert.equal(r.amplitude,.2);
 close(pitchToHz(r.pitchCurve[0].pitch),317.25);close(pitchToHz(r.pitchCurve[1].pitch),634.5);
 close(r.pitchCurve[1].offsetSeconds,1.625);
 const same=numericalEdit(e,{start:e.start,duration:e.duration,frequencyHz:pitchToHz(e.pitchCurve[0].pitch),gain:e.amplitude});
 assert.deepEqual(same,e);
 for(const patch of [{frequencyHz:10000},{gain:2},{start:-1},{duration:0},{frequencyHz:NaN}])
   assert.throws(()=>numericalEdit(e,{start:2,duration:2,frequencyHz:220,gain:.14,...patch}));
 const n=createNote({id:'b',start:0,duration:1,pitch:hzToPitch(16000)});
 assert.deepEqual(numericalEdit(n,{start:0,duration:1,frequencyHz:16000,gain:.14}),n);
});
test('anchored zoom and pan retain the coordinate under pointer',()=>{
 const v={start:3,span:8,low:9000,range:2400};
 const n=anchoredView(v,{timeFraction:.3,pitchFraction:.7,span:4,range:600,nextTimeFraction:.4,nextPitchFraction:.2});
 close(v.start+.3*v.span,n.start+.4*n.span);close(v.low+.7*v.range,n.low+.2*n.range);
});
test('selection uses nearest segment in screen coordinates',()=>{
 close(segmentDistance(2,3,0,0,4,0),3);
 close(segmentDistance(5,0,0,0,4,0),1);close(segmentDistance(3,4,0,0,0,0),5);
});
