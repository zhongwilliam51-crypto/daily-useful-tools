import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./image-watermark.html',import.meta.url),'utf8');
const core=html.match(/<script id="image-watermark-core">([\s\S]*?)<\/script>/)[1];
const ui=html.match(/<script id="image-watermark-ui">([\s\S]*?)<\/script>/)[1];
const {watermarkSize:size,watermarkSettings:settings,loadWatermarkImage:load,paintWatermark:paint}=runInNewContext(core+'\n({watermarkSize,watermarkSettings,loadWatermarkImage,paintWatermark})');
const image=(width=900,height=560)=>({width,height,bitmap:{close(){}}});
const config=()=>settings('仅供本次提交使用','red','medium',35);
test('image resizing caps longest edge at 2400 without upscaling and enforces source and aspect limits',()=>{
 assert.deepEqual(JSON.parse(JSON.stringify(size(4000,2000))),{width:2400,height:1200});assert.deepEqual(JSON.parse(JSON.stringify(size(900,560))),{width:900,height:560});
 assert.equal(size(5000,4000).height,1920);assert.equal(size(100,100).width,100);
 for(const [w,h] of [[0,100],[99,500],[100.5,200],[5001,4000],[100000,100]])assert.throws(()=>size(w,h));
});
test('settings retain literal Unicode purpose text, trim only edges and validate text boundaries',()=>{
 assert.equal(settings('  仅供<提交> & 核对😀  ','gray','large','80').text,'仅供<提交> & 核对😀');
 assert.equal(settings('😀'.repeat(40),'red','small',20).alpha,0.2);
 for(const text of ['', ' ', '字'.repeat(41),'a\nb','a\u0000b','a\u202eb','a\ud800b',' '.repeat(121)])assert.throws(()=>settings(text,'red','medium',35));
});
test('settings accept only known colors and sizes and integer opacity in the advertised range',()=>{
 assert.equal(settings('用途','gray','small',80).color,'#35463d');
 for(const opacity of ['',19,81,20.5,'3e1','035',NaN])assert.throws(()=>settings('用途','red','medium',opacity));
 assert.throws(()=>settings('用途','__proto__','medium',35));assert.throws(()=>settings('用途','red','toString',35));
});
test('file checks happen before decode and invalid decoded dimensions close the bitmap',async()=>{
 let decoded=0,closed=0;const decode=async()=>{decoded++;return {width:50,height:50,close(){closed++;}};};
 for(const file of [null,{type:'image/svg+xml',size:1},{type:'image/png',size:0},{type:'image/jpeg',size:10*1024*1024+1}])await assert.rejects(()=>load(file,decode));assert.equal(decoded,0);
 await assert.rejects(()=>load({type:'image/png',size:1},decode));assert.equal(closed,1);
 const valid=await load({name:'原图.png',type:'image/png',size:10*1024*1024},async()=>({width:100,height:100,close(){}}));assert.equal(valid.name,'原图.png');
});
function canvasMock(){
 const calls=[],stack=[];
 const ctx={font:'',globalAlpha:1,fillStyle:'',fillRect(...args){calls.push({type:'rect',style:this.fillStyle,alpha:this.globalAlpha,args});},drawImage(...args){calls.push({type:'image',args});},measureText(text){return {width:Array.from(text).length*Number(this.font.match(/(\d+)px/)[1])};},save(){stack.push({alpha:this.globalAlpha,style:this.fillStyle});},restore(){const saved=stack.pop();this.globalAlpha=saved.alpha;this.fillStyle=saved.style;},translate(...args){calls.push({type:'translate',args});},rotate(...args){calls.push({type:'rotate',args});},fillText(text,x,y){calls.push({type:'text',text,x,y,alpha:this.globalAlpha,color:this.fillStyle,font:this.font});}};
 return {canvas:{getContext:()=>ctx},ctx,calls};
}
test('renderer paints opaque white and original image before rotated translucent purpose text',()=>{
 const h=canvasMock(),result=paint(h.canvas,image(),config());assert.equal(result.width,900);assert.equal(result.height,560);
 assert.deepEqual(h.calls[0],{type:'rect',style:'#ffffff',alpha:1,args:[0,0,900,560]});assert.equal(h.calls[1].type,'image');assert.deepEqual(h.calls[2].args,[450,280]);assert.equal(h.calls[3].args[0],-Math.PI/6);
 const texts=h.calls.filter(c=>c.type==='text');assert.ok(texts.length>10);assert.equal(texts.length,result.count);assert.ok(texts.some(c=>c.x===0&&c.y===0));assert.ok(texts.every(c=>c.text==='仅供本次提交使用'&&c.alpha===0.35&&c.color==='#b62720'));assert.equal(h.ctx.globalAlpha,1);
});
test('long purpose text shrinks to fit a full central copy or explicitly rejects illegible output',()=>{
 const h=canvasMock(),result=paint(h.canvas,image(900,560),settings('用途文字'.repeat(8),'red','large',50));assert.ok(result.fontSize>=10);assert.ok(result.fontSize<42);assert.ok(32*result.fontSize<=560*0.8);
 assert.throws(()=>paint(canvasMock().canvas,image(100,100),settings('字'.repeat(40),'red','large',50)),/文字较长/);
 assert.throws(()=>paint({getContext:()=>null},image(),config()),/Canvas/);
});
test('400 image proportions produce bounded canvas and a complete readable center watermark',()=>{
 for(let k=1;k<=400;k++){
  const w=400+k*17%3500,h=400+k*31%3500,m=canvasMock(),result=paint(m.canvas,image(w,h),settings('用途核对','gray','medium',40));
  assert.ok(Math.max(result.width,result.height)<=2400);assert.ok(Math.min(result.width,result.height)>=100);assert.ok(result.count<2000);assert.ok(m.calls.some(c=>c.type==='text'&&c.x===0&&c.y===0));
 }
});
function harness(){
 const nodes=new Map(),callbacks=[],urls=[],revoked=[];let created=0;
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',disabled:false,hidden:false,textContent:'',listeners:{},addEventListener(t,fn){this.listeners[t]=fn;},removeAttribute(){},getContext(){return canvasMock().ctx;},toBlob(fn){callbacks.push(fn);}});return nodes.get(id);};
 node('text').value='仅供本次提交使用';node('color').value='red';node('size').value='medium';node('opacity').value='35';
 const context={document:{getElementById:node,createElement:()=>node('created'+created++)},window:{addEventListener(){}},URL:{createObjectURL:()=>{const u='blob:'+urls.length;urls.push(u);return u;},revokeObjectURL:u=>revoked.push(u)},createImageBitmap:async()=>({width:900,height:560,close(){}})};
 runInNewContext(core+'\n'+ui+'\nglobalThis.seed=()=>{image={name:"示例",width:900,height:560,bitmap:{close(){}}};};',context);context.seed();
 return {node,callbacks,urls,revoked,context};
}
test('input changes discard pending PNG and revoke the previous completed download',()=>{
 const h=harness();h.node('generate').listeners.click();const old=h.callbacks.shift();h.node('text').listeners.input();old({type:'image/png'});assert.equal(h.node('download').hidden,true);assert.equal(h.urls.length,0);
 h.node('generate').listeners.click();h.callbacks.shift()({type:'image/png'});assert.equal(h.node('download').hidden,false);h.node('opacity').value='60';h.node('opacity').listeners.input();assert.equal(h.node('download').hidden,true);assert.deepEqual(h.revoked,['blob:0']);assert.equal(h.node('opacity-label').textContent,'60%');
});
test('PNG failure or invalid text never enables download and can be corrected',()=>{
 const h=harness();h.node('generate').listeners.click();h.callbacks.shift()(null);assert.equal(h.node('download').hidden,true);assert.match(h.node('status').textContent,/失败/);assert.equal(h.node('generate').disabled,false);
 h.node('text').value='';h.node('generate').listeners.click();assert.equal(h.callbacks.length,0);assert.equal(h.node('preview').hidden,true);assert.equal(h.node('download').hidden,true);
});
test('clearing during decode prevents late selection restoring the image and releases the bitmap',async()=>{
 const h=harness();let resolve,closed=0;h.context.createImageBitmap=()=>new Promise(r=>resolve=r);
 const pending=runInNewContext('choose({type:"image/png",size:1,name:"test.png"})',h.context);h.node('clear').listeners.click();resolve({width:900,height:560,close(){closed++;}});await pending;assert.equal(closed,1);assert.equal(h.node('generate').disabled,true);assert.equal(h.node('source').textContent,'尚未选择图片');
});
test('all runtime code is embedded and uses no network, persistent storage or raw HTML insertion',()=>{assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=/i.test(html));assert.ok(!/\b(?:fetch|XMLHttpRequest|localStorage|innerHTML)\b/.test(core+ui));});
