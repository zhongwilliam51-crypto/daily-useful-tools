import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./battery-runtime.html',import.meta.url),'utf8');
const core=html.match(/<script id="battery-runtime-core">([\s\S]*?)<\/script>/)[1],ui=html.match(/<script id="battery-runtime-ui">([\s\S]*?)<\/script>/)[1];
const {batteryRuntime:runtime,batteryDuration:duration,batteryReport:report}=runInNewContext(core+'\n({batteryRuntime,batteryDuration,batteryReport})');
const example={capacity:'20000',unit:'mah',voltage:'3.7',power:'10',usable:'80'};
test('converts mAh with its nominal voltage and applies usable energy exactly once',()=>{
 const r=runtime(example);assert.equal(r.ratedWh,74);assert.equal(r.availableWh,59.2);assert.equal(r.hours,5.92);assert.equal(duration(r.seconds),'约 5 小时 55 分钟 12 秒');
 const full=runtime({...example,usable:'100'});assert.equal(full.hours,7.4);
});
test('Wh mode gives the same result and ignores irrelevant or empty voltage',()=>{
 for(const voltage of ['',undefined,'not a voltage']){const r=runtime({...example,unit:'wh',capacity:'74',voltage});assert.equal(r.ratedWh,74);assert.equal(r.hours,5.92);}
});
test('validates decimal inputs, ranges and units without accepting scientific or grouped notation',()=>{
 assert.equal(runtime({...example,capacity:' 020000.0000 '}).ratedWh,74);
 for(const value of ['',null,'-1','NaN','Infinity','2e4','20,000','1.00001','1.','.5'])assert.throws(()=>runtime({...example,capacity:value}));
 for(const [field,values] of Object.entries({power:['0','0.0099','1000000.0001'],voltage:['0.0999','1000.0001'],usable:['0','0.9999','100.0001'],capacity:['0','1000000001']}))for(const value of values)assert.throws(()=>runtime({...example,[field]:value}));
 for(const unit of ['',null,'Wh','ah'])assert.throws(()=>runtime({...example,unit}));assert.throws(()=>runtime(null));
});
test('accepts exact bounds and refuses normalized energy above the cap',()=>{
 assert.ok(runtime({...example,capacity:'0.0001',voltage:'0.1',power:'1000000',usable:'1'}).hours>0);
 assert.equal(runtime({...example,unit:'wh',capacity:'1000000',power:'0.01',usable:'100'}).hours,100000000);
 assert.throws(()=>runtime({...example,unit:'wh',capacity:'1000000.0001'}));
 assert.equal(runtime({...example,capacity:'1000000000',voltage:'1'}).ratedWh,1000000);assert.throws(()=>runtime({...example,capacity:'1000000000',voltage:'1.0001'}),/换算后/);
});
test('duration formatting handles subsecond values, rounding carries and long durations',()=>{
 assert.equal(duration(.4),'少于 1 秒');assert.equal(duration(1),'约 1 秒');assert.equal(duration(59.6),'约 1 分钟');assert.equal(duration(3599.6),'约 1 小时');assert.equal(duration(86400+3661),'约 1 天 1 小时 1 分钟 1 秒');
 assert.match(duration(360000000000),/天/);for(const n of [0,-1,NaN,Infinity,360000000001])assert.throws(()=>duration(n));
});
test('500 independent integer energy cases preserve units and energy-power-time conservation',()=>{
 for(let i=1;i<=500;i++){const mah=100+i*137,volts=1+i%20,watts=1+i%90,percent=1+i%100,raw={unit:'mah',capacity:String(mah),voltage:String(volts),power:String(watts),usable:String(percent)},r=runtime(raw),expectedNumerator=mah*volts*percent;assert.ok(Math.abs(r.availableWh-expectedNumerator/100000)<1e-9);assert.ok(Math.abs(r.hours*watts-r.availableWh)<1e-9);const w=runtime({...raw,unit:'wh',capacity:String(mah*volts/1000)});assert.ok(Math.abs(r.hours-w.hours)<1e-9);}
});
test('increasing capacity or reducing load changes runtime proportionally',()=>{
 const r=runtime(example);assert.equal(runtime({...example,capacity:'40000'}).hours,r.hours*2);assert.equal(runtime({...example,power:'20'}).hours,r.hours/2);assert.equal(runtime({...example,usable:'40'}).hours,r.hours/2);
});
test('copied report includes every assumption, units, calculated duration and limitation',()=>{
 const s=report(runtime(example));for(const text of ['74 Wh','59.2 Wh（80%）','10 W','5 小时 55 分钟 12 秒','实际时间可能不同'])assert.ok(s.includes(text));
});
function harness(clipboard){const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',disabled:false,textContent:'',listeners:{},addEventListener(t,fn){this.listeners[t]=fn;},focus(){this.focused=true;},select(){this.selected=true;}});return nodes.get(id);};for(const [id,value] of Object.entries(example))node(id).value=value;runInNewContext(core+'\n'+ui,{document:{getElementById:node},navigator:{clipboard}});return {node,run:()=>node('calculate').listeners.click()};}
test('UI shows the computed values and clears old results on each input change',()=>{
 const h=harness();h.run();assert.equal(h.node('duration').textContent,'约 5 小时 55 分钟 12 秒');assert.equal(h.node('rated').textContent,'74 Wh');assert.equal(h.node('available').textContent,'59.2 Wh');assert.equal(h.node('copy').disabled,false);
 for(const id of ['capacity','voltage','power','usable']){h.run();h.node(id).listeners.input();assert.equal(h.node('report').value,'');assert.equal(h.node('copy').disabled,true);assert.equal(h.node('duration').textContent,'尚未计算');}
});
test('unit switch disables voltage, keeps literal capacity and invalidates prior result',()=>{
 const h=harness();h.run();h.node('unit').value='wh';h.node('unit').listeners.change();assert.equal(h.node('voltage').disabled,true);assert.equal(h.node('capacity').value,'20000');assert.equal(h.node('report').value,'');assert.match(h.node('status').textContent,/核对容量/);
 h.node('capacity').value='74';h.run();assert.equal(h.node('rated').textContent,'74 Wh');h.node('unit').value='mah';h.node('unit').listeners.change();assert.equal(h.node('voltage').disabled,false);
});
test('invalid input never leaves stale output and example/clear restore expected focus and fields',()=>{
 const h=harness();h.run();h.node('power').value='0';h.run();assert.equal(h.node('report').value,'');assert.equal(h.node('copy').disabled,true);assert.match(h.node('status').textContent,/无法计算/);
 h.node('example').listeners.click();assert.equal(h.node('power').value,'10');assert.equal(h.node('duration').textContent,'约 5 小时 55 分钟 12 秒');h.node('clear').listeners.click();for(const id of ['capacity','voltage','power','usable'])assert.equal(h.node(id).value,'');assert.equal(h.node('capacity').focused,true);
});
test('copy sends the complete report, falls back to manual selection and ignores stale completions',async()=>{
 let copied;const h=harness({async writeText(value){copied=value;}});h.run();await h.node('copy').listeners.click();assert.equal(copied,h.node('report').value);assert.equal(h.node('report').selected,true);assert.match(h.node('status').textContent,/已复制/);
 const fallback=harness();fallback.run();await fallback.node('copy').listeners.click();assert.match(fallback.node('status').textContent,/手动复制/);
 for(const reject of [true,false]){let done;const h=harness({writeText(){return new Promise((ok,fail)=>done=reject?fail:ok);}});h.run();const pending=h.node('copy').listeners.click();h.node('clear').listeners.click();done();await pending;assert.equal(h.node('status').textContent,'已清空。');}
});
test('standalone page makes no network or storage requests and uses plain text outputs',()=>{
 assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=/i.test(html));assert.ok(!/innerHTML|localStorage|sessionStorage|\bfetch\b|XMLHttpRequest|console\./.test(core+ui));assert.ok(/id="report" readonly/.test(html));
});
