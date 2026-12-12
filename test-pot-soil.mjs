import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./pot-soil.html',import.meta.url),'utf8'),core=html.match(/<script id="pot-soil-core">([\s\S]*?)<\/script>/)[1],ui=html.match(/<script id="pot-soil-ui">([\s\S]*?)<\/script>/)[1];
const {potSoil:soil,soilLiters:liters,soilProfile:profile,soilReport:report}=runInNewContext(core+'\n({potSoil,soilLiters,soilProfile,soilReport})');
const example={top:'30',bottom:'20',height:'25',gap:'3',count:'2',bag:'10'};
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<=1e-10*Math.max(1,Math.abs(expected)),`${actual} vs ${expected}`);
test('cylinder reduces to circle area times filled height and bag counts straddle capacity thresholds',()=>{
 const r=soil({...example,top:'20',bottom:'20',height:'10',gap:'2',count:'1',bag:''});near(r.single,Math.PI*.8);near(r.full,Math.PI);assert.equal(r.bags,null);
 // An independently chosen bag size above/below the calculated total must straddle the ceiling.
 assert.equal(soil({...example,top:'20',bottom:'20',height:'10',gap:'2',count:'1',bag:'2.52'}).bags,1);assert.equal(soil({...example,top:'20',bottom:'20',height:'10',gap:'2',count:'1',bag:'2.51'}).bags,2);
});
test('tapered pot uses the radius at soil level rather than simply reducing full volume by height ratio',()=>{
 const r=soil(example);assert.equal(r.fillHeight,22);near(r.fillRadius,14.4);near(r.single,Math.PI*22*(100+144+207.36)/3000);near(r.total,r.single*2);assert.equal(r.bags,3);assert.ok(r.single<r.full*22/25);
});
test('zero headspace fills the full volume and inverted taper remains valid',()=>{
 const r=soil({...example,gap:'0'});near(r.single,r.full);const inverse=soil({...example,top:'20',bottom:'30'});assert.ok(inverse.single<inverse.full);assert.ok(inverse.fillRadius>10&&inverse.fillRadius<15);
});
test('validates decimal format, positive internal dimensions, count and optional bag size',()=>{
 assert.equal(soil({...example,top:' 030.00 ',bag:' '}).top,30);assert.equal(soil({...example,count:'0002'}).count,2);
 for(const field of ['top','bottom','height'])for(const value of ['0','0.09','2000.01','','-1','1e2','1,000','1.001','.5'])assert.throws(()=>soil({...example,[field]:value}));
 for(const gap of ['-1','25','26','2000.01',''])assert.throws(()=>soil({...example,gap}));
 for(const count of ['0','1001','2.0','1e2',''])assert.throws(()=>soil({...example,count}));
 for(const bag of ['0','0.09','10000.01','1.001'])assert.throws(()=>soil({...example,bag}));
});
test('accepts minimum and maximum inputs without nonfinite results or zero-rounding tiny positive volumes',()=>{
 const tiny=soil({...example,top:'0.1',bottom:'0.1',height:'0.1',gap:'0.09',count:'1',bag:'0.1'});assert.ok(tiny.single>0);assert.equal(liters(tiny.single),'少于 0.01 L');assert.equal(tiny.bags,1);
 const huge=soil({...example,top:'2000',bottom:'2000',height:'2000',gap:'0',count:'1000',bag:'0.1'});for(const key of ['single','full','total','bags'])assert.ok(Number.isFinite(huge[key]));assert.ok(Number.isSafeInteger(huge.bags));assert.equal(liters(.01),'0.01 L');
});
test('400 dimension sets agree with independent Simpson integration of the radius-squared cross section',()=>{
 for(let i=1;i<=400;i++){const top=1+i%79,bottom=1+i*7%67,height=2+i%53,gap=(i%10)/10,count=1+i%9,r=soil({top,bottom,height,gap,count,bag:'5'}),h=height-gap,base=bottom/2,slope=(top-bottom)/2/height,area=z=>Math.PI*(base+slope*z)**2;const integrated=h/6*(area(0)+4*area(h/2)+area(h))/1000;near(r.single,integrated);near(r.total,integrated*count);assert.ok(r.single<=r.full);assert.ok(r.bags*5>=r.total);assert.ok((r.bags-1)*5<r.total);}
});
test('volume scales cubically and count scales linearly without changing each pot',()=>{
 const r=soil(example),double=soil({...example,top:'60',bottom:'40',height:'50',gap:'6'});near(double.single,r.single*8);const many=soil({...example,count:'8'});near(many.single,r.single);near(many.total,r.total*4);
});
test('profile stays finite and soil level stays between the pot mouth and base across extreme proportions',()=>{
 for(const data of [example,{...example,top:'2000',bottom:'0.1',height:'0.1',gap:'0.09'},{...example,top:'0.1',bottom:'2000',height:'2000',gap:'1999.99'}]){const r=soil(data),p=profile(r);assert.ok(!/NaN|Infinity/.test(p.wall+p.soil));assert.ok(p.x1>=40-1e-9&&p.x2<=260+1e-9&&p.x1<p.x2);assert.ok(p.y>=30&&p.y<=180);}
});
test('report preserves dimensions, count, optional bag assumptions and volume limitations',()=>{
 const text=report(soil(example));for(const value of ['盆口 30 cm','盆底 20 cm','留空：3 cm','2 个','3 袋','未扣根团'])assert.ok(text.includes(value));assert.match(report(soil({...example,bag:''})),/未填写每袋容量/);
});
function harness(clipboard){const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',disabled:false,hidden:false,textContent:'',attributes:{},listeners:{},setAttribute(k,v){this.attributes[k]=v;},addEventListener(t,fn){this.listeners[t]=fn;},focus(){this.focused=true;},select(){this.selected=true;}});return nodes.get(id);};for(const [id,value] of Object.entries(example))node(id).value=value;runInNewContext(core+'\n'+ui,{document:{getElementById:node},navigator:{clipboard}});return {node,run:()=>node('calculate').listeners.click()};}
test('UI renders actual result and profile; editing any input clears all stale outputs',()=>{
 const h=harness();h.run();assert.equal(h.node('diagram').hidden,false);assert.equal(h.node('copy').disabled,false);assert.match(h.node('bags').textContent,/3 袋 × 10 L/);assert.ok(h.node('soil').attributes.points);assert.equal(h.node('level').attributes.y1,h.node('level').attributes.y2);
 for(const id of Object.keys(example)){h.run();h.node(id).listeners.input();assert.equal(h.node('report').value,'');assert.equal(h.node('copy').disabled,true);assert.equal(h.node('diagram').hidden,true);}
});
test('invalid inputs hide old profile and result, while example and clear restore predictable state',()=>{
 const h=harness();h.run();h.node('gap').value='25';h.run();assert.equal(h.node('report').value,'');assert.equal(h.node('diagram').hidden,true);assert.match(h.node('status').textContent,/无法计算/);
 h.node('example').listeners.click();assert.equal(h.node('gap').value,'3');assert.equal(h.node('diagram').hidden,false);h.node('clear').listeners.click();for(const id of Object.keys(example))assert.equal(h.node(id).value,'');assert.equal(h.node('top').focused,true);
});
test('copy sends the complete report, supports manual fallback and isolates old async results',async()=>{
 let copied;const h=harness({async writeText(value){copied=value;}});h.run();await h.node('copy').listeners.click();assert.equal(copied,h.node('report').value);assert.match(h.node('status').textContent,/已复制/);
 const fallback=harness();fallback.run();await fallback.node('copy').listeners.click();assert.equal(fallback.node('report').selected,true);assert.match(fallback.node('status').textContent,/手动复制/);
 for(const reject of [true,false]){let done;const h=harness({writeText(){return new Promise((ok,fail)=>done=reject?fail:ok);}});h.run();const pending=h.node('copy').listeners.click();h.node('clear').listeners.click();done();await pending;assert.equal(h.node('status').textContent,'已清空。');}
});
test('standalone runtime has no network, storage, external assets or HTML interpolation',()=>{
 assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=/i.test(html));assert.ok(!/innerHTML|localStorage|sessionStorage|\bfetch\b|XMLHttpRequest|console\./.test(core+ui));assert.ok(/id="report" readonly/.test(html));
});
