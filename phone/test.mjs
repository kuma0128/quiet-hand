// All samples and keys are artificial. No native capture or network is used.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {Chart,inspectFrame,startOptions} from './session.mjs';
import {channel,pair,CONTROL,FRAME,json,decode} from './channel.mjs';
import {QuietEngine} from '../src/engine.js';
import {BreathSim} from '../src/demo-source.js';
import {seeded} from '../test/seeded.js';

const consent={type:'begin',adult:true,agree:true,record:false};
const sine=(i)=>({t:101+i*.05,v:3+Math.sin(i*.07),stable:true});
const live=()=>Array.from({length:480},(_,i)=>sine(i+1));

test('The camera agreement and recording choice are independent',()=>{
  assert.deepEqual(startOptions(consent),{record:false});
  assert.deepEqual(startOptions({...consent,record:true}),{record:true});
  for(const change of [{adult:false},{adult:1},{agree:'yes'},{agree:false},{record:undefined},
    {type:'save'},{file:'x'},{key:'unwanted'},{image:'unwanted'}]){
    assert.throws(()=>startOptions({...consent,...change}));
  }
});

test('Fresh ephemeral session carries binary images and reply controls in order',()=>{
  const desktop=pair(),phone=pair();
  const inbound=channel(desktop,phone.publicKey,true);
  const outbound=channel(phone,desktop.publicKey,false);
  for(let i=1;i<500;i++){
    const [kind,data]=inbound.open(outbound.seal(FRAME,Uint8Array.of(i%255,2,3)));
    assert.equal(kind,FRAME);
    assert.deepEqual([...data],[i%255,2,3]);
    const [event,body]=outbound.open(inbound.seal(CONTROL,json({sequence:i})));
    assert.equal(event,CONTROL);
    assert.deepEqual(decode(body),{sequence:i});
  }
  inbound.clear();outbound.clear();
  assert.throws(()=>outbound.seal(CONTROL,json({type:'stop'})));
});

test('Frame numbers are microseconds and strictly increasing, including sliced buffers',()=>{
  const image=Buffer.alloc(121).subarray(5);
  image.set([255,216],8);image.set([255,217],image.length-2);
  image.writeDoubleBE(3500000);
  assert.equal(inspectFrame(image,1000000),3500000);
  assert.throws(()=>inspectFrame(image,3500000));
  image.writeDoubleBE(3800000.5);
  assert.throws(()=>inspectFrame(image,3500000));
  image.writeDoubleBE(3900000);
  image[image.length-1]=0;
  assert.throws(()=>inspectFrame(image,3500000));
});

test('No record without enough distinct, stable, time-ordered evidence',()=>{
  assert.throws(()=>new Chart(NaN));
  for(const points of [[],live().slice(0,120),live().map(s=>({...s,stable:0})),
       live().map(s=>({...s,v:1})),live().map(s=>({...s,v:Infinity})),live().reverse()]){
    const chart=new Chart(101);
    chart.add(points);
    assert.equal(chart.result(),null);
  }
});

test('Only relative chart heights, display times and cues can be saved',()=>{
  const graph=new Chart(101);
  graph.add([{t:0,v:0,stable:true},...live().map(p=>({...p,unrelated:'discarded'})),sine(481)]);
  graph.add(live());
  graph.cue(.5,.12);graph.cue(11.2,.45);
  for(const [time,width] of [[.7,1],[24,.2],[-1,.3],[NaN,.5],[2,NaN]])graph.cue(time,width);
  const clip=graph.result();
  assert.deepEqual(Object.keys(clip).sort(),['cues','lengthMs','schema','source','trace']);
  assert.deepEqual(clip.cues,[[500,120],[11200,450]]);
  assert.equal(clip.lengthMs,24000);
  assert.equal(clip.trace.length,480);
  assert.equal(clip.trace.at(0)[0],50);
  assert.equal(clip.trace.at(-1)[0],24000);
  assert.equal(Math.min(...clip.trace.map(p=>p[1])),0);
  assert.equal(Math.max(...clip.trace.map(p=>p[1])),10000);
  assert.ok(clip.trace.every(p=>p.length===2&&p.every(Number.isInteger)));
});

test('A signal outage invalidates the taps being learned',()=>{
  const e=new QuietEngine();
  e.ingest([sine(1)],101.5);
  e.addTap(101.6);e.addTap(104);
  e.ingest([sine(100)],106.5);
  assert.equal(e.taps.length,0);
});

test('Staggered phone packets reproduce calibration and sample-aligned cues',()=>{
  const sim=new BreathSim({period:4.4,rng:seeded(61)});
  const engine=new QuietEngine();
  let sent=0,needle=0,preview=false,chart=null,zero=Infinity,checking=false,offered=0;
  for(let i=1;i<=2600;i++){
    const wall=i/20;
    if(i%3===0){
      const data=[];
      while(sent<wall-.58){
        const v=sim.at(sent);
        data.push({t:sent+1000,v,stable:true});
        sent+=1/30;
      }
      engine.ingest(data,wall);chart?.add(data);
    }
    sim.at(wall);
    const state=engine.status(wall);
    if(!checking&&state==='calibrate'&&wall>=22){
      if(sim.cycles.some(c=>c.empty>needle&&c.empty<=wall))engine.addTap(wall);
      const fit=engine.tryCalibrate(wall,{review:true});
      if(fit){assert.equal(fit.ok,true);checking=true}
    }
    needle=wall;
    if(!checking||state!=='ready')continue;
    if(preview&&!chart){chart=new Chart(engine.newest);zero=wall}
    const result=engine.tick(wall,{preview:!preview});
    if(result){
      if(!preview)preview=true;
      else {chart.cue(engine.toSample(wall)-chart.zero,result.seconds);offered++}
    }
    if(wall-zero>=24)break;
  }
  assert.ok(chart&&preview);
  const data=chart.result();
  assert.ok(data&&data.cues.length>=3&&data.cues.length===offered);
  assert.deepEqual(data.cues.map(([ms])=>ms),engine.cues.map(v=>Math.round((v.t-chart.zero)*1000)));
});

test('The phone exposes all controls to the script, no API field, and defaults to off',()=>{
  const text=f=>readFileSync(new URL(f,import.meta.url),'utf8');
  const html=text('phone.html'),logic=text('client.mjs');
  for(const [,id] of logic.matchAll(/\$\('([\w-]+)'\)/g))assert.equal(html.split('id="'+id+'"').length,2,id);
  assert.ok(!html.includes('type="password"'));
  assert.equal((html.match(/<input\b/g)||[]).length,3);
  assert.ok(!/<input[^>]+\bchecked\b/.test(html));
  assert.match(html,/<button id="start"[^>]+disabled/);
  assert.match(logic,/getUserMedia\(\{audio:false/);
  assert.doesNotMatch(logic,/localStorage|sessionStorage|indexedDB|postMessage|MediaRecorder/);
});
