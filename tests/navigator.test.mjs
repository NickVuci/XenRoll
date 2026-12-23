import test from 'node:test';
import assert from 'node:assert/strict';
import {navigatorDomain,navigatorInterval,dragInterval,intervalView,intervalFractions} from '../src/navigator.mjs';
const v={start:2,span:4,low:9000,range:1200};
test('time navigator domain grows with content, view and position',()=>{
 const a=navigatorDomain(v,3,'time'),b=navigatorDomain(v,1000,'time'),c=navigatorDomain({...v,start:500},0,'time',900);
 assert.equal(a.max,8);assert.equal(b.max,1000);assert.equal(c.max,900);
 assert.equal(navigatorDomain(v,3,'time',0,120).max,120);
 const fitted={...v,start:0,span:1000};
 assert.deepEqual(intervalFractions(navigatorInterval(fitted,'time'),navigatorDomain(fitted,1000,'time')),{low:0,high:1});
 const zoomed={...fitted,span:100};assert.deepEqual(intervalFractions(navigatorInterval(zoomed,'time'),navigatorDomain(zoomed,1000,'time',0,1000)),{low:0,high:.1});
 assert.equal(a.minSpan,.25);
});
test('body and endpoints clamp without altering unrelated axis',()=>{
 const d={min:0,max:20,minSpan:.25},i={low:2,high:6};
 assert.deepEqual(dragInterval(i,d,'body',-10),{low:0,high:4});
 assert.deepEqual(dragInterval(i,d,'body',30),{low:16,high:20});
 assert.deepEqual(dragInterval(i,d,'low',20),{low:5.75,high:6});
 assert.deepEqual(dragInterval(i,d,'high',-20),{low:2,high:2.25});
 assert.deepEqual(intervalView(v,'time',dragInterval(i,d,'body',3)),{...v,start:5,span:4});
 assert.deepEqual(intervalFractions(i,d),{low:.1,high:.3});
});
test('pitch navigator uses log pitch and preserves ratios during movement',()=>{
 const d=navigatorDomain(v,0,'pitch'),i=navigatorInterval(v,'pitch');
 const w=intervalView(v,'pitch',dragInterval(i,d,'body',300));
 assert.equal(w.range,v.range);assert.equal(w.low,v.low+300);assert.equal(w.start,v.start);
 assert.equal(d.minSpan,120);
 assert.throws(()=>dragInterval(i,d,'body',NaN));
});
