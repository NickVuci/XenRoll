// How the piano roll draws its guides: default colours and opacity, line styles, which of several guides
// on one line shows, and which levels are left out when the view is too dense for all of them. A choice
// saved in the project (`readGuides`, xencore/project) always wins. No DOM.
import {strongestRole} from 'xencore/project';
const freeze=Object.freeze;
const num=v=>{const [n,d='1']=String(v).split('/');return Number(n)/Number(d);};

// The first guide of each kind keeps the theme accent; later ones take a
// distinct colour so several guides read apart without any setup.
export const GUIDE_PALETTE=freeze(['#d9822b','#2aa876','#b04fc4','#c0392b','#7f8c2d','#1f9bb4','#8e6c3e','#d6458a']);
export const DEFAULT_OPACITY=freeze({rhythm:.7,tonal:.55});
/** Effective style for a guide at `index` among its kind (style fields win). */
export function effectiveStyle(style,index,kind){
 // Tunings start half-way round the palette so a second grid and a second
 // tuning never share a default colour.
 const offset=kind==='tonal'?GUIDE_PALETTE.length/2:0;
 return freeze({color:style?.color??(index>0?GUIDE_PALETTE[(index-1+offset)%GUIDE_PALETTE.length]:null),
  opacity:style?.opacity??null,line:style?.line??null,hidden:style?.hidden===true,defaultOpacity:DEFAULT_OPACITY[kind]});
}
/** SVG dash array for a chosen line style, in CSS pixels. */
export function dashFor(line){return line==='dashed'?'6 4':line==='dotted'?'1.5 3':line==='solid'?'none':null;}

// ---- Rhythm guides (B07-D18) -------------------------------------------------
/** Style for one merged guide: strongest role, first contributing grid. */
export function guideStyle(members,gridOrder){
 const role=strongestRole(members.map(m=>m.role)),ids=[...new Set(members.map(m=>m.gridId))];
 const gridIndex=Math.min(...ids.map(id=>Math.max(0,gridOrder.indexOf(id))));
 return {role,gridIndex,gridIds:ids,label:members.map(m=>m.gridId+' '+m.levelId).join(', ')};
}
/**
 * Candidate selections for dense views: the full selection, then repeatedly
 * without the finest remaining levels (smallest average step). The caller
 * draws the first that fits its guide budget. Snap and click use their own
 * selections and are never reduced.
 */
export function densityTiers(c,selection){
 const grids=new Map((c?.grids??[]).map(e=>[e.id,e.grid]));
 const fineness=pair=>{const g=grids.get(pair.gridId);if(!g)return Infinity;if(pair.levelId==='cycle')return num(g.period);const l=g.levels.find(x=>x.id===pair.levelId);return l?num(g.period)/l.steps.length:Infinity;};
 const values=[...new Set(selection.map(fineness))].sort((a,b)=>a-b);
 const tiers=[{selection,hidden:[]}];
 for(let i=0;i<values.length-1;i++){
  const cut=values[i];
  tiers.push({selection:selection.filter(p=>fineness(p)>cut),hidden:selection.filter(p=>fineness(p)<=cut)});
 }
 return tiers;
}
/**
 * A lower bound on the guides a selection draws over `beats` beats: the union
 * holds at least every guide of its densest single level. A tier whose bound
 * exceeds the budget cannot fit and is skipped without querying; tiers that
 * may fit are still decided by the exact query.
 */
export function minimumGuides(c,selection,beats){
 const grids=new Map((c?.grids??[]).map(e=>[e.id,e.grid]));let most=0;
 for(const p of selection){
  const g=grids.get(p.gridId);if(!g)continue;
  const count=p.levelId==='cycle'?1:g.levels.find(l=>l.id===p.levelId)?.steps.length??0;
  // Guaranteed for unequal steps too: any window holds every complete cycle it spans.
  most=Math.max(most,count*Math.floor(Math.max(0,beats)/num(g.period)));
 }
 return Math.max(0,Math.floor(most));
}
