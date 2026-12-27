// A private session behind an email-restricted test tunnel. No other local service is served.
import {createServer} from 'node:http';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {WebSocketServer} from 'ws';
import {json,decode,channel,pair,CONTROL,FRAME,MAX} from './channel.mjs';
import {Chart,inspectFrame,startOptions,duration} from './session.mjs';
import {MULTIPLE_FACES} from '../src/live-map.js';

const base=fileURLToPath(new URL('.',import.meta.url));
process.chdir(base);
const port=8155;
const origin=process.env.QUIETHAND_ORIGIN;
if(!/^https:\/\/[a-z0-9-]{6,120}\.trycloudflare\.com$/.test(origin))throw Error('Expected a dedicated email-protected origin');
const expected=new URL(origin).host;
const local='127.0.0.1:'+port;
const folder=join(process.env.LOCALAPPDATA,'QuietHand','Presage');
const files=new Map([['/',['phone.html','text/html']],['/phone.css',['phone.css','text/css']],['/phone.js',['phone.js','text/javascript']]]);
for(const [name] of files.values())if(!existsSync(name))throw Error('Run the phone build first');
if(!existsSync(join(folder,'developer.clixml')))throw Error('Desktop setup missing');
const home=createServer({maxHeaderSize:32768,requestTimeout:8000},(req,res)=>{
  const host=req.headers.host;
  const deny=()=>{res.statusCode=404;res.end()};
  if(req.socket.remoteAddress!=='127.0.0.1'||(host!==expected&&host!==local))return deny();
  const u=req.url.split('?')[0];
  if(!files.has(u)||!['GET','HEAD'].includes(req.method))return deny();
  const [f,mime]=files.get(u);
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Permissions-Policy','microphone=(), geolocation=(), camera=(self)');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; media-src 'self' blob:; img-src 'self' data:; connect-src 'self' wss://"+expected+"; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  res.setHeader('Content-Type',mime+'; charset=utf-8');
  res.end(readFileSync(f));
});
const wss=new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:MAX+17});
let current=null,starts=0;
home.on('upgrade',(req,socket,head)=>{
  if(req.socket.remoteAddress!=='127.0.0.1'||req.url!=='/camera'||req.headers.host!==expected||
    req.headers.origin!==origin||!req.headers['cf-ray']||current||[...wss.clients].filter(c=>c.readyState===1).length>2||starts>=6) {
    socket.destroy();return;
  }
  wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
});
function saveToPC(record){
  const out=join(folder,'Clips');
  mkdirSync(out,{recursive:true});
  const name='Quiet-Hand-'+new Date().toISOString().replace(/[^0-9]/g,'').slice(0,17)+'.json';
  writeFileSync(join(out,name),JSON.stringify(record),{flag:'wx',encoding:'utf8',mode:0o600});
}
wss.on('connection',ws=>{
  const localPair=pair();
  let box,worker,options,prev=-1,lastFrame=0,ready=false,available=false,closed=false;
  let latest=NaN,chart=null,record=null,began=0,waiting=0;
  let limit;
  let idle=setTimeout(()=>fail('connect'),17000);
  const watches=setInterval(()=>{
    if(ws.readyState===1)ws.ping();
    if(ready&&performance.now()-lastFrame>10000)fail('frames');
    if(record&&performance.now()-waiting>120000)fail('discarded');
  },4000);
  const transmit=(x)=>{
    if(box&&!closed&&ws.readyState===1&&ws.bufferedAmount<500000)ws.send(box.seal(CONTROL,json(x)));
  };
  const stopSdk=()=>{
    ready=false;available=false;
    if(!worker)return;
    const w=worker;worker=null;
    if(w.connected)w.send({type:'stop'},()=>{});
    const kill=setTimeout(()=>{if(w.exitCode==null&&w.signalCode==null)w.kill()},4500);
    w.once('exit',()=>clearTimeout(kill));
  };
  function close(){
    if(closed)return;
    closed=true;
    clearInterval(watches);clearTimeout(limit);clearTimeout(idle);
    stopSdk();
    if(current===ws)current=null;
    box?.clear();localPair.secretKey.fill(0);chart=null;record=null;
    if(ws.readyState<2)ws.close();
  }
  function fail(why) {
    try { transmit({type:'error',why}) } catch {}
    close();
  }
  function start(m) {
    if(current||worker||options||closed||starts>=6)return fail('busy');
    options=startOptions(m);
    current=ws;
    limit=setTimeout(()=>fail('time'),4*60000);
    clearTimeout(idle);idle=setTimeout(()=>fail('start'),40000);
    starts++;
    worker=fork(resolve(base,'sdk-worker.mjs'),[],{env:{...process.env},stdio:['ignore','ignore','ignore','ipc'],windowsHide:true,serialization:'advanced'});
    const who=worker;
    worker.on('message',msg=>{
      if(worker!==who||closed)return;
      try{
        if(msg.type==='ready'){
          clearTimeout(idle);ready=available=true;lastFrame=performance.now();transmit(msg);
        } else if(msg.type==='consumed'){available=true}
        else if(msg.type==='error'){fail(msg.why)}
        else if(msg.type==='hint'){
          if(msg.code===MULTIPLE_FACES)return fail('crowd');
          transmit(msg);
        } else if(msg.type==='trace'&&ready) {
          const samples=msg.samples.filter(p=>Number.isFinite(p.t)&&Number.isFinite(p.v)&&typeof p.stable==='boolean');
          if(!samples.length)return;
          for(const p of samples)if(!Number.isFinite(latest)||p.t>latest)latest=p.t;
          chart?.add(samples);
          transmit({type:'trace',samples});
        }
      } catch {fail('sdk')}
    });
    worker.once('exit',()=>{if(worker===who)fail('sdk')});
    worker.on('error',()=>{if(worker===who)fail('sdk')});
    worker.send({type:'begin',adult:true,consent:true},()=>{});
  }
  function action(m) {
    if(m.type==='stop'||m.type==='discard')return close();
    if(m.type==='begin'){try{return start(m)}catch{return fail('start')}}
    if(current!==ws||!options)throw Error('No session');
    if(m.type==='record'&&ready&&options.record&&!chart&&m.confirmed===true){
      chart=new Chart(latest);began=performance.now();return;
    }
    if(m.type==='cue'&&chart&&ready&&typeof m.width==='number'){
      // Position the marker on the calibrated sample clock, not packet arrival.
      const at=Number.isFinite(m.at)?m.at-chart.zero:(performance.now()-began)/1000;
      if(Math.abs(at-(performance.now()-began)/1000)<4)chart.cue(at,m.width);
      return;
    }
    if(m.type==='finish'&&ready&&chart&&performance.now()-began>=(duration-1)*1000){
      clearTimeout(limit);stopSdk();record=chart.result();chart=null;
      if(!record)return fail('short');
      waiting=performance.now();transmit({type:'review'});return;
    }
    if(m.type==='save'&&m.confirmed===true&&!ready&&record){
      try {saveToPC(record);record=null;transmit({type:'saved'});close()}catch{fail('write')}
      return;
    }
    throw Error('Invalid step');
  }
  ws.on('error',close);
  ws.on('close',close);
  ws.on('message',(buf,binary)=>{
    if(closed)return;
    try{
      if(!binary)throw Error('Binary required');
      if(!box){
        box=channel(localPair,buf,true);
        clearTimeout(idle);idle=setTimeout(()=>fail('connect'),5*60000);
        transmit({type:'hello'});return;
      }
      const [kind,body]=box.open(buf);
      if(kind===CONTROL&&body.length<=1800)return action(decode(body));
      if(kind!==FRAME||!options||current!==ws)throw Error('Bad step');
      if(!ready||!available||!worker?.connected)return;
      try{prev=inspectFrame(body,prev)}catch{return fail('packet')}
      available=false;
      lastFrame=performance.now();
      worker.send({type:'frame',time:prev,buf:Buffer.from(body.subarray(8))},()=>{});
    } catch { fail('connect') }
  });
  ws.send(localPair.publicKey);
});
home.listen(port,'127.0.0.1',()=>console.log('Private bridge bound on loopback. Live processing awaits consent.'));
const stop=()=>{for(const c of wss.clients)c.terminate();home.close();setTimeout(()=>process.exit(0),5000).unref()};
process.on('SIGINT',stop);process.on('SIGTERM',stop);
const expires=Date.parse(process.env.QUIETHAND_UNTIL||'');
const ttl=Number.isFinite(expires)?expires-Date.now():17*60*60000;
if(!(ttl>0&&ttl<=17*60*60000))throw Error('Invalid expiration time');
setTimeout(stop,ttl).unref();
