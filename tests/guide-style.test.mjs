// How guides are drawn: display defaults, and which levels are dropped when they are too dense to see.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as r from 'xencore/rhythm';
import {presetGrid} from 'xencore/project';
import {GUIDE_PALETTE,dashFor,densityTiers,effectiveStyle,guideStyle,minimumGuides} from '../src/guide-style.mjs';

test('display defaults: first guide keeps the accent, later ones get distinct colours',()=>{
 assert.equal(effectiveStyle(null,0,'rhythm').color,null);
 assert.equal(effectiveStyle(null,1,'rhythm').color,GUIDE_PALETTE[0]);assert.notEqual(effectiveStyle(null,1,'tonal').color,GUIDE_PALETTE[0],'a second tuning and a second grid differ');
 assert.notEqual(effectiveStyle(null,2,'tonal').color,effectiveStyle(null,1,'tonal').color);
 assert.equal(effectiveStyle({color:'#111111'},3,'rhythm').color,'#111111');
 assert.equal(dashFor('solid'),'none');assert.equal(dashFor(undefined),null);
});

test('R-023 dense guides drop the finest selected levels first; style follows role and grid order',()=>{
 const c=r.createReferenceCollection([{id:'main',grid:presetGrid('4/4','2')},{id:'poly3',grid:r.createReferenceGrid({period:4,levels:[r.equalReferenceLevel(4,3)]})}]);
 const all=[{gridId:'main',levelId:'cycle'},{gridId:'main',levelId:'pulse'},{gridId:'main',levelId:'subdivision'},{gridId:'poly3',levelId:'pulse'}];
 const tiers=densityTiers(c,all);
 assert.deepEqual(tiers.map(t=>t.selection.map(p=>p.gridId+':'+p.levelId)),[
  ['main:cycle','main:pulse','main:subdivision','poly3:pulse'],['main:cycle','main:pulse','poly3:pulse'],['main:cycle','poly3:pulse'],['main:cycle']]);
 assert.deepEqual(tiers[1].hidden,[{gridId:'main',levelId:'subdivision'}]);
 assert.deepEqual(guideStyle([{gridId:'poly3',levelId:'pulse',role:'pulse'},{gridId:'main',levelId:'cycle',role:'cycle'}],['main','poly3']),{role:'cycle',gridIndex:0,gridIds:['poly3','main'],label:'poly3 pulse, main cycle'});
 assert.equal(guideStyle([{gridId:'poly3',levelId:'pulse',role:'pulse'}],['main','poly3']).gridIndex,1);
 // A closed window of k complete periods holds every step boundary at least k times (PR #23 review: this replaced
 // the average-density bound, which overshot for unequal steps): 25 cycles × 8 subdivisions, and 25 cycle starts.
 assert.equal(minimumGuides(c,all,100),200);assert.equal(minimumGuides(c,tiers[3].selection,100),25);
 const map=r.createConstantTempoMap(120);
 for(const t of tiers)if(minimumGuides(c,t.selection,100)>64)assert.throws(()=>r.projectCollectionGuides(c,map,0,50,{maxGuides:64,selection:t.selection}),/limit/,'a skipped tier never fits');
});

test('the lower bound never exceeds what an unequal grid really shows',()=>{
 // 255 steps of 1/1024 and one of 3841/1024 over 4 beats: [1, 9.04] holds exactly 512 guides
 // (all 256 boundaries of the cycles starting at 4 and 8; none of the cycle at 0).
 const unequal=r.createReferenceGrid({period:4,levels:[{id:'dense',role:'pulse',parentId:'cycle',steps:[...Array(255).fill('1/1024'),'3841/1024']}]});
 const c=r.createReferenceCollection([{id:'unequal',grid:unequal}]),selection=[{gridId:'unequal',levelId:'dense'}];
 assert.equal(minimumGuides(c,selection,8.04),512);
 assert.equal(r.projectCollectionGuides(c,r.createConstantTempoMap(60),1,9.04,{selection,maxGuides:512}).length,512,'a tier exactly at budget is queried and retained');
});
