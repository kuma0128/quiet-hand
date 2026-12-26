import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mapMetrics} from '../src/live-map.js';
import {LiveSource} from '../src/live-source.js';

// Use the installed SDK's public protobuf encoder and decoder on synthetic data.
// No native SDK, capture or credentials are involved in this test.
const {Metrics,decodeMetrics}=createRequire(import.meta.url)('@smartspectra/node-sdk/messages');

test('a real 3.5.0 wire packet of synthetic readings survives the adapter',async()=>{
  const trace=[{timestamp:1750000000000000,value:-.125,stable:true},
               {timestamp:1750000000033333,value:.25,stable:false}];
  const data=Metrics.encode({breathing:{upperTrace:trace,rate:[{timestamp:trace[0].timestamp,
    value:12.5,stable:true,confidence:73}]}}).finish();
  const events=[];
  let packet;
  class Transport {
    on(name,callback) {if(name==='metrics')packet=callback;}
    async start(){}
    async stop(){}
    destroy(){}
  }
  const source=new LiveSource({Sdk:Transport, decode:decodeMetrics,clock:()=>11,
    consent:{adult:true,agree:true},onEvent:event=>events.push(event)});
  await source.start();
  packet(Uint8Array.from(data));
  assert.equal(events.length,2);
  assert.deepEqual(events[0],{type:'samples',wall:11,
    samples:[{t:1750000000,v:-.125,stable:true},{t:1750000000.033333,v:.25,stable:false}]});
  assert.deepEqual(events[1],{type:'rate',value:12.5,stable:true,confidence:73});
  await source.stop();
  packet(data);
  assert.equal(events.length,2);
});

test('an ill-formed reading never appears as a confident rate',()=>{
  for (const [value,confidence] of [[12,44.99],[12,101],[NaN,85],[12,NaN],[undefined,81]]) {
    assert.equal(mapMetrics({breathing:{rate:[{value,confidence,stable:true}]}}).rate.stable,false);
  }
  assert.equal(mapMetrics({breathing:{rate:[{value:17,confidence:45,stable:true}]}}).rate.stable,true);
});
