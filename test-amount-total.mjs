import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./amount-total.html',import.meta.url),'utf8'),core=html.match(/<script id="amount-total-core">([\s\S]*?)<\/script>/)[1],ui=html.match(/<script id="amount-total-ui">([\s\S]*?)<\/script>/)[1];
const {amountCents:cents,amountFormat:format,amountTotal:total,amountReport:report}=runInNewContext(core+'\n({amountCents,amountFormat,amountTotal,amountReport})');
test('decimal money is parsed as integer cents with signs, padding and canonical zero',()=>{
 for(const [s,n] of [['1',100n],['+1.2',120n],['-0001.02',-102n],['0.01',1n],['-0.00',0n],['999999999.99',99999999999n]])assert.equal(cents(s),n);
 assert.equal(format(-123456789n),'-1,234,567.89');assert.equal(format(0n),'0.00');
 for(const s of ['.5','1.','1.001','1e2','1,000','¥1','(1)','1+2','1000000000','--1'])assert.throws(()=>cents(s));
});
test('sums positive, negative and zero records exactly without floating decimal error',()=>{
 const r=total('0.1\n0.2\n退回 -0.3\n0');assert.equal(r.positive,30n);assert.equal(r.negative,-30n);assert.equal(r.total,0n);assert.equal(r.rows.length,4);
 const ex=total('午餐 38.50\n交通 12\n退回 -5');assert.equal(ex.total,4550n);assert.equal(ex.positive,5050n);assert.equal(ex.negative,-500n);
});
test('preserves record order and duplicate notes, using only the final numeric token as amount',()=>{
 const r=total('餐饮 2026 38.50\n餐饮\t12\n餐饮 12');assert.equal(r.rows[0].note,'餐饮 2026');assert.equal(r.rows[0].cents,3850n);assert.equal(r.rows[1].note,'餐饮');assert.equal(r.rows[2].note,'餐饮');assert.equal(r.total,6250n);
});
test('normalizes line endings, ignores blanks and preserves original line numbers and Unicode notes',()=>{
 const r=total('\r\n 猫😀 1\r\n\r2\n');assert.equal(r.rows[0].line,2);assert.equal(r.rows[1].line,4);assert.equal(r.rows[0].note,'猫😀');assert.equal(r.total,300n);
});
test('any invalid line stops the entire calculation and reports its original line number',()=>{
 for(const line of ['金额','午餐38.5','¥38.5','10,000','1.001','1+2','(5)'])assert.throws(()=>total('1\n\n'+line+'\n2'),/第 3 行/);
 for(const s of ['', ' \n\t'])assert.throws(()=>total(s),/至少/);assert.throws(()=>total(null));
});
test('rejects malformed Unicode, hidden controls, long notes, too much text and excessive records',()=>{
 for(const s of ['\ud800 1','\udc00 1'])assert.throws(()=>total(s),/Unicode/);for(const c of ['\0','\u202e','\u2066'])assert.throws(()=>total('a'+c+' 1'),/控制字符/);
 assert.equal(total('😀'.repeat(100)+' 1').rows[0].note.length,200);assert.throws(()=>total('a'.repeat(101)+' 1'),/备注超过/);
 assert.throws(()=>total(' '.repeat(100001)),/100000/);assert.equal(total(Array(1000).fill('1').join('\n')).rows.length,1000);assert.throws(()=>total(Array(1001).fill('1').join('\n')),/1000/);
});
test('large totals remain exact and currency precision is always two decimal places',()=>{
 const r=total(Array(1000).fill('999999999.99').join('\n'));assert.equal(r.total,99999999999000n);assert.equal(format(r.total),'999,999,999,990.00');assert.equal(format(total('-1\n-2.01').total),'-3.01');
});
test('500 independently generated amount lists conserve signed cent sums and subtotals',()=>{
 let seed=81;const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
 for(let i=0;i<500;i++){let signed=0,pos=0,neg=0;const rows=Array.from({length:1+next()%30},(_,j)=>{const n=next()%200001-100000;signed+=n;if(n>0)pos+=n;if(n<0)neg+=n;const abs=Math.abs(n);return '条目 '+j+' '+(n<0?'-':'+')+Math.floor(abs/100)+'.'+String(abs%100).padStart(2,'0');});const r=total(rows.join('\n'));assert.equal(r.total,BigInt(signed));assert.equal(r.positive,BigInt(pos));assert.equal(r.negative,BigInt(neg));assert.equal(r.positive+r.negative,r.total);}
});
test('copied report contains original row numbers, entries and all totals',()=>{
 const text=report(total('\n午餐 38.50\n-5'));for(const s of ['第 2 行 · 午餐：38.50','第 3 行 · 无备注：-5.00','正数合计：38.50','负数合计：-5.00','净合计：33.50','2 条','同一币种'])assert.ok(text.includes(s));
});
function harness(clipboard){const nodes=new Map();const make=()=>({value:'',textContent:'',hidden:false,disabled:false,className:'',children:[],listeners:{},addEventListener(t,fn){this.listeners[t]=fn;},append(child){if(child.fragment)this.children.push(...child.children);else this.children.push(child);},replaceChildren(...children){this.children=children;},focus(){this.focused=true;},select(){this.selected=true;}});const node=id=>{if(!nodes.has(id))nodes.set(id,make());return nodes.get(id);};runInNewContext(core+'\n'+ui,{document:{getElementById:node,createElement:make,createDocumentFragment(){return {...make(),fragment:true};}},navigator:{clipboard}});return {node,run:()=>node('calculate').listeners.click()};}
test('UI renders exact totals and notes through plain text, including literal HTML-like strings',()=>{
 const h=harness();h.node('example').listeners.click();assert.equal(h.node('total').textContent,'45.50');assert.equal(h.node('rows').children.length,3);assert.equal(h.node('details').hidden,false);
 h.node('source').value='<img src=x> 1';h.run();assert.equal(h.node('rows').children[0].children[1].textContent,'<img src=x>');assert.equal(h.node('rows').children[0].children[2].textContent,'1.00');
});
test('editing, invalid records and clearing remove every stale table, total and copied result',()=>{
 const h=harness();h.node('example').listeners.click();h.node('source').listeners.input();assert.equal(h.node('copy').disabled,true);assert.equal(h.node('rows').children.length,0);assert.equal(h.node('details').hidden,true);assert.equal(h.node('report').value,'');
 h.node('example').listeners.click();h.node('source').value='1\nwrong';h.run();assert.match(h.node('status').textContent,/第 2 行/);assert.equal(h.node('total').textContent,'尚未计算');assert.equal(h.node('rows').children.length,0);
 h.node('clear').listeners.click();assert.equal(h.node('source').value,'');assert.equal(h.node('source').focused,true);
});
test('copy includes the full report, supports selected-text fallback and ignores stale completion',async()=>{
 let copied;const h=harness({async writeText(v){copied=v;}});h.node('example').listeners.click();await h.node('copy').listeners.click();assert.equal(copied,h.node('report').value);assert.equal(h.node('report').selected,true);assert.match(h.node('status').textContent,/已复制/);
 const fallback=harness();fallback.node('example').listeners.click();await fallback.node('copy').listeners.click();assert.match(fallback.node('status').textContent,/手动复制/);
 for(const reject of [true,false]){let done;const h=harness({writeText(){return new Promise((ok,fail)=>done=reject?fail:ok);}});h.node('example').listeners.click();const pending=h.node('copy').listeners.click();h.node('clear').listeners.click();done();await pending;assert.equal(h.node('status').textContent,'已清空。');}
});
test('standalone runtime has no network, storage, external scripts or HTML interpolation',()=>{
 assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=/i.test(html));assert.ok(!/innerHTML|localStorage|sessionStorage|\bfetch\b|XMLHttpRequest|console\./.test(core+ui));assert.ok(/id="report" readonly/.test(html));
});
