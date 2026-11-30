import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./image-pdf.html',import.meta.url),'utf8');
const core=html.match(/<script id="image-pdf-core">([\s\S]*?)<\/script>/)[1];
const ui=html.match(/<script id="image-pdf-ui">([\s\S]*?)<\/script>/)[1];
const {validatePdfFiles:files,loadPdfImages:load,pdfRasterSize:size,rasterizePdfImage:rasterize,pdfPageLayout:layout,buildImagePdf:build}=runInNewContext(core+'\n({validatePdfFiles,loadPdfImages,pdfRasterSize,rasterizePdfImage,pdfPageLayout,buildImagePdf})',{TextEncoder,Uint8Array});
const jpeg=Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAADAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDkqKKK/FD+qD//2Q==','base64'));
const file=(bytes=1,type='image/png')=>({name:'test.png',type,size:bytes});
const raster=(width=2,height=3)=>({width,height,data:jpeg});
test('input guards accept one image and enforce type, count, bytes and aggregate limits',()=>{
 files([file()]);files(Array(4).fill(file(10*1024*1024)));
 for(const input of [[],Array(9).fill(file()),[file(0)],[file(10*1024*1024+1)],[file(1,'image/svg+xml')],Array(5).fill(file(10*1024*1024))])assert.throws(()=>files(input));
});
test('progressive decoding closes all acquired bitmaps on failure or pixel overflow',async()=>{
 let count=0,closed=0;
 await assert.rejects(()=>load([file(),file()],async()=>{if(++count===2)throw new Error('corrupt');return {width:2,height:3,close(){closed++;}};}),/corrupt/);assert.equal(closed,1);
 count=0;closed=0;await assert.rejects(()=>load([file(),file(),file()],async()=>{count++;return {width:4000,height:4000,close(){closed++;}};}),/2,400/);assert.equal(count,2);assert.equal(closed,2);
 const loaded=await load([file()],async()=>({width:2,height:3,close(){}}));assert.equal(loaded.length,1);assert.equal(loaded[0].height,3);
});
test('rasterization preserves aspect, never upscales and retains at least one pixel per edge',()=>{
 assert.deepEqual(JSON.parse(JSON.stringify(size(4000,3000))),{width:1600,height:1200});
 assert.deepEqual(JSON.parse(JSON.stringify(size(2,3))),{width:2,height:3});
 assert.equal(size(16000000,1).height,1);
 for(const [w,h] of [[0,1],[1,-1],[1.5,2],[4001,4000]])assert.throws(()=>size(w,h));
});
test('rasterizer paints white before JPEG encoding and reports encoding failures',async()=>{
 const calls=[];let callback;const ctx={fillStyle:'',fillRect(...a){calls.push([this.fillStyle,...a]);},drawImage(...a){calls.push(a);}};
 const canvas={getContext:()=>ctx,toBlob(fn,type,quality){callback=fn;assert.equal(type,'image/jpeg');assert.equal(quality,0.9);}};
 const image={width:4000,height:3000,bitmap:{}};const pending=rasterize(image,()=>canvas);assert.deepEqual(calls[0],['#ffffff',0,0,1600,1200]);assert.equal(canvas.width,1600);callback(new Blob([jpeg],{type:'image/jpeg'}));const result=await pending;assert.equal(result.height,1200);assert.deepEqual(Array.from(result.data),Array.from(jpeg));
 const failed=rasterize(image,()=>canvas);callback(null);await assert.rejects(()=>failed,/JPEG/);
 await assert.rejects(()=>rasterize(image,()=>({getContext:()=>null})),/Canvas/);
});
test('page layout centers images inside 36-point margins and uses landscape only when selected',()=>{
 assert.equal(layout(720,420,true).landscape,true);assert.equal(layout(720,420,false).landscape,false);assert.equal(layout(400,400,true).landscape,false);
 for(let k=1;k<=400;k++){
  const w=1+k*73%1600,h=1+k*31%1600;
  for(const auto of [true,false]){const p=layout(w,h,auto);assert.ok(p.x>=36-1e-9&&p.y>=36-1e-9);assert.ok(Math.abs(2*p.x+p.width-p.pageWidth)<1e-9);assert.ok(Math.abs(2*p.y+p.height-p.pageHeight)<1e-9);assert.ok(Math.abs(p.width/p.height-w/h)<1e-9);assert.ok(Math.min(p.x,p.y)<36+1e-9);}
 }
 for(const args of [[0,1,true],[1601,1,true],[1,1,'yes']])assert.throws(()=>layout(...args));
});
test('PDF xref offsets, stream lengths, page references and trailer are byte accurate',()=>{
 for(const count of [1,2,8]){
  const pdf=build(Array.from({length:count},()=>raster()),true),bytes=Buffer.from(pdf.bytes),text=bytes.toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n%'));assert.match(text,new RegExp('/Count '+count+' >>'));
  const xref=Number(text.match(/startxref\n(\d+)\n%%EOF/)[1]);assert.equal(text.slice(xref,xref+4),'xref');
  const rows=text.slice(xref).split('\n'),objects=2+3*count;assert.equal(rows[1],'0 '+(objects+1));
  for(let id=1;id<=objects;id++){const offset=Number(rows[id+2].slice(0,10));assert.ok(text.slice(offset).startsWith(id+' 0 obj\n'));}
  const imageHeaders=[...text.matchAll(/\/Filter \/DCTDecode \/Length (\d+) >>\nstream\n/g)];assert.equal(imageHeaders.length,count);
  for(const m of imageHeaders){const start=m.index+m[0].length,length=Number(m[1]);assert.deepEqual(bytes.subarray(start,start+length),Buffer.from(jpeg));assert.equal(text.slice(start+length,start+length+10),'\nendstream');}
  for(const m of text.matchAll(/<< \/Length (\d+) >>\nstream\n/g)){const start=m.index+m[0].length;assert.equal(text.slice(start+Number(m[1]),start+Number(m[1])+9),'endstream');}
  assert.match(text,/\/Root 1 0 R/);assert.equal(pdf.layouts.length,count);
 }
});
test('PDF preserves requested image order and contains no filenames, scripts or document metadata',()=>{
 const a=build([raster(2,3),raster(3,2)],true),b=build([raster(3,2),raster(2,3)],true);
 assert.equal(a.layouts[0].landscape,false);assert.equal(b.layouts[0].landscape,true);
 const text=Buffer.from(a.bytes).toString('latin1');assert.ok(text.indexOf('/Width 2 /Height 3')<text.indexOf('/Width 3 /Height 2'));
 assert.ok(!/\/JavaScript|\/OpenAction|\/Info|test\.png/.test(text));
});
test('PDF writer rejects missing rasters, invalid byte data and output size overflow',()=>{
 for(const rasters of [[],Array(9).fill(raster()),[{width:2,height:3,data:new Uint8Array([0,1,2,3])}],[raster(1601,2)]])assert.throws(()=>build(rasters,true));
 assert.throws(()=>build([raster()],'yes'));
 const large=new Uint8Array(40*1024*1024);large.set([255,216]);large.set([255,217],large.length-2);assert.throws(()=>build([{width:2,height:3,data:large}],true),/40 MiB/);
});
function harness(){
 const nodes=new Map(),callbacks=[],revoked=[],urls=[];let created=0;
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',checked:true,disabled:false,hidden:false,textContent:'',children:[],listeners:{},addEventListener(t,fn){this.listeners[t]=fn;},removeAttribute(){},setAttribute(){},append(...children){this.children.push(...children);},replaceChildren(){this.children=[];},getContext(){return {fillRect(){},drawImage(){}};},toBlob(fn){callbacks.push(fn);}});return nodes.get(id);};
 const context={TextEncoder,Uint8Array,Blob,document:{getElementById:node,createElement:()=>node('created'+created++)},window:{addEventListener(){}},URL:{createObjectURL:()=>{const u='blob:'+urls.length;urls.push(u);return u;},revokeObjectURL:u=>revoked.push(u)},createImageBitmap:async()=>({width:2,height:3,close(){}})};
 runInNewContext(core+'\n'+ui+'\nglobalThis.seed=(count)=>{images=Array.from({length:count},(_,i)=>({name:"图片"+i,width:i?720:450,height:i?420:640,bitmap:{close(){}}}));renderList();};',context);
 return {node,callbacks,revoked,urls,context};
}
test('changing orientation while JPEG is pending prevents stale PDF from enabling download',async()=>{
 const h=harness();h.context.seed(1);const pending=h.node('generate').listeners.click();h.node('auto').listeners.input();h.callbacks.shift()(new Blob([jpeg],{type:'image/jpeg'}));await pending;assert.equal(h.node('download').hidden,true);assert.equal(h.urls.length,0);
});
test('successful download is revoked on edits and failed JPEG never exposes an old PDF',async()=>{
 const h=harness();h.context.seed(1);let pending=h.node('generate').listeners.click();h.callbacks.shift()(new Blob([jpeg],{type:'image/jpeg'}));await pending;assert.equal(h.node('download').hidden,false);assert.equal(h.node('pages').children.length,1);assert.equal(h.node('generate').disabled,false);
 h.node('auto').listeners.input();assert.equal(h.node('download').hidden,true);assert.deepEqual(h.revoked,['blob:0']);pending=h.node('generate').listeners.click();h.callbacks.shift()(null);await pending;assert.equal(h.node('download').hidden,true);assert.equal(h.node('generate').disabled,false);assert.match(h.node('status').textContent,/失败/);
});
test('reorder changes page sequence, removal updates controls, and clear cancels decoding',async()=>{
 const h=harness();h.context.seed(2);h.node('images').children[0].children[1].children[1].children[1].listeners.click();assert.match(h.node('images').children[0].children[1].children[0].textContent,/图片1/);
 h.node('images').children[0].children[1].children[1].children[2].listeners.click();assert.equal(h.node('images').children.length,1);assert.equal(h.node('generate').disabled,false);h.node('images').children[0].children[1].children[1].children[2].listeners.click();assert.equal(h.node('generate').disabled,true);
 let resolve,closed=0;h.context.createImageBitmap=()=>new Promise(r=>resolve=r);const pending=runInNewContext('choose([{type:"image/png",size:1,name:"test"}])',h.context);h.node('clear').listeners.click();resolve({width:2,height:3,close(){closed++;}});await pending;assert.equal(closed,1);assert.equal(h.node('images').children.length,0);assert.equal(h.node('generate').disabled,true);
});
test('all runtime code is embedded and does not use network or persistent storage',()=>{assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=/i.test(html));assert.ok(!/\b(?:fetch|localStorage|XMLHttpRequest)\b/.test(core+ui));});
