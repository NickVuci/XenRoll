import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as m from 'xencore';
import * as music from 'xencore/music';
import * as r from 'xencore/rhythm';
import {createPitchDocument,encodePitchDocument,decodePitchDocument,createPitchWorkstationSession,proposeTonalContext} from 'xencore/project';
import {drawCommand,moveCommand,resizeCommand,inspectorCommand} from '../src/commands.mjs';
import {groupBounds} from '../src/selection.mjs';
const cents=f=>1200*Math.log2(f),near=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<=e,a+' != '+b);
const ratio=(n,d=1n)=>m.normalizeIntervalValue(m.makeRationalExpr(m.BigRational.from(n,d)));
const ctx=m.createPitchIdentityContext([{id:'r',hz:240}],m.createPitchReferenceCollection(),[]);
const tempo=r.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:4,bpm:120,interpolation:'step'}]});
const grid=r.createReferenceCollection([{id:'main',grid:r.createReferenceGrid({period:2,levels:[{id:'pulse',role:'pulse',steps:['1/3','2/3','1/3','2/3']}]})}]);
const t=b=>4*Math.log1p(b/4);
function fixture(){
 const bound=music.reconstructPitchContour({anchor:'beats',id:'bound',startBeat:'1/3',durationBeats:'2/1',amplitude:.2,pitchAnchor:m.intervalPitchIdentity('r',ratio(3n,2n)),knotIndex:1,displacementCents:12.5,offsets:[{offsetBeats:'0/1',cents:-300},{offsetBeats:'1/1',cents:0},{offsetBeats:'3/2',cents:150}]},ctx);
 const beat=music.createBeatEvent({anchor:'beats',id:'beat',startBeat:'2/3',durationBeats:'1/3',amplitude:.2,pitchCurve:[{offsetBeats:'0/1',pitch:cents(220)}]});
 const free=music.createSecondsEvent({id:'free',start:3,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:cents(330)}]});
 return createPitchDocument({project:music.createPitchContourProject({context:ctx,tempoMap:tempo,events:[bound,beat,free]}),rhythm:grid});
}
function commit(h,op){const p=h.prepare(op);assert.equal(h.commit(p),true);assert.equal(h.snapshot().realized,p.realized);return p;}
test('native canvas bridge snaps same-anchor mixed pitch identities without changing offsets or free events',()=>{
 const d=fixture(),h=createPitchWorkstationSession(d),orig=h.snapshot().realized.events.slice(0,2),bounds=groupBounds(orig);
 const op=moveCommand(d,orig,orig[0].pitchCurve[0].pitch,bounds,t(1)-bounds.start,25,{snap:true});
 const p=commit(h,op),[a,b,c]=p.document.project.events;
 assert.equal(a.startBeat,'1/1');assert.equal(b.startBeat,'4/3');assert.deepEqual(a.offsets,d.project.events[0].offsets);
 assert.equal(a.pitchAnchor,d.project.events[0].pitchAnchor);assert.equal(a.displacementCents,37.5);assert.equal(c,d.project.events[2]);
 near(b.pitchCurve[0].pitch,d.project.events[1].pitchCurve[0].pitch+25);
 const projected=p.realized.events[0];
 near(projected.start,t(1));near(projected.duration,t(3)-t(1));
 for(let j=0;j<=1000;j++){const s=projected.duration*j/1000,beat=4*Math.expm1((s+t(1))/4)-1;
  near(music.pitchAt(projected,s),cents(360)+37.5-300+300*Math.min(beat,1.5),.100001);}
 const mixed=[p.realized.events[0],p.realized.events[2]];
 assert.throws(()=>moveCommand(p.document,mixed,mixed[0].pitchCurve[0].pitch,groupBounds(mixed),1,0),/same temporal-anchor/);
 assert.throws(()=>moveCommand(p.document,mixed,mixed[0].pitchCurve[0].pitch,groupBounds(mixed),0,50000),/contour bounds/);
});
test('exact guide resize, unchanged numerical inspector and bound identity preservation',()=>{
 const d=fixture(),h=createPitchWorkstationSession(d),old=h.snapshot().realized.events[0];
 const no=h.prepare(resizeCommand(d,old,'right',old,{snap:false}));assert.equal(h.commit(no),false);
 const start=t(0),preview={...old,start,duration:old.start+old.duration-start},guideBeats=new Map([[start,'0/1']]);
 const p=commit(h,resizeCommand(d,old,'left',preview,{snap:true,guideBeats}));
 const e=p.document.project.events[0];assert.equal(e.startBeat,'0/1');assert.equal(e.durationBeats,'7/3');assert.equal(e.offsets[1].offsetBeats,'7/6');assert.equal(e.offsets[2].offsetBeats,'7/4');
 const r=p.realized.events[0],fields={start:r.start,duration:r.duration,frequencyHz:m.pitchToHz(r.pitchCurve[0].pitch),gain:r.amplitude};
 const same=h.prepare(inspectorCommand(p.document,r,fields,{snap:false}));assert.equal(h.commit(same),false);
 const g=commit(h,inspectorCommand(p.document,r,{...fields,gain:.5},{snap:false}));
 assert.equal(g.document.project.events[0].pitchAnchor,e.pitchAnchor);assert.deepEqual(g.document.project.events[0].offsets,e.offsets);assert.equal(g.document.project.events[0].startBeat,e.startBeat);assert.equal(g.document.project.events[0].durationBeats,e.durationBeats);
});
test('new drawn curve exact endpoints; saved project round-trips losslessly',()=>{
 const d=fixture(),h=createPitchWorkstationSession(d),start=t(1/3),end=t(1);
 const draft=music.createEvent({id:'new',start,duration:end-start,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:cents(220)},{offsetSeconds:end-start,pitch:cents(330)}]});
 const p=commit(h,drawCommand(d,draft,'beats',{snap:true,guideBeats:new Map([[start,'1/3'],[end,'1/1']])}));
 const e=p.document.project.events.at(-1);assert.equal(e.startBeat,'1/3');assert.equal(e.durationBeats,'2/3');assert.equal(music.isPitchAnchoredContour(e),false);
 assert.equal(e.pitchCurve.at(-1).offsetBeats,'2/3');
 const saved=h.beginSave();assert.equal(JSON.parse(saved.text).format,'xen-workstation-project-v1');
 assert.equal(encodePitchDocument(decodePitchDocument(saved.text)),saved.text);
 assert.equal(h.completeSave(saved,{success:true}),true);assert.equal(h.snapshot().dirty,false);
});
test('representative native gesture planning benchmark, 200 events / 2000 knots',()=>{
 const d=fixture(),events=Array.from({length:200},(_,i)=>music.createSecondsEvent({id:'n'+i,start:i*.1,duration:1,amplitude:.1,pitchCurve:Array.from({length:10},(_,j)=>({offsetSeconds:j/10,pitch:cents(330)+j}))}));
 const h=createPitchWorkstationSession(createPitchDocument({project:music.createPitchContourProject({events})}));
 const times=[];for(let i=0;i<45;i++){
  const originals=h.snapshot().realized.events.slice(0,20),b=groupBounds(originals),start=performance.now();
  const p=h.prepare(moveCommand(h.snapshot().value,originals,originals[0].pitchCurve[0].pitch,b,.1,i*.5));
  if(i>=5)times.push(performance.now()-start);h.cancel(p);
 }
 times.sort((a,b)=>a-b);console.log('CANVAS_HOST_CAPACITY '+JSON.stringify({events:200,knots:2000,selection:20,samples:times.length,p50Ms:times[19],p95Ms:times[37],node:process.version}));
});

