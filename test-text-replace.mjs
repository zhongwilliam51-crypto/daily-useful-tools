import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./text-replace.html',import.meta.url),'utf8');
const core=html.match(/<script id="text-replace-core">([\s\S]*?)<\/script>/)[1];
const ui=html.match(/<script id="text-replace-ui">([\s\S]*?)<\/script>/)[1];
const replace=runInNewContext(core+'\nreplaceText');
test('replaces every literal occurrence without interpreting patterns or replacement tokens',()=>{
 const r=replace('a.b a.b A.B','a.b',"$& $1 $$ $` $'");assert.equal(r.count,2);assert.equal(r.value,"$& $1 $$ $` $' $& $1 $$ $` $' A.B");
 assert.equal(replace('<b>x</b> [x] [x]','[x]','<script>alert(1)</script>').value,'<b>x</b> <script>alert(1)</script> <script>alert(1)</script>');
});
test('matches from left to right without overlap or recursively replacing newly inserted text',()=>{
 assert.equal(replace('aaa','aa','X').value,'Xa');assert.equal(replace('aaaa','aa','X').count,2);assert.equal(replace('a','a','aa').value,'aa');
});
test('supports deletion, all-deleted output, whitespace search and unchanged no-match results',()=>{
 assert.equal(replace('x x','x','').value,' ');const all=replace('xxx','x','');assert.equal(all.value,'');assert.equal(all.outputChars,0);
 assert.equal(replace('a  b',' ','_').value,'a__b');assert.equal(replace('a\tb','\t',' ').value,'a b');const none=replace('AbC','abc','x');assert.equal(none.count,0);assert.equal(none.value,'AbC');
});
test('normalizes CRLF and CR in every field while retaining other whitespace',()=>{
 assert.equal(replace('a\r\nb\ra\nb','a\rb','x\r\ny').value,'x\ny\nx\ny');
 assert.equal(replace(' a \n','z','').value,' a \n');
});
test('preserves Unicode and counts code points without normalizing composed characters',()=>{
 const r=replace('猫😀猫😀','猫','🐈');assert.equal(r.value,'🐈😀🐈😀');assert.equal(r.inputChars,4);assert.equal(r.outputChars,4);
 assert.equal(replace('é e\u0301','é','X').value,'X e\u0301');
 for(const bad of ['\ud800','\udc00'])for(let i=0;i<3;i++){const args=['abc','a','x'];args[i]=bad;assert.throws(()=>replace(...args),/Unicode/);}
});
test('rejects empty source and search, invalid types and each input size boundary',()=>{
 assert.throws(()=>replace('','x',''),/原文/);assert.throws(()=>replace('a','',''),/查找/);
 for(let i=0;i<3;i++){const args=['abc','a','x'];args[i]=null;assert.throws(()=>replace(...args),/文字/);}
 assert.equal(replace('a'.repeat(200000),'a','').count,200000);assert.throws(()=>replace('a'.repeat(200001),'a',''),/过长/);
 assert.equal(replace('a','x'.repeat(5000),'b'.repeat(5000)).count,0);
 assert.throws(()=>replace('a','x'.repeat(5001),''),/过长/);assert.throws(()=>replace('a','a','b'.repeat(5001)),/过长/);
});
test('preflights output expansion before building it and accepts exactly the result size cap',()=>{
 assert.equal(replace('a'.repeat(100),'a','b'.repeat(5000)).value.length,500000);
 assert.throws(()=>replace('a'.repeat(101),'a','b'.repeat(5000)),/结果过长/);
 assert.throws(()=>replace('a'.repeat(200000),'a','b'.repeat(5000)),/结果过长/);
});
test('500 varied literal cases match an independent split/join reference',()=>{
 let seed=137;const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};const atoms=['a','A','😀','猫','[x]','$&','.',' ','\n'];
 const make=n=>Array.from({length:n},()=>atoms[next()%atoms.length]).join('');
 for(let i=0;i<500;i++){const source=make(1+next()%80),find=make(1+next()%4),to=make(next()%6),r=replace(source,find,to),chunks=source.split(find);assert.equal(r.value,chunks.join(to));assert.equal(r.count,chunks.length-1);}
});
function harness(clipboard){const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',disabled:true,textContent:'',listeners:{},addEventListener(t,fn){this.listeners[t]=fn;},focus(){this.focused=true;},select(){this.selected=true;}});return nodes.get(id);};runInNewContext(core+'\n'+ui,{document:{getElementById:node},navigator:{clipboard}});return {node,run:()=>node('replace').listeners.click()};}
test('UI example produces the intended result and copy receives exactly the preview',async()=>{
 let copied;const h=harness({async writeText(v){copied=v;}});h.node('example').listeners.click();assert.equal(h.node('result').value,'[已安排] 周六带水杯\n[已安排] 周日带雨伞');assert.equal(h.node('find').value,'[待确认]');assert.match(h.node('summary').textContent,/匹配 2 处/);await h.node('copy').listeners.click();assert.equal(copied,h.node('result').value);assert.equal(h.node('result').selected,true);assert.equal(h.node('status').textContent,'结果已复制。');
});
test('editing any field removes stale results and clear resets fields and keyboard focus',()=>{
 const h=harness();for(const field of ['source','find','replacement']){h.node('example').listeners.click();h.node(field).listeners.input();assert.equal(h.node('result').value,'');assert.equal(h.node('copy').disabled,true);assert.equal(h.node('summary').textContent,'尚未生成');}
 h.node('clear').listeners.click();for(const id of ['source','find','replacement'])assert.equal(h.node(id).value,'');assert.equal(h.node('source').focused,true);
});
test('UI distinguishes no-match, deletion and failures without keeping older output',()=>{
 const h=harness();h.node('source').value='aaa';h.node('find').value='b';h.run();assert.equal(h.node('result').value,'aaa');assert.match(h.node('status').textContent,/未找到/);assert.equal(h.node('copy').disabled,false);
 h.node('find').value='a';h.run();assert.equal(h.node('result').value,'');assert.match(h.node('status').textContent,/全部内容已删除/);assert.equal(h.node('copy').disabled,true);
 h.node('example').listeners.click();h.node('find').value='';h.run();assert.equal(h.node('result').value,'');assert.equal(h.node('copy').disabled,true);assert.match(h.node('status').textContent,/无法生成/);
});
test('copy failure selects manual fallback and stale async completion cannot overwrite newer status',async()=>{
 const fallback=harness();fallback.node('example').listeners.click();await fallback.node('copy').listeners.click();assert.match(fallback.node('status').textContent,/手动复制/);assert.equal(fallback.node('result').selected,true);
 for(const reject of [false,true]){let done;const h=harness({writeText(){return new Promise((resolve,rejectFn)=>{done=reject?rejectFn:resolve;});}});h.node('example').listeners.click();const pending=h.node('copy').listeners.click();h.node('clear').listeners.click();done();await pending;assert.equal(h.node('status').textContent,'已清空。');}
});
test('standalone page renders through text values and has no network or storage integration',()=>{
 assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=/i.test(html));assert.ok(!/innerHTML|localStorage|sessionStorage|\bfetch\b|XMLHttpRequest|console\./.test(core+ui));assert.ok(/id="result" readonly/.test(html));
});
