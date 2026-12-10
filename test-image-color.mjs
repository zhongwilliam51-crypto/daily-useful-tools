import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./image-color.html',import.meta.url),'utf8');
const core=html.match(/<script id="image-color-core">([\s\S]*?)<\/script>/)[1],ui=html.match(/<script id="image-color-ui">([\s\S]*?)<\/script>/)[1];
const {colorFile:file,colorDimensions:dimensions,colorCoordinate:coordinate,colorPoint:point,colorValue:color}=runInNewContext(core+'\n({colorFile,colorDimensions,colorCoordinate,colorPoint,colorValue})');
test('accepts only supported image types and nonempty files within 10 MiB',()=>{
 for(const type of ['image/png','image/jpeg','image/webp']){file({type,size:1});file({type,size:10*1024*1024});}
 for(const f of [null,{type:'image/svg+xml',size:20},{type:'',size:10},{type:'image/png',size:0},{type:'image/png',size:10*1024*1024+1},{type:'image/png',size:1.5}])assert.throws(()=>file(f));
});
test('enforces each dimension and total pixel limits including exact boundaries',()=>{
 dimensions(1,1);dimensions(8000,2500);dimensions(5000,4000);
 for(const [w,h] of [[0,2],[2,0],[-1,2],[8001,1],[1,8001],[5000,4001],[1.5,2],[NaN,2]])assert.throws(()=>dimensions(w,h));
});
test('one-based coordinates reject decimals and out-of-bounds values',()=>{
 assert.equal(coordinate(' 0001 ',320),0);assert.equal(coordinate('320',320),319);
 for(const value of ['',0,321,'1.0','1e2','-1','00001','猫'])assert.throws(()=>coordinate(value,320));
});
test('CSS-scaled clicks map to intrinsic pixels and clamp the exact outside edges',()=>{
 const rect={left:10,top:20,width:160,height:100};assert.deepEqual({...point(90,70,rect,320,200)},{x:160,y:100});assert.deepEqual({...point(170,120,rect,320,200)},{x:319,y:199});assert.deepEqual({...point(0,0,rect,320,200)},{x:0,y:0});
 for(const invalid of [{...rect,width:0},{...rect,height:-1},{...rect,left:NaN}])assert.throws(()=>point(1,1,invalid,320,200));
});
test('500 scaled and translated pixel centers preserve their exact image coordinate',()=>{
 for(let i=1;i<=500;i++){const width=1+i%211,height=1+i%173,x=i*17%width,y=i*23%height,scale=.2+i%13/7,rect={left:i/3,top:-i/5,width:width*scale,height:height*scale};assert.deepEqual({...point(rect.left+(x+.5)*scale,rect.top+(y+.5)*scale,rect,width,height)},{x,y});}
});
test('opaque, semitransparent and fully transparent outputs preserve the correct alpha semantics',()=>{
 assert.equal(color([232,93,63,255]).hex,'#E85D3F');assert.equal(color([232,93,63,255]).rgb,'rgb(232, 93, 63)');
 const half=color([220,160,40,128]);assert.equal(half.hex,'#DCA02880');assert.equal(half.rgb,'rgba(220, 160, 40, 0.501961)');assert.match(half.opacity,/50.2%.*128\/255/);
 assert.equal(color([232,93,63,0]).hex,'#00000000');assert.equal(color([232,93,63,0]).rgb,'rgba(0, 0, 0, 0)');assert.match(color([1,2,3,0]).opacity,/完全透明/);
 for(const bad of [null,[],[1,2,3],[1,2,3,256],[1,2,3,-1],[1,2,3,1.5]])assert.throws(()=>color(bad));
});
test('500 byte tuples independently reconstruct from HEX and RGBA with bounded alpha rounding',()=>{
 for(let i=0;i<500;i++){const bytes=[i*43%256,i*97%256,i*19%256,1+i*11%255],r=color(bytes),hex=r.hex.slice(1);for(let j=0;j<3;j++)assert.equal(parseInt(hex.slice(2*j,2*j+2),16),bytes[j]);if(bytes[3]<255){assert.equal(parseInt(hex.slice(6,8),16),bytes[3]);assert.ok(Math.abs(Number(r.rgb.split(', ').at(-1).slice(0,-1))-bytes[3]/255)<=.0000005);}else assert.equal(hex.length,6);}
});
function harness(clipboard){
 const nodes=new Map(),images=[],revoked=[],events={},draws=[];let serial=0;const ctx={fillStyle:'',clearRect(){},fillRect(){},drawImage(image){draws.push(image);},getImageData(x,y){return {data:x>=160&&y>=100?[220,160,40,128]:x>=160?[40,123,98,255]:[232,93,63,255]};}};
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',disabled:false,hidden:false,textContent:'',files:[],width:1,height:1,style:{},listeners:{},addEventListener(t,fn){this.listeners[t]=fn;},focus(){this.focused=true;},select(){this.selected=true;},getContext(){return ctx;},getBoundingClientRect(){return {left:10,top:20,width:160,height:100};}});return nodes.get(id);};
 class Image{constructor(){this.naturalWidth=320;this.naturalHeight=200;images.push(this);}}
 const context={document:{getElementById:node},window:{addEventListener(t,fn){events[t]=fn;}},navigator:{clipboard},URL:{createObjectURL(){return 'blob:test-'+ ++serial;},revokeObjectURL(url){revoked.push(url);}},Image};
 runInNewContext(core+'\n'+ui,context);return {node,images,revoked,events,ctx,draws,load(f={type:'image/png',size:100}){node('file').files=[f];node('file').listeners.change();}};
}
test('example exposes opaque and semitransparent pixels through click and keyboard coordinates',()=>{
 const h=harness();h.node('example').listeners.click();assert.equal(h.node('image-box').hidden,false);assert.equal(h.node('hex').value,'#E85D3F');assert.equal(h.node('image-info').textContent,'320 × 200 像素');
 h.node('canvas').listeners.click({clientX:130,clientY:95});assert.equal(h.node('x').value,'241');assert.equal(h.node('y').value,'151');assert.equal(h.node('hex').value,'#DCA02880');
 h.node('x').value='161';h.node('y').value='1';h.node('pick').listeners.click();assert.equal(h.node('hex').value,'#287B62');
});
test('editing coordinates invalidates color and invalid coordinates do not expose older samples',()=>{
 const h=harness();h.node('example').listeners.click();h.node('x').listeners.input();assert.equal(h.node('hex').value,'');assert.equal(h.node('copy-hex').disabled,true);
 h.node('x').value='0';h.node('pick').listeners.click();assert.match(h.node('status').textContent,/失败/);assert.equal(h.node('rgb').value,'');
});
test('file decode draws only current images and releases all object URLs on success or replacement',()=>{
 const h=harness();h.load();const old=h.images[0];h.load();const current=h.images[1];assert.ok(h.revoked.includes('blob:test-1'));old.onload();assert.equal(h.draws.length,0);current.onload();assert.equal(h.draws.length,1);assert.equal(h.draws[0],current);assert.equal(h.node('hex').value,'#E85D3F');assert.deepEqual(h.revoked,['blob:test-1','blob:test-2']);
});
test('clear, example and page exit prevent pending image loads from returning',()=>{
 for(const action of ['clear','example','pagehide']){const h=harness();h.load();const pending=h.images[0];if(action==='pagehide')h.events.pagehide();else h.node(action).listeners.click();pending.onload();assert.equal(h.draws.length,0);assert.equal(h.revoked.length,1);if(action!=='example'){assert.equal(h.node('hex').value,'');assert.equal(h.node('image-box').hidden,true);assert.equal(h.node('pick').disabled,true);}}
});
test('unsupported files, decode errors, size failures and pixel read errors clear stale results',()=>{
 const h=harness();h.node('example').listeners.click();h.load({type:'image/svg+xml',size:1});assert.equal(h.images.length,0);assert.equal(h.node('hex').value,'');assert.match(h.node('status').textContent,/失败/);
 h.load();h.images[0].onerror();assert.match(h.node('status').textContent,/损坏/);assert.equal(h.revoked.length,1);
 h.load();h.images[1].naturalWidth=8001;h.images[1].onload();assert.equal(h.draws.length,0);assert.match(h.node('status').textContent,/尺寸超限/);assert.equal(h.revoked.length,2);
 h.node('example').listeners.click();h.ctx.getImageData=()=>{throw new Error('pixel unavailable');};h.node('pick').listeners.click();assert.equal(h.node('hex').value,'');assert.equal(h.node('copy-rgb').disabled,true);assert.match(h.node('status').textContent,/pixel unavailable/);
});
test('copy uses the selected format, falls back to selected text and isolates old completion',async()=>{
 let copied;const h=harness({async writeText(value){copied=value;}});h.node('example').listeners.click();await h.node('copy-rgb').listeners.click();assert.equal(copied,'rgb(232, 93, 63)');assert.equal(h.node('rgb').selected,true);assert.match(h.node('status').textContent,/已复制/);
 const fallback=harness();fallback.node('example').listeners.click();await fallback.node('copy-hex').listeners.click();assert.equal(fallback.node('hex').selected,true);assert.match(fallback.node('status').textContent,/手动复制/);
 for(const reject of [true,false]){let done;const h=harness({writeText(){return new Promise((ok,fail)=>done=reject?fail:ok);}});h.node('example').listeners.click();const pending=h.node('copy-hex').listeners.click();h.node('clear').listeners.click();done();await pending;assert.equal(h.node('status').textContent,'已清空图片和颜色。');}
});
test('standalone runtime has no network, storage, HTML rendering or external dependencies',()=>{
 assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=/i.test(html));assert.ok(!/innerHTML|localStorage|sessionStorage|\bfetch\b|XMLHttpRequest|console\./.test(core+ui));assert.ok(/id="hex" readonly/.test(html));
});
