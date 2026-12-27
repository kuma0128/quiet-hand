// Runs in its own process so all native resources go away on shutdown.
// No frame, native message, credential or derived sample is logged.
import {SmartSpectraSDK, FrameTransform, PixelFormat, SmartSpectraLogLevel} from '@smartspectra/node-sdk';
import {decodeMetrics} from '@smartspectra/node-sdk/messages';
import sharp from 'sharp';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function protectedKey() {
  const bytes=execFileSync('pwsh',['-NoProfile','-NonInteractive','-File',
    fileURLToPath(new URL('./local-key.ps1',import.meta.url))],{windowsHide:true,
    stdio:['ignore','pipe','ignore'],maxBuffer:4096,timeout:10000});
  try { const key=bytes.toString('utf8');
    if(!/^\S{12,512}$/.test(key))throw Error('Check local credentials');
    return key;
  } finally { bytes.fill(0) }
}
import {mapMetrics, REQUESTED, MULTIPLE_FACES} from '../src/live-map.js';

sharp.cache(false);
sharp.concurrency(1);
const emit = payload=>{ if(process.connected) process.send(payload,()=>{}); };
let active=null, stopping=false, errors=0, invalid=0, latest=-1, busy=false;
async function off() {
  if(stopping)return;
  stopping=true;
  const sdk=active;
  active=null;
  setTimeout(()=>process.exit(0),2800).unref();
  try { await sdk?.stopAsync(); } catch {}
  try { await sdk?.destroy(); } catch {}
  process.exit(0);
}
const fail=(why)=>{if(!stopping)emit({type:'error',why});void off()};
process.once('disconnect',off);
process.on('uncaughtException',()=>fail('sdk'));
process.on('unhandledRejection',()=>fail('sdk'));
process.on('message',async m=>{
  if(stopping)return;
  if(m.type==='stop')return off();
  if(m.type==='begin'&&!active) {
    if(m.consent!==true||m.adult!==true||'key' in m)return fail('consent');
    try {
      const sdk=new SmartSpectraSDK({apiKey:protectedKey(),requestedMetrics:[...REQUESTED],
        enableAccumulatedOutput:false,enableTelemetry:false,logLevel:SmartSpectraLogLevel.kNone});
      active=sdk;
      sdk.on('error',code=>fail(code===2?'key':code===4?'credit':code===13?'access':code===14?'slow':'sdk'));
      sdk.on('validationStatus',code=>{
        if(code===MULTIPLE_FACES)return fail('crowd');
        if(active===sdk)emit({type:'hint',code});
      });
      sdk.on('metrics',b=>{
        if(active!==sdk)return;
        try {
          const {samples}=mapMetrics(decodeMetrics(b));
          if(samples.length)emit({type:'trace',samples:samples.slice(-256)});
          errors=0;
        } catch{if(++errors>=5)fail('sdk')}
      });
      sdk.useCustomInput(FrameTransform.kNone);
      sdk.start();
      if(active===sdk)emit({type:'ready'});
    } catch {fail('start')}
    return;
  }
  if(m.type!=='frame'||!active||busy||!Buffer.isBuffer(m.buf)||m.time<=latest)return;
  busy=true;latest=m.time;
  let pixels;
  try{
    const image=sharp(m.buf,{limitInputPixels:640*480,failOn:'error',sequentialRead:true});
    const {format,width,height}=await image.metadata();
    if(format!=='jpeg'||width!==480||height!==640)throw Error('size');
    const {data,info}=await image.removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
    pixels=data;
    if(info.channels!==3||info.width!==480||info.height!==640||data.length!==480*640*3)throw Error('format');
    if(active) {
       const accepted=active.sendFrame(pixels,480,640,1440,PixelFormat.kRGB,m.time);
       if(!accepted){if(++invalid>90)fail('frames')}else invalid=0;
    }
  }catch { if(++invalid>15)fail('frames') }
  finally {
    m.buf.fill(0);
    busy=false;
    if(active)emit({type:'consumed'});
  }
});
