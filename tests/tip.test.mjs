import test from 'node:test';
import assert from 'node:assert/strict';
import {tooltipPosition} from '../src/tip.mjs';
const v={width:320,height:240},s={width:100,height:40};
test('pointer tooltip sits away from pointer and flips at viewport edges',()=>{
 assert.deepEqual(tooltipPosition({x:30,y:40},s,v),{x:42,y:52});
 assert.deepEqual(tooltipPosition({x:310,y:230},s,v),{x:198,y:178});
});
test('control tooltip uses element bounds and clamps on narrow screens',()=>{
 assert.deepEqual(tooltipPosition({left:290,right:310,top:200,bottom:225},s,v),{x:178,y:148});
 assert.deepEqual(tooltipPosition({x:5,y:5},{width:500,height:500},v),{x:8,y:8});
});
