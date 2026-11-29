import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('./screen-check.html',import.meta.url),'utf8');
const core=html.match(/<script id="screen-check-core">([\s\S]*?)<\/script>/)[1];
const ui=html.match(/<script id="screen-check-ui">([\s\S]*?)<\/script>/)[1];
const {screenColor:color,moveScreenColor:move,screenKeyAction:action}=runInNewContext(core+'\n({screenColor,moveScreenColor,screenKeyAction})');

test('uses six exact solid RGB colors in the documented order and rejects invalid indexes',()=>{
 assert.deepEqual(Array.from({length:6},(_,i)=>[color(i).name,color(i).hex]),[['白色','#ffffff'],['黑色','#000000'],['红色','#ff0000'],['绿色','#00ff00'],['蓝色','#0000ff'],['灰色','#808080']]);
 for(const bad of [-1,6,0.5,'1',NaN,Infinity,null])assert.throws(()=>color(bad));
});
test('previous and next wrap around the palette without skipping colors',()=>{
 let i=0;const forward=[];for(let n=0;n<6;n++){i=move(i,1);forward.push(i);}assert.deepEqual(forward,[1,2,3,4,5,0]);
 const backward=[];for(let n=0;n<6;n++){i=move(i,-1);backward.push(i);}assert.deepEqual(backward,[5,4,3,2,1,0]);
 for(const bad of [0,2,-2,NaN,'1'])assert.throws(()=>move(0,bad));
});
test('keyboard mapping supports direct selection while preserving modified shortcuts and button activation',()=>{
 for(let i=1;i<=6;i++)assert.equal(action({key:String(i)}).index,i-1);
 assert.equal(action({key:'ArrowLeft'}).delta,-1);assert.equal(action({key:'ArrowRight'}).delta,1);
 assert.equal(action({key:' '}).type,'move');assert.equal(action({key:' ',onButton:true}),null);
 assert.equal(action({key:'Escape'}).type,'finish');assert.equal(action({key:'H'}).type,'controls');
 for(const property of ['ctrlKey','metaKey','altKey','repeat','isComposing'])assert.equal(action({key:'ArrowRight',[property]:true}),null);
 for(const key of ['0','7','Enter','a'])assert.equal(action({key}),null);
});
function harness(){
 const nodes=new Map(),events={},windowEvents={},classes=new Set();let seq=0;
 const doc={title:'Original title',activeElement:null,getElementById:node,createElement:()=>node('created'+seq++),addEventListener(t,fn){events[t]=fn;},body:{classList:{add:v=>classes.add(v),remove:v=>classes.delete(v)}}};
 function node(id){if(!nodes.has(id))nodes.set(id,{tagName:'DIV',hidden:false,inert:false,style:{},attrs:{},children:[],listeners:{},textContent:'',addEventListener(t,fn){this.listeners[t]=fn;},setAttribute(k,v){this.attrs[k]=v;},append(...items){this.children.push(...items);},focus(){doc.activeElement=this;}});return nodes.get(id);}
 for(const id of ['start','previous','next','hide','finish'])node(id).tagName='BUTTON';
 runInNewContext(core+'\n'+ui,{document:doc,window:{addEventListener(t,fn){windowEvents[t]=fn;}}});
 return {node,doc,classes,windowEvents,key(key,extra={}){let prevented=false;events.keydown({key,target:doc.activeElement,preventDefault(){prevented=true;},...extra});return prevented;}};
}
test('entering and leaving isolates the dialog and restores page focus, scrolling and title',()=>{
 const h=harness();h.node('start').listeners.click();assert.equal(h.node('screen').hidden,false);assert.equal(h.node('main').inert,true);assert.ok(h.classes.has('checking'));assert.equal(h.doc.activeElement,h.node('screen'));
 h.node('next').listeners.click();assert.equal(h.doc.title,'黑色 · 屏幕纯色检查');
 h.node('finish').listeners.click();assert.equal(h.node('screen').hidden,true);assert.equal(h.node('main').inert,false);assert.ok(!h.classes.has('checking'));assert.equal(h.doc.activeElement,h.node('start'));assert.equal(h.doc.title,'Original title');
 assert.equal(h.key('ArrowRight'),false);assert.equal(h.node('screen').style.backgroundColor,'#000000');
});
test('all six keys change the entire screen color, visible label and accessible announcement together',()=>{
 const h=harness();h.node('start').listeners.click();
 for(let i=0;i<6;i++){assert.equal(h.key(String(i+1)),true);assert.equal(h.node('screen').style.backgroundColor,color(i).hex);assert.match(h.node('color-label').textContent,new RegExp(color(i).name));assert.equal(h.node('announcement').textContent,h.node('color-label').textContent);assert.match(h.node('screen').attrs['aria-label'],new RegExp(color(i).name));}
 const buttons=h.node('palette').children;assert.equal(buttons.filter(b=>b.attrs['aria-pressed']==='true').length,1);assert.equal(buttons[5].attrs['aria-pressed'],'true');
});
test('hiding removes the whole toolbar and touching only the background restores it without changing color',()=>{
 const h=harness();h.node('start').listeners.click();h.node('hide').listeners.click();assert.equal(h.node('controls').hidden,true);assert.equal(h.doc.activeElement,h.node('screen'));
 h.node('screen').listeners.click({target:h.node('screen')});assert.equal(h.node('controls').hidden,false);
 h.node('screen').listeners.click({target:h.node('next')});assert.equal(h.node('controls').hidden,false);
 h.key('h');assert.equal(h.node('controls').hidden,true);assert.equal(h.node('screen').style.backgroundColor,'#ffffff');h.key('Escape');assert.equal(h.node('screen').hidden,true);
});
test('Tab stays inside the toolbar, reveals hidden controls and preserves Space on real buttons',()=>{
 const h=harness();h.node('start').listeners.click();h.key('Tab');assert.equal(h.doc.activeElement,h.node('previous'));
 h.key('Tab',{shiftKey:true});assert.equal(h.doc.activeElement,h.node('finish'));h.key('Tab');assert.equal(h.doc.activeElement,h.node('previous'));
 assert.equal(h.key(' '),false);assert.equal(h.node('screen').style.backgroundColor,'#ffffff');
 h.key('h');h.key('Tab');assert.equal(h.node('controls').hidden,false);assert.equal(h.doc.activeElement,h.node('previous'));
});
test('initial palette selection is retained on re-entry and page departure always ends checking',()=>{
 const h=harness();h.node('palette').children[2].listeners.click();assert.equal(h.node('selection').textContent,'当前选择：红色');h.node('start').listeners.click();assert.equal(h.node('screen').style.backgroundColor,'#ff0000');
 h.windowEvents.pagehide();assert.equal(h.node('screen').hidden,true);assert.equal(h.node('main').inert,false);h.node('start').listeners.click();assert.equal(h.node('screen').style.backgroundColor,'#ff0000');
});
test('does not auto-cycle, fetch data or use device access, and covers the viewport using fixed positioning',()=>{
 assert.ok(html.includes("connect-src 'none'"));assert.ok(!/<script[^>]+src=/i.test(html));assert.ok(!/\b(?:setTimeout|setInterval|requestAnimationFrame|fetch|localStorage|getUserMedia)\b/.test(core+ui));
 assert.match(html,/#screen\{position:fixed;inset:0;/);assert.match(html,/\[hidden\]\{display:none!important\}/);
});
