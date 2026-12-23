// The overview bars: one for the whole timeline, one for the whole pitch range, each with a window over the
// part on screen that can be dragged, resized, or moved with the keys.
import {MIN_TIME_SPAN,MIN_PITCH_RANGE} from './viewport.mjs';
import {MIN_PITCH,MAX_PITCH} from 'xencore/project';
import {hz} from './camera.mjs';
import {clamp,fmt} from './dom.mjs';
// No hidden padding. Retain the existing timeline extent across view changes.
// Explicit fitting may reset the retained extent; a drag freezes its domain.
export function navigatorDomain(view,duration,axis,position=0,retainedEnd=0){
 if(axis==='pitch')return {min:MIN_PITCH,max:MAX_PITCH,minSpan:MIN_PITCH_RANGE};
 return {min:0,max:Math.max(8,duration,view.start+view.span,position,retainedEnd),minSpan:MIN_TIME_SPAN};
}
export function navigatorInterval(view,axis){
 return axis==='pitch'?{low:view.low,high:view.low+view.range}:{low:view.start,high:view.start+view.span};
}
export function dragInterval(interval,domain,part,delta){
 const {min,max,minSpan}=domain,{low,high}=interval;
 if(!Number.isFinite(delta)||!['body','low','high'].includes(part))throw new RangeError('Invalid navigator drag');
 if(part==='body'){
  const shift=clamp(delta,min-low,max-high);
  return {low:low+shift,high:high+shift};
 }
 if(part==='low')return {low:clamp(low+delta,min,high-minSpan),high};
 return {low,high:clamp(high+delta,low+minSpan,max)};
}
export function intervalView(view,axis,interval){
 const {low,high}=interval;
 return axis==='pitch'?{...view,low,range:high-low}:{...view,start:low,span:high-low};
}
export function intervalFractions(interval,domain){
 const span=domain.max-domain.min;
 return {low:clamp((interval.low-domain.min)/span,0,1),high:clamp((interval.high-domain.min)/span,0,1)};
}

const PARTS={
  time:[['body','Visible time start'],['low','Resize time start'],['high','Resize time end']],
  pitch:[['body','Visible pitch low'],['high','Resize high pitch'],['low','Resize low pitch']],
};
function build(track,axis){
  track.classList.add('xenroll-navigator',axis==='time'?'horizontal':'vertical');
  const span=(parent,className)=>{const el=document.createElement('span');el.className=className;parent.append(el);return el;};
  const window=document.createElement('div');
  window.className='navigator-window';
  track.replaceChildren(window);
  PARTS[axis].forEach(([part,label],i)=>{
    const el=span(window,i?'navigator-grip '+(i===1?'start':'end'):'navigator-body');
    el.dataset.navPart=part;el.tabIndex=0;el.setAttribute('role','slider');el.setAttribute('aria-label',label);
  });
  const marker=span(track,'navigator-marker');
  marker.setAttribute('aria-hidden','true');
  return {track,window,marker};
}

