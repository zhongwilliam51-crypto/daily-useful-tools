import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./image-cover.html',import.meta.url),'utf8'),core=html.match(/<script id="image-cover-core">([\s\S]*?)<\/script>/)[1],ui=html.match(/<script id="image-cover-ui">([\s\S]*?)<\/script>/)[1];
const {coverFile:file,coverSize:size,coverRect:rect,coverPoint:point,coverDrag:drag,coverPaint:paint}=runInNewContext(core+'\n({coverFile,coverSize,coverRect,coverPoint,coverDrag,coverPaint})');
test('file and decoded image boundaries reject unsupported, empty and oversized inputs',()=>{
 for(const type of ['image/png','image/jpeg','image/webp'])file({type,size:10*1024*1024});for(const f of [null,{type:'image/svg+xml',size:1},{type:'image/png',size:0},{type:'image/png',size:10*1024*1024+1}])assert.throws(()=>file(f));
 size(1,1);size(8000,2000);for(const [w,h] of [[0,1],[1,0],[8001,1],[4000,4001],[.5,2]])assert.throws(()=>size(w,h));
});
test('one-based selection coordinates remain inside the bitmap including exact right/bottom edges',()=>{
 assert.deepEqual({...rect({x:' 001 ',y:'1',width:'320',height:'200'},320,200)},{x:0,y:0,width:320,height:200});assert.deepEqual({...rect({x:'320',y:'200',width:'1',height:'1'},320,200)},{x:319,y:199,width:1,height:1});
 for(const raw of [{x:0,y:1,width:1,height:1},{x:1,y:1,width:321,height:1},{x:1,y:200,width:1,height:2},{x:1,y:1,width:'1.0',height:1},{x:1,y:1,width:'1e2',height:1},{x:1,y:1,width:'',height:1}])assert.throws(()=>rect(raw,320,200));
});
test('CSS pointer mapping clamps captured drags beyond the canvas and rejects zero-size displays',()=>{
 const r={left:10,top:20,width:160,height:100};assert.deepEqual({...point(90,70,r,320,200)},{x:160,y:100});assert.deepEqual({...point(-10,900,r,320,200)},{x:0,y:200});assert.throws(()=>point(1,1,{...r,width:0},320,200));assert.throws(()=>point(NaN,1,r,320,200));
});
test('reverse drags produce the same outward-rounded pixel rectangle; zero-area drags fail',()=>{
 const a={x:2.2,y:3.7},b={x:9.1,y:10.4};assert.deepEqual({...drag(a,b,20,20)},{x:2,y:3,width:8,height:8});assert.deepEqual({...drag(b,a,20,20)},{...drag(a,b,20,20)});assert.throws(()=>drag(a,{x:a.x,y:9},20,20));assert.throws(()=>drag(a,{x:9,y:a.y},20,20));
});
test('400 scaled drags cover the selected source edges without spilling past image bounds',()=>{
 for(let i=1;i<=400;i++){const w=10+i%113,h=10+i%89,r={left:7,top:9,width:w*.37,height:h*.37},x1=i%w,y1=i*3%h,x2=Math.min(w,x1+1+i%8),y2=Math.min(h,y1+1+i%7),a=point(7+x1*.37,9+y1*.37,r,w,h),b=point(7+x2*.37,9+y2*.37,r,w,h),box=drag(a,b,w,h);assert.ok(box.x<=x1+1e-9&&box.y<=y1+1e-9);assert.ok(box.x+box.width>=x2-1e-9&&box.y+box.height>=y2-1e-9);assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=w&&box.y+box.height<=h);}
});
test('applied rectangles are solid black and opaque; only their union changes source pixels',()=>{
 const source={naturalWidth:10,naturalHeight:8},rects=[{x:1,y:2,width:4,height:3},{x:3,y:1,width:2,height:6}],original=Array.from({length:80},(_,i)=>[20+i,80,120,i%2?128:255]);let pixels;
 const ctx={clearRect(){},drawImage(){pixels=original.map(p=>[...p]);},fillRect(x,y,w,h){assert.equal(this.fillStyle,'#000000');assert.equal(this.globalAlpha,1);for(let yy=y;yy<y+h;yy++)for(let xx=x;xx<x+w;xx++)pixels[yy*10+xx]=[0,0,0,255];}};paint(ctx,source,rects,null,1);
 for(let y=0;y<8;y++)for(let x=0;x<10;x++){const covered=rects.some(r=>x>=r.x&&x<r.x+r.width&&y>=r.y&&y<r.y+r.height);assert.deepEqual(pixels[y*10+x],covered?[0,0,0,255]:original[y*10+x]);}
});
function harness(){
 const nodes=new Map(),images=[],revoked=[],exports=[],events={},fills=[],strokes=[];let serial=0;
 const ctx={clearRect(){fills.length=strokes.length=0;},drawImage(){},fillRect(...args){fills.push(args);},save(){},restore(){},setLineDash(){},strokeRect(...args){strokes.push(args);}};
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',files:[],width:1,height:1,disabled:false,hidden:false,textContent:'',listeners:{},removeAttribute(k){delete this[k];},addEventListener(t,fn){this.listeners[t]=fn;},focus(){this.focused=true;},getContext(){return ctx;},getBoundingClientRect(){return {left:10,top:20,width:160,height:100};},setPointerCapture(id){this.capture=id;},toBlob(fn,type){exports.push({fn,type,strokes:strokes.length,fillRects:fills.map(r=>[...r])});}});return nodes.get(id);};
 class Image{constructor(){this.naturalWidth=320;this.naturalHeight=200;images.push(this);}}
 const context={document:{getElementById:node},window:{addEventListener(t,fn){events[t]=fn;}},URL:{createObjectURL(){return 'blob:test-'+ ++serial;},revokeObjectURL(u){revoked.push(u);}},Image};runInNewContext(core+'\n'+ui,context);
 return {node,images,revoked,exports,events,ctx,fills,strokes,load(f={type:'image/png',size:100}){node('file').files=[f];node('file').listeners.change();},ready(){this.load();images.at(-1).onload();},select(raw={x:'11',y:'21',width:'40',height:'30'}){for(const [k,v] of Object.entries(raw))node(k).value=v;node('width').listeners.input();},complete(index=exports.length-1,blob={size:100}){exports[index].fn(blob);}};
}
test('manual selection is outlined but never exported until applied; exported frame has no selection outline',()=>{
 const h=harness();h.ready();assert.equal(h.exports.length,0);h.select();assert.equal(h.strokes.length,1);assert.equal(h.node('download').hidden,true);h.node('apply').listeners.click();assert.equal(h.exports.length,1);assert.equal(h.exports[0].strokes,0);assert.deepEqual(h.exports[0].fillRects,[[10,20,40,30]]);assert.equal(h.exports[0].type,'image/png');h.complete();assert.equal(h.node('download').hidden,false);
});
test('pointer capture and reverse drag update one-based fields and require explicit application',()=>{
 const h=harness();h.ready();const evt=(x,y)=>({pointerId:7,button:0,isPrimary:true,clientX:x,clientY:y,preventDefault(){}});h.node('canvas').listeners.pointerdown(evt(80,70));assert.equal(h.node('canvas').capture,7);h.node('canvas').listeners.pointermove(evt(30,30));h.node('canvas').listeners.pointerup(evt(30,30));assert.equal(h.node('x').value,'41');assert.equal(h.node('y').value,'21');assert.equal(h.node('width').value,'100');assert.equal(h.node('height').value,'80');assert.equal(h.exports.length,0);h.node('apply').listeners.click();assert.deepEqual(h.exports[0].fillRects,[[40,20,100,80]]);
});
test('editing invalid coordinates revokes downloads; cancel restores only already applied masks',()=>{
 const h=harness();h.ready();h.select();h.node('apply').listeners.click();h.complete();const old=h.node('download').href;h.select({x:'320',y:'200',width:'2',height:'2'});assert.ok(h.revoked.includes(old));assert.equal(h.node('download').hidden,true);assert.match(h.node('status').textContent,/超出范围/);h.node('cancel').listeners.click();assert.equal(h.exports.at(-1).strokes,0);assert.deepEqual(h.exports.at(-1).fillRects,[[10,20,40,30]]);h.complete();assert.equal(h.node('download').hidden,false);
});
test('undo reconstructs from original, and the 20-region limit prevents extra masks',()=>{
 const h=harness();h.ready();for(let i=0;i<20;i++){h.select();h.node('apply').listeners.click();}assert.equal(h.node('apply').disabled,true);h.select();h.node('apply').listeners.click();assert.match(h.node('status').textContent,/最多/);assert.equal(h.fills.length,20);h.node('undo').listeners.click();assert.equal(h.fills.length,19);assert.equal(h.node('apply').disabled,false);
 for(let i=0;i<19;i++)h.node('undo').listeners.click();assert.equal(h.fills.length,0);assert.equal(h.node('download').hidden,true);assert.equal(h.node('undo').disabled,true);
});
test('stale PNG callbacks cannot revive a download after selection, newer export or clear',()=>{
 const h=harness();h.ready();h.select();h.node('apply').listeners.click();h.select();h.complete(0);assert.equal(h.node('download').hidden,true);h.node('apply').listeners.click();h.complete(1);assert.equal(h.node('download').hidden,false);h.node('cancel').listeners.click();h.node('clear').listeners.click();h.complete(2);assert.equal(h.node('download').hidden,true);assert.equal(h.node('preview-box').hidden,true);
});
test('old image loads are isolated on file switch and page exit, with URL cleanup',()=>{
 const h=harness();h.load();h.load();h.images[0].onload();assert.equal(h.node('preview-box').hidden,true);h.images[1].onload();assert.equal(h.node('preview-box').hidden,false);assert.deepEqual(h.revoked,['blob:test-1','blob:test-2']);h.load();h.events.pagehide();h.images[2].onload();assert.equal(h.node('preview-box').hidden,true);assert.equal(h.node('apply').disabled,true);assert.equal(h.revoked.length,3);
});
test('invalid files, decode and drawing failures report errors without retaining stale images',()=>{
 const h=harness();h.ready();h.load({type:'image/svg+xml',size:1});assert.equal(h.node('preview-box').hidden,true);assert.match(h.node('status').textContent,/读取失败/);h.load();h.images[1].naturalWidth=8001;h.images[1].onload();assert.match(h.node('status').textContent,/最多/);h.load();h.images[2].onerror();assert.match(h.node('status').textContent,/无法解码/);
 h.ready();h.ctx.drawImage=()=>{throw new Error('drawing failed');};h.select();assert.match(h.node('status').textContent,/预览失败/);assert.equal(h.node('preview-box').hidden,true);
});
test('failed PNG encoding keeps applied preview available for a deliberate retry',()=>{
 const h=harness();h.ready();h.select();h.node('apply').listeners.click();h.complete(0,null);assert.equal(h.node('download').hidden,true);assert.equal(h.node('preview-box').hidden,false);assert.match(h.node('status').textContent,/导出失败/);h.node('cancel').listeners.click();h.complete();assert.equal(h.node('download').hidden,false);
});
test('page is standalone with explicit static download and no requests, history or HTML injection',()=>{
 assert.ok(html.includes('download="covered-image.png"'));assert.ok(html.includes('touch-action:none'));assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=/i.test(html));assert.ok(!/innerHTML|localStorage|sessionStorage|\bfetch\b|XMLHttpRequest|console\.|\.click\(/.test(core+ui));
});