test('bound movement does not silently clamp time',()=>{
 const d=fixture(),h=createPitchWorkstationSession(d),e=h.snapshot().realized.events[0];
 assert.throws(()=>moveCommand(d,[e],e.pitchCurve[0].pitch,groupBounds([e]),-2,0),/canvas origin/);
});

test('partial inspector edits never inverse-project untouched coordinates or recreate symbolic pitch',()=>{
 const d=fixture(),h=createPitchWorkstationSession(d),e=d.project.events[0],old=h.snapshot().realized.events[0];
 const g=inspectorCommand(d,old,{gain:.35},{snap:false});
 assert.deepEqual(g,{kind:'set-event',id:'bound',amplitude:.35});
 const p=commit(h,g),native=p.document.project.events[0];
 assert.equal(native.startBeat,e.startBeat);assert.equal(native.durationBeats,e.durationBeats);
 assert.equal(native.displacementCents,e.displacementCents);assert.equal(native.knotIndex,e.knotIndex);
 assert.deepEqual(native.offsets,e.offsets);assert.equal(native.pitchAnchor,e.pitchAnchor);
 const same=h.prepare(inspectorCommand(p.document,p.realized.events[0],{},{snap:false}));assert.equal(h.commit(same),false);
 const changed=inspectorCommand(p.document,p.realized.events[0],{start:t(1)},{snap:true,guideBeats:new Map([[t(1),'1/1']])});
 assert.deepEqual(changed,{kind:'set-event',id:'bound',start:'1/1'});
 const moved=commit(h,changed).document.project.events[0];assert.equal(moved.durationBeats,e.durationBeats);assert.deepEqual(moved.offsets,e.offsets);
});
test('tonal canvas group translation is numerical, keeps absolute identity and horizontal no-op, finite bounds reject',()=>{
 const root=proposeTonalContext(null,{kind:'add-root',rootId:'R',hz:240}).context;
 const c=proposeTonalContext(root,{kind:'create',spec:{referenceId:'finite',kind:'ratios',newRoot:false,rootId:'R',period:'',members:'a 1/1\nb 5/4',mode:'',transpose:'1/1'}}).context;
 const free=music.createSecondsEvent({id:'free',start:1,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:cents(290)},{offsetSeconds:.5,pitch:cents(290)+60}]});
 const doc=createPitchDocument({project:music.createPitchContourProject({context:c,events:[free]})}),h=createPitchWorkstationSession(doc);
 h.configure({snapSource:'tonal',pitchTargets:'all',pitchVisible:'none'});
 const orig=h.snapshot().realized.events,anchor=orig[0].pitchCurve[0].pitch,bounds=groupBounds(orig);
 const opts={pitchSource:'tonal',pitchSnap:(p,min,max)=>h.snap(p,min,max).pitch};
 const horizontal=h.prepare(moveCommand(doc,orig,anchor,bounds,.25,0,{...opts,vertical:false}));
 assert.equal(horizontal.realized.events[0].pitchCurve[0].pitch,anchor);
 const vertical=h.prepare(moveCommand(doc,orig,anchor,bounds,0,35,{...opts,horizontal:false}));
 near(vertical.realized.events[0].pitchCurve[0].pitch,cents(300));near(vertical.realized.events[0].pitchCurve[1].pitch,cents(300)+60);
 assert.equal(music.isPitchAnchoredContour(vertical.document.project.events[0]),false);
 assert.equal(h.commit(vertical),true);
 h.configure({pitchTargets:'none'});assert.throws(()=>moveCommand(doc,orig,anchor,bounds,0,35,opts),/eligible/);
});
