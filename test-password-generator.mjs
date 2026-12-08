import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
const html=readFileSync(new URL('./password-generator.html',import.meta.url),'utf8');
const core=html.match(/<script id="password-generator-core">([\s\S]*?)<\/script>/)[1];
const ui=html.match(/<script id="password-generator-ui">([\s\S]*?)<\/script>/)[1];
const {PASSWORD_GROUPS:groups,passwordOptions:options,passwordRandomIndex:index,generateLocalPassword:generate,browserPasswordWord:browserWord}=runInNewContext(core+'\n({PASSWORD_GROUPS,passwordOptions,passwordRandomIndex,generateLocalPassword,browserPasswordWord})',{Uint32Array});
const all={lower:true,upper:true,digits:true,symbols:true};
test('character pools are disjoint and apply the exact ambiguous-character exclusion',()=>{
 const o=options(20,all,false);assert.equal(o.pool.length,74);assert.equal(new Set(o.pool).size,74);assert.equal(o.groups.length,4);
 const clean=options(20,all,true);assert.equal(clean.pool.length,68);assert.ok(!/[0Oo1Il]/.test(clean.pool));assert.equal(clean.groups[2].chars,'23456789');
});
test('validates length boundaries, at least one group and real boolean selections',()=>{
 assert.equal(options(' 08 ',all,false).length,8);assert.equal(options('64',all,true).length,64);
 for(const n of ['',7,65,1.5,'2e1','020','-20',null])assert.throws(()=>options(n,all,true));
 assert.throws(()=>options(20,{...all,lower:'true'},true));assert.throws(()=>options(20,all,'true'));
 assert.throws(()=>options(20,{lower:false,upper:false,digits:false,symbols:false},true));
});
test('rejection sampling discards the biased top interval before reducing modulo',()=>{
 const words=[4294967295,4294967290,19];let used=0;assert.equal(index(10,()=>words[used++]),9);assert.equal(used,3);
 assert.equal(index(128,()=>4294967295),127);assert.equal(index(1,()=>4294967295),0);
 for(const n of [0,129,1.5,'10'])assert.throws(()=>index(n,()=>0));
 for(const word of [-1,4294967296,NaN,0.5])assert.throws(()=>index(10,()=>word));
 let calls=0;assert.throws(()=>index(10,()=>{calls++;return 4294967295;}));assert.equal(calls,128);
});
test('rejects a whole incomplete candidate instead of inserting predictable class positions',()=>{
 const o=options(8,all,false),target='aA0!bcDE',stream=[...Array(8).fill(0),...Array.from(target,c=>o.pool.indexOf(c))];let used=0;
 const result=generate(o,()=>stream[used++]);assert.equal(result.value,target);assert.equal(used,16);assert.equal(Object.values(result.counts).reduce((a,b)=>a+b),8);
});
test('real random draws satisfy every group combination, length and exclusion rule',()=>{
 const keys=Object.keys(groups);let cases=0;
 for(let mask=1;mask<16;mask++)for(const exclude of [true,false])for(const length of [8,20,64]){
  const selected=Object.fromEntries(keys.map((k,i)=>[k,!!(mask&(1<<i))])),o=options(length,selected,exclude);
  const result=generate(o,()=>{const word=new Uint32Array(1);webcrypto.getRandomValues(word);return word[0];});
  assert.equal(result.value.length,length);assert.ok(Array.from(result.value).every(c=>o.pool.includes(c)));assert.ok(o.groups.every(g=>Array.from(result.value).some(c=>g.chars.includes(c))));
  if(exclude)assert.ok(!/[0Oo1Il]/.test(result.value));for(const key of keys)assert.equal(result.counts[key],Array.from(result.value).filter(c=>groups[key].includes(c)).length);
  cases++;
 }assert.equal(cases,90);
});
test('unavailable or non-producing random sources fail with bounded retries and no fallback',()=>{
 assert.throws(()=>browserWord(),/随机源/);let calls=0;assert.throws(()=>generate(options(8,all,true),()=>{calls++;return 0;}),/未生成/);assert.equal(calls,8*128);
 assert.throws(()=>generate(options(8,all,true),()=>{throw new Error('unavailable');}),/unavailable/);
 let called=false;const fn=runInNewContext(core+'\nbrowserPasswordWord',{Uint32Array,crypto:{getRandomValues(array){called=true;assert.ok(array instanceof Uint32Array);assert.equal(array.length,1);array[0]=123456;}}});assert.equal(fn(),123456);assert.equal(called,true);
});
function harness(clipboard){
 const nodes=new Map(),events={},windowEvents={};let n=0;const words=[0,24,48,56];
 const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',type:'password',checked:true,disabled:false,hidden:false,textContent:'',listeners:{},addEventListener(t,fn){this.listeners[t]=fn;},focus(){this.focused=true;},select(){this.selected=true;}});return nodes.get(id);};
 node('length').value='20';
 const context={Uint32Array,crypto:{getRandomValues(array){array[0]=words[n++%4];}},navigator:{clipboard},document:{hidden:false,getElementById:node,addEventListener(t,fn){events[t]=fn;}},window:{addEventListener(t,fn){windowEvents[t]=fn;}}};
 runInNewContext(core+'\n'+ui,context);return {node,events,windowEvents,context};
}
test('UI defaults to masked output, reports exact counts and toggles visibility without changing value',()=>{
 const h=harness();h.node('generate').listeners.click();const value=h.node('password').value;assert.equal(value.length,20);assert.equal(h.node('password').type,'password');assert.equal(h.node('copy').disabled,false);assert.equal(h.node('counts').hidden,false);
 for(const key of Object.keys(groups))assert.equal(Number(h.node(key+'-count').textContent),5);
 h.node('show').listeners.click();assert.equal(h.node('password').type,'text');assert.equal(h.node('password').value,value);h.node('show').listeners.click();assert.equal(h.node('password').type,'password');
});
test('changing rules or clearing removes old output, disables copying and resets visibility',()=>{
 const h=harness();h.node('generate').listeners.click();h.node('show').listeners.click();h.node('length').listeners.input();assert.equal(h.node('password').value,'');assert.equal(h.node('password').type,'password');assert.equal(h.node('copy').disabled,true);assert.equal(h.node('counts').hidden,true);
 h.node('generate').listeners.click();h.node('clear').listeners.click();assert.equal(h.node('password').value,'');assert.equal(h.node('length').value,'20');
});
test('invalid rules and random-source errors never expose partial or old passwords',()=>{
 const h=harness();h.node('generate').listeners.click();h.node('length').value='7';h.node('generate').listeners.click();assert.equal(h.node('password').value,'');assert.equal(h.node('copy').disabled,true);assert.match(h.node('status').textContent,/失败/);
 h.node('length').value='20';h.context.crypto.getRandomValues=()=>{throw new Error('source failed');};h.node('generate').listeners.click();assert.equal(h.node('password').value,'');assert.equal(h.node('show').disabled,true);
});
test('copy receives the full masked value and stale completion cannot replace newer status',async()=>{
 let resolve,copied;const h=harness({writeText(value){copied=value;return new Promise(r=>resolve=r);}});h.node('generate').listeners.click();const value=h.node('password').value,pending=h.node('copy').listeners.click();assert.equal(copied,value);assert.equal(h.node('password').selected,true);assert.equal(h.node('password').type,'password');
 h.node('clear').listeners.click();const message=h.node('status').textContent;resolve();await pending;assert.equal(h.node('status').textContent,message);
 const fallback=harness();fallback.node('generate').listeners.click();await fallback.node('copy').listeners.click();assert.match(fallback.node('status').textContent,/手动复制/);
});
test('backgrounding remasks output, and leaving the page clears it before cache restoration',()=>{
 const h=harness();h.node('generate').listeners.click();h.node('show').listeners.click();h.context.document.hidden=true;h.events.visibilitychange();assert.equal(h.node('password').type,'password');assert.equal(h.node('password').value.length,20);
 h.windowEvents.pagehide();assert.equal(h.node('password').value,'');assert.equal(h.node('copy').disabled,true);assert.equal(h.node('show').disabled,true);
});
test('runtime contains no weak random fallback, external scripts, requests or storage',()=>{
 assert.ok(!/Math\.random|localStorage|sessionStorage|\bfetch\b|XMLHttpRequest|console\./.test(core+ui));assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=/i.test(html));
});
