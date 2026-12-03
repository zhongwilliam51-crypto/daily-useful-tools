import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./packing-checklist.html',import.meta.url),'utf8');
const core=html.match(/<script id="packing-checklist-core">([\s\S]*?)<\/script>/)[1];
const ui=html.match(/<script id="packing-checklist-ui">([\s\S]*?)<\/script>/)[1];
const {parsePacking:parse,serializePacking:serialize,remainingPacking:remaining,packingSummary:summary,readPackingFile:read}=runInNewContext(core+'\n({parsePacking,serializePacking,remainingPacking,packingSummary,readPackingFile})',{TextDecoder});
const plain=value=>JSON.parse(JSON.stringify(value));
test('accepts plain or checked text, mixed line endings and duplicate items without reordering',()=>{
 const items=parse('\ufeff钥匙\r\n\n- [x] 手机\r[ ] 水杯\n[X] 手机\n[书] 笔记');
 assert.deepEqual(plain(items),[{name:'钥匙',checked:false},{name:'手机',checked:true},{name:'水杯',checked:false},{name:'手机',checked:true},{name:'[书] 笔记',checked:false}]);
 assert.equal(remaining(items),'钥匙\n水杯\n[书] 笔记');assert.deepEqual(plain(summary(items)),{total:5,checked:2,remaining:3});
});
test('rejects empty names, too many items, long names, control characters and raw capacity overflow',()=>{
 for(const source of ['', ' \n ', '- [x]','- [ ]   ','字'.repeat(101),'a\tb','a\u0000b','a\u202eb','a\ud800b',Array(201).fill('项目').join('\n'),'a'.repeat(50001)])assert.throws(()=>parse(source));
 assert.throws(()=>parse('\n钥匙\n'+ '字'.repeat(101)),/第 3 行/);
 assert.equal(parse('😀'.repeat(100))[0].name.length,200);
});
test('maximum Unicode lists still export and reimport within the advertised limits',async()=>{
 const source=Array(200).fill('😀'.repeat(100)).join('\n'),items=parse(source);items[199].checked=true;
 const output=serialize(items),bytes=new TextEncoder().encode(output);assert.ok(output.length<=50000);assert.ok(bytes.length<=131072);
 const restored=await read({name:'packing.md',size:bytes.length,arrayBuffer:async()=>bytes.buffer});assert.deepEqual(plain(restored.items),plain(items));
});
test('500 mixed lists round-trip names and checked states including literal markup and nested markers',()=>{
 const labels=['钥匙','手机😀','<b>物品</b>','[书] 笔记','- [x] 仍是名称','a | b','e\u0301'];
 for(let k=1;k<=500;k++){
  const items=Array.from({length:1+k%40},(_,i)=>({name:labels[(k+i)%labels.length],checked:(k+i)%3===0}));
  assert.deepEqual(plain(parse(serialize(items))),items);const count=summary(items);assert.equal(count.checked+count.remaining,count.total);assert.equal(remaining(items).split('\n').filter(Boolean).length,count.remaining);
 }
});
test('file import accepts UTF-8 BOM but rejects invalid encodings, wrong extension and incomplete reads',async()=>{
 const bytes=new Uint8Array([239,187,191,...new TextEncoder().encode('- [x] 钥匙\n- [ ] 水杯')]);
 const file={name:'packing.MD',size:bytes.length,arrayBuffer:async()=>bytes.buffer};assert.equal((await read(file)).items[0].checked,true);
 for(const change of [{name:'packing.pdf'},{size:0},{size:131073},{size:bytes.length+1}])await assert.rejects(()=>read({...file,...change}));
 await assert.rejects(()=>read({name:'bad.txt',size:2,arrayBuffer:async()=>new Uint8Array([255,255]).buffer}),/UTF-8/);
});
function harness(clipboard){
 const nodes=new Map(),urls=[],revoked=[],blobs=[],events={};let sequence=0;
 const doc={activeElement:null,getElementById(id){return [...nodes.values()].find(n=>n.id===id)||node(id);},createElement(tag){const n=node('created-'+sequence++);n.tagName=tag.toUpperCase();return n;}};
 function node(id){if(!nodes.has(id))nodes.set(id,{id,value:'',checked:false,disabled:false,hidden:false,textContent:'',children:[],listeners:{},addEventListener(t,fn){this.listeners[t]=fn;},append(...children){this.children.push(...children);},replaceChildren(){this.children=[];},setAttribute(){},removeAttribute(){},focus(){doc.activeElement=this;},select(){this.selected=true;}});return nodes.get(id);}
 node('source').value='钥匙\n手机\n水杯';
 const context={TextDecoder,Blob,document:doc,navigator:{clipboard},window:{addEventListener(t,fn){events[t]=fn;}},URL:{createObjectURL(blob){blobs.push(blob);const url='blob:'+urls.length;urls.push(url);return url;},revokeObjectURL:url=>revoked.push(url)}};
 runInNewContext(core+'\n'+ui,context);const checkbox=i=>node('list').children[i].children[0].children[0];
 return {node,doc,urls,revoked,blobs,events,context,checkbox,build(){node('build').listeners.click();},toggle(i){const input=checkbox(i);input.checked=!input.checked;input.listeners.change();}};
}
test('checkbox changes update progress, source text and actual downloadable UTF-8 content together',async()=>{
 const h=harness();h.build();h.toggle(1);assert.match(h.node('summary').textContent,/1 \/ 3/);assert.equal(h.node('progress').value,1);assert.equal(h.doc.activeElement.id,'packing-item-1');assert.equal(h.node('source').value,'- [ ] 钥匙\n- [x] 手机\n- [ ] 水杯\n');
 assert.equal(await h.blobs.at(-1).text(),h.node('source').value);assert.equal(h.node('download').hidden,false);assert.deepEqual(h.revoked,['blob:0']);
});
test('remaining filter hides checked items and moves keyboard focus to the next unchecked item',()=>{
 const h=harness();h.build();h.node('filter').checked=true;h.node('filter').listeners.change();h.toggle(0);assert.equal(h.node('list').children[0].hidden,true);assert.equal(h.doc.activeElement.id,'packing-item-1');
 h.toggle(1);h.toggle(2);assert.equal(h.doc.activeElement,h.node('filter'));assert.equal(h.node('empty').hidden,false);assert.equal(h.node('copy').disabled,true);assert.match(h.node('status').textContent,/全部已勾选/);
});
test('reset restores all items, and editing invalidates old progress and export',()=>{
 const h=harness();h.build();h.toggle(0);h.node('reset').listeners.click();assert.equal(h.node('progress').value,0);assert.equal(h.checkbox(0).checked,false);assert.match(h.node('source').value,/- \[ \] 钥匙/);
 h.node('source').listeners.input();assert.equal(h.node('download').hidden,true);assert.equal(h.node('list').children.length,0);assert.equal(h.node('copy').disabled,true);
});
test('copy selects exact remaining text and stale completion does not overwrite a new checklist status',async()=>{
 let resolve,copied;const h=harness({writeText(text){copied=text;return new Promise(r=>resolve=r);}});h.build();h.toggle(1);const pending=h.node('copy').listeners.click();assert.equal(copied,'钥匙\n水杯');assert.equal(h.node('remaining').selected,true);
 h.toggle(0);const status=h.node('status').textContent;resolve();await pending;assert.equal(h.node('status').textContent,status);assert.equal(h.node('remaining').hidden,true);
 const fallback=harness();fallback.build();await fallback.node('copy').listeners.click();assert.match(fallback.node('status').textContent,/手动复制/);assert.equal(fallback.node('remaining').selected,true);
});
test('import restores checked progress while edits cancel a pending file import',async()=>{
 const h=harness();let resolve;const bytes=new TextEncoder().encode('- [x] 钱包\n- [ ] 充电线');h.node('file').files=[{name:'saved.md',size:bytes.length,arrayBuffer:()=>new Promise(r=>resolve=r)}];const pending=h.node('file').listeners.change();
 h.node('source').value='新物品';h.node('source').listeners.input();resolve(bytes.buffer);await pending;assert.equal(h.node('source').value,'新物品');assert.equal(h.node('list').children.length,0);
 h.node('file').files=[{name:'saved.md',size:bytes.length,arrayBuffer:async()=>bytes.buffer}];await h.node('file').listeners.change();assert.equal(h.checkbox(0).checked,true);assert.equal(h.checkbox(1).checked,false);assert.match(h.node('summary').textContent,/1 \/ 2/);
});
test('returning from page cache recreates the download URL without losing checked progress',()=>{
 const h=harness();h.build();h.toggle(1);const old=h.urls.at(-1),before=h.urls.length;h.events.pagehide();assert.equal(h.node('download').hidden,true);assert.ok(h.revoked.includes(old));h.events.pageshow({persisted:true});assert.equal(h.node('download').hidden,false);assert.equal(h.urls.length,before+1);assert.equal(h.checkbox(1).checked,true);assert.match(h.node('summary').textContent,/1 \/ 3/);
});
test('names are literal text and runtime embeds all code without requests or history storage',()=>{
 const h=harness();h.node('source').value='<script>literal</script>';h.build();assert.equal(h.node('list').children[0].children[0].children[1].textContent,'<script>literal</script>');
 assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=/i.test(html));assert.ok(!/\b(?:fetch|localStorage|XMLHttpRequest|innerHTML)\b/.test(core+ui));
});