/** `tracks` has the page elements to use, `time` and `pitch`; `end()` is where the page wants the timeline to end. */
export function createNavigators(core,{end=()=>0,...tracks}){
  const {camera}=core,bars=Object.entries(tracks).filter(([,track])=>track).map(([axis,track])=>({axis,...build(track,axis)}));
  const time=bars.find(bar=>bar.axis==='time');
  let drag=null,extent=8;

  function domain(axis){
    if(axis==='time'&&drag?.axis==='time')return drag.domain;
    const whole=navigatorDomain(camera.view,Math.max(core.length(),end()),axis,core.playhead,extent);
    if(axis==='time')extent=whole.max;
    return whole;
  }
  function draw(){
    for(const {axis,track,window} of bars){
      const whole=domain(axis),interval=navigatorInterval(camera.view,axis),f=intervalFractions(interval,whole);
      if(axis==='time'){
        window.style.left=f.low*100+'%';window.style.width=(f.high-f.low)*100+'%';
        track.dataset.extent=String(whole.max);
        core.emit('timeline',{end:whole.max,whole:interval.low===0&&Math.abs(interval.high-whole.max)<=Math.max(1e-10,whole.max*1e-12)});
      }else{window.style.top=(1-f.high)*100+'%';window.style.height=(f.high-f.low)*100+'%';}
      for(const control of track.querySelectorAll('[data-nav-part]')){
        const part=control.dataset.navPart,value=part==='high'?interval.high:interval.low;
        const min=part==='high'?interval.low+whole.minSpan:whole.min;
        const max=part==='low'?interval.high-whole.minSpan:part==='body'?whole.max-(interval.high-interval.low):whole.max;
        control.setAttribute('aria-valuemin',String(Math.min(value,min)));control.setAttribute('aria-valuemax',String(Math.max(value,max)));
        control.setAttribute('aria-valuenow',String(value));control.setAttribute('aria-valuetext',axis==='pitch'?fmt(hz(value))+' Hz':fmt(value)+' s');
        control.setAttribute('aria-orientation',axis==='time'?'horizontal':'vertical');
      }
    }
    mark();
  }
  /** Show the playhead. Beyond the end of the bar, the bar grows. */
  function mark(){
    if(!time)return;
    const {max}=domain('time');
    if(Number(time.track.dataset.extent)!==max){draw();return;}
    time.marker.style.left=clamp(core.playhead/max,0,1)*100+'%';
  }
  const along=(e,axis,box)=>axis==='time'?(e.clientX-box.left)/box.width:(box.bottom-e.clientY)/box.height;
  const show=(from,axis,interval)=>core.setView(intervalView(from,axis,interval),{keep:true,explicit:true});
  /** Let go of the bar. `revert` puts the view back where it was. */
  function stop({revert=false}={}){
    if(!drag)return;
    const g=drag;drag=null;
    if(g.track.hasPointerCapture(g.pointer))g.track.releasePointerCapture(g.pointer);
    if(revert)core.setView(g.view,{keep:true,explicit:true});
    else draw();
  }
  for(const {axis,track} of bars){
    const listen=(type,handler)=>track.addEventListener(type,handler,{signal:core.signal});
    const move=(g,e)=>show(g.view,axis,dragInterval(g.interval,g.domain,g.part,(along(e,axis,g.box)-g.at)*(g.domain.max-g.domain.min)));
    listen('pointerdown',e=>{
      if(e.button!==0||drag)return;
      e.preventDefault();core.cancel();
      const control=e.target.closest('[data-nav-part]');control?.focus({preventScroll:true});
      const box=track.getBoundingClientRect(),whole=domain(axis),interval=navigatorInterval(camera.view,axis),at=along(e,axis,box);
      drag={axis,track,part:control?.dataset.navPart??'body',domain:whole,interval,view:{...camera.view},box,at,pointer:e.pointerId};
      track.setPointerCapture(e.pointerId);
      if(!control){   // outside the window: centre it there
        drag.interval=dragInterval(interval,whole,'body',whole.min+at*(whole.max-whole.min)-(interval.low+interval.high)/2);
        show(camera.view,axis,drag.interval);
      }
    });
    listen('pointermove',e=>{if(drag?.pointer===e.pointerId&&drag.axis===axis)move(drag,e);});
    listen('pointerup',e=>{if(drag?.pointer===e.pointerId){move(drag,e);stop();}});
    for(const name of ['pointercancel','lostpointercapture'])listen(name,e=>{if(drag?.pointer===e.pointerId)stop({revert:true});});
    listen('keydown',e=>{
      const part=e.target.dataset.navPart;
      if(!part||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      const interval=navigatorInterval(camera.view,axis),sign=['ArrowRight','ArrowUp','PageUp'].includes(e.key)?1:-1;
      const delta=sign*(interval.high-interval.low)*(e.key.startsWith('Page')?.5:.1);
      core.setView(intervalView(camera.view,axis,dragInterval(interval,domain(axis),part,delta)),{explicit:true});
    });
  }
  return {draw,mark,stop,dragging:()=>!!drag,/** Forget how long the timeline was. */ shrink(){extent=0;},
    remove(){for(const {track} of bars){track.replaceChildren();track.classList.remove('xenroll-navigator','horizontal','vertical');}}};
}
