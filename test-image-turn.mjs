import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./image-turn.html',import.meta.url),'utf8'),core=html.match(/<script id="image-turn-core">([\s\S]*?)<\/script>/)[1],ui=html.match(/<script id="image-turn-ui">([\s\S]*?)<\/script>/)[1];
const {turnFile:file,turnStep:step,turnSize:size,turnMatrix:validate}=runInNewContext(core+'\n({turnFile,turnStep,turnSize,turnMatrix})');
const identity=[1,0,0,1],actions=['left','right','horizontal','vertical'];
test('validates file type, file size, dimensions and total pixel limits',()=>{
 for(const type of ['image/png','image/jpeg','image/webp']){file({type,size:1});file({type,size:10*1024*1024});}
 for(const f of [null,{type:'image/svg+xml',size:1},{type:'',size:1},{type:'image/png',size:0},{type:'image/png',size:10*1024*1024+1}])assert.throws(()=>file(f));
 assert.deepEqual({...size(8000,2000,identity)},{width:8000,height:2000});for(const [w,h] of [[0,1],[1,0],[8001,1],[4000,4001],[1.5,2]])assert.throws(()=>size(w,h,identity));
});
test('only signed orthogonal axis permutations are accepted as orientation matrices',()=>{
 for(const m of [null,[],[1,0,0],[1,0,1,0],[1,1,0,1],[.5,0,0,1],[Infinity,0,0,1]])assert.throws(()=>validate(m));assert.throws(()=>step(identity,'bad'));
});
test('four quarter turns and double flips return to identity; left and right cancel',()=>{
 for(const action of ['left','right']){let m=identity;for(let i=0;i<4;i++)m=step(m,action);assert.deepEqual([...m],identity);}
 for(const action of ['horizontal','vertical'])assert.deepEqual([...step(step(identity,action),action)],identity);
 assert.deepEqual([...step(step(identity,'right'),'left')],identity);
});
test('flips act on the current screen rather than on the source axes',()=>{
 const rightThenFlip=step(step(identity,'right'),'horizontal');assert.deepEqual([...rightThenFlip],[0,1,1,0]);assert.notDeepEqual([...rightThenFlip],[...step(step(identity,'horizontal'),'right')]);
 assert.deepEqual({...size(320,200,rightThenFlip)},{width:200,height:320});
});
function pixelsByMatrix(rows,m){const h=rows.length,w=rows[0].length,outSize=size(w,h,m),out=Array.from({length:outSize.height},()=>Array(outSize.width));for(let y=0;y<h;y++)for(let x=0;x<w;x++){const cx=x+.5-w/2,cy=y+.5-h/2,dx=Math.floor(m[0]*cx+m[2]*cy+outSize.width/2),dy=Math.floor(m[1]*cx+m[3]*cy+outSize.height/2);assert.equal(out[dy][dx],undefined);out[dy][dx]=rows[y][x];}return out;}
function reference(rows,action){const h=rows.length,w=rows[0].length;if(action==='horizontal')return rows.map(row=>[...row].reverse());if(action==='vertical')return [...rows].reverse();if(action==='right')return Array.from({length:w},(_,y)=>Array.from({length:h},(_,x)=>rows[h-1-x][y]));return Array.from({length:w},(_,y)=>Array.from({length:h},(_,x)=>rows[x][w-1-y]));}
test('500 operation sequences match independent array rotations/reflections including odd image dimensions',()=>{
 for(let i=1;i<=500;i++){const w=1+i%9,h=1+i*7%8,original=Array.from({length:h},(_,y)=>Array.from({length:w},(_,x)=>y*w+x));let expected=original,m=identity;for(let j=0;j<1+i%17;j++){const action=actions[(i*11+j*3)%4];expected=reference(expected,action);m=step(m,action);assert.deepEqual(pixelsByMatrix(original,m),expected);}assert.equal(expected.flat().length,w*h);}
});
function harness(){
 const nodes=new Map(),images=[],revoked=[],exports=[],calls=[],events={};let serial=0;
 const ctx={translate(...args){calls.push(['translate',...args]);},transform(...args){calls.push(['transform',...args]);},drawImage(...args){calls.push(['drawImage',...args]);}};
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',files:[],width:1,height:1,hidden:false,disabled:false,textContent:'',attributes:{},listeners:{},removeAttribute(k){delete this[k];delete this.attributes[k];},addEventListener(t,fn){this.listeners[t]=fn;},focus(){this.focused=true;},getContext(){return ctx;},toBlob(fn,type){exports.push({fn,type});}});return nodes.get(id);};
 class Image{constructor(){this.naturalWidth=3;this.naturalHeight=2;images.push(this);}}
 const context={document:{getElementById:node},window:{addEventListener(t,fn){events[t]=fn;}},URL:{createObjectURL(){return 'blob:test-'+ ++serial;},revokeObjectURL(u){revoked.push(u);}},Image};runInNewContext(core+'\n'+ui,context);
 return {node,images,revoked,exports,calls,events,context,load(f={type:'image/png',size:100}){node('file').files=[f];node('file').listeners.change();},complete(index=exports.length-1,blob={size:40}){exports[index].fn(blob);}};
}
test('decode renders full source size and exports PNG with centered integer transforms',()=>{
 const h=harness();h.load();h.images[0].onload();assert.equal(h.node('canvas').width,3);assert.equal(h.node('canvas').height,2);assert.equal(h.node('left').disabled,false);assert.equal(h.node('preview-box').hidden,false);assert.equal(h.exports[0].type,'image/png');assert.deepEqual(h.calls[0],['translate',1.5,1]);assert.deepEqual(h.calls[1],['transform',1,0,0,1,0,0]);assert.equal(h.calls[2][1],h.images[0]);h.complete();assert.equal(h.node('download').hidden,false);assert.ok(h.node('download').href.startsWith('blob:'));assert.ok(h.revoked.includes('blob:test-1'));
});
test('rotation, current horizontal flip and reset always redraw from the same decoded source',()=>{
 const h=harness();h.load();h.images[0].onload();h.complete();const previous=h.node('download').href;h.node('right').listeners.click();assert.ok(h.revoked.includes(previous));assert.equal(h.node('download').hidden,true);assert.equal(h.node('canvas').width,2);assert.equal(h.node('canvas').height,3);
 h.node('horizontal').listeners.click();assert.deepEqual(h.calls.filter(c=>c[0]==='transform').at(-1),['transform',0,1,1,0,0,0]);assert.ok(h.calls.filter(c=>c[0]==='drawImage').every(c=>c[1]===h.images[0]));h.node('reset').listeners.click();assert.equal(h.node('canvas').width,3);assert.equal(h.node('canvas').height,2);assert.deepEqual(h.calls.filter(c=>c[0]==='transform').at(-1),['transform',1,0,0,1,0,0]);
});
test('only latest PNG export can expose a download after rapid direction changes',()=>{
 const h=harness();h.load();h.images[0].onload();h.node('right').listeners.click();h.node('horizontal').listeners.click();h.complete(1);h.complete(0);assert.equal(h.node('download').hidden,true);h.complete(2);assert.equal(h.node('download').hidden,false);assert.match(h.node('status').textContent,/已准备好/);
});
test('clear and page exit prevent old image loads or PNG callbacks from reviving output',()=>{
 for(const event of ['clear','pagehide']){const h=harness();h.load();if(event==='clear')h.node('clear').listeners.click();else h.events.pagehide();h.images[0].onload();assert.equal(h.exports.length,0);assert.equal(h.node('right').disabled,true);assert.equal(h.node('preview-box').hidden,true);assert.equal(h.revoked.length,1);
 h.load();h.images[1].onload();if(event==='clear')h.node('clear').listeners.click();else h.events.pagehide();h.complete();assert.equal(h.node('download').hidden,true);}
});
test('new file selection supersedes pending decoding and releases URLs without duplicate revocation',()=>{
 const h=harness();h.load();h.load();h.images[0].onload();assert.equal(h.exports.length,0);h.images[1].onload();assert.equal(h.exports.length,1);assert.deepEqual(h.revoked,['blob:test-1','blob:test-2']);
});
test('invalid files, bad dimensions and image decode errors never preserve old downloads',()=>{
 const h=harness();h.load();h.images[0].onload();h.complete();h.load({type:'image/svg+xml',size:1});assert.equal(h.node('download').hidden,true);assert.equal(h.node('right').disabled,true);assert.match(h.node('status').textContent,/读取失败/);
 h.load();h.images[1].naturalWidth=8001;h.images[1].onload();assert.match(h.node('status').textContent,/最多/);assert.equal(h.node('preview-box').hidden,true);
 h.load();h.images[2].onerror();assert.match(h.node('status').textContent,/无法解码/);
});
test('empty or failed PNG creation reports failure while retaining a usable preview for retry',()=>{
 for(const blob of [null,{size:0}]){const h=harness();h.load();h.images[0].onload();h.complete(0,blob);assert.equal(h.node('download').hidden,true);assert.equal(h.node('preview-box').hidden,false);assert.match(h.node('status').textContent,/导出失败/);h.node('reset').listeners.click();h.complete();assert.equal(h.node('download').hidden,false);}
 const h=harness();h.load();h.images[0].onload();h.context.URL.createObjectURL=()=>{throw new Error('no URL');};h.complete();assert.equal(h.node('download').hidden,true);assert.match(h.node('status').textContent,/下载链接/);
});
test('static PNG download is explicit; runtime has no external requests, persistence or HTML interpolation',()=>{
 assert.ok(html.includes('download="adjusted-image.png"'));assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=/i.test(html));assert.ok(!/innerHTML|localStorage|sessionStorage|\bfetch\b|XMLHttpRequest|console\.|\.click\(/.test(core+ui));
});
