import {QuietEngine} from '../src/engine.js';
import {Tone} from '../src/tone.js';
import {readHint, MULTIPLE_FACES} from '../src/live-map.js';
import {pair,channel,decode,json,CONTROL,FRAME,MAX} from './channel.mjs';

const $=id=>document.getElementById(id);
function say(id,t){if($(id).textContent!==t)$(id).textContent=t}
const now=()=>performance.now()/1000;
const tell=t=>say('notice',t);
const video=$('video');
const form=$('form');
const tone=new Tone();
let testOK=false;
let run=null;
const hints={
  1:'顔をカメラの中央に入れてください。',3:'顔を中央に寄せてください。',
  4:'スマホとの距離を少し変えてください。',5:'正面から明るく照らしてください。',
  6:'まぶしすぎるようです。光を弱めてください。',7:'胸の上まで映るよう、スマホを少し下に向けてください。',
  10:'カメラを調整しています。',11:'ほかのカメラアプリを閉じてください。',12:'スマホを固定してください。',
  13:'少し離れてください。',14:'少し近づいてください。',15:'もう少し下へ移動してください。',
  16:'もう少し上へ移動してください。',17:'カメラに正面を向けてください。'
};
const why={
  slow:'画像の更新が遅いため停止しました。安定したWi-Fiで、スマホの省電力モードを解除してからお試しください。',
  credit:'PC側の利用枠が不足しています。チャットでお知らせください。',
  camera:'カメラが開けません。SafariかChromeで開き、カメラを許可してください。',
  start:'PCでSmartSpectraを開始できませんでした。チャットで「開始エラー」とお知らせください。',
  consent:'ご本人が同意した場合だけ測定できます。',sdk:'SmartSpectraが停止しました。少し待ってから再度お試しください。',
  access:'このキーでは呼吸の測定が許可されていません。',key:'PC側のキーを確認する必要があります。',
  connect:'接続できませんでした。メールのリンクをSafariかChromeで開き直してください。',
  frames:'画像の送信が途切れました。通信の安定した場所でお試しください。',
  time:'4分が経過したため終了しました。',crowd:'2人以上の顔を検出したため停止しました。',
  hidden:'画面を離れたため、カメラと測定を止めました。',user:'カメラと測定を止めました。',
  short:'十分な波形が取れませんでした。顔と胸の上部が明るく映るようにしてお試しください。',
  discarded:'データは保存せずに破棄しました。',write:'PCに保存できませんでした。保存先を確認してください。',
};
function show(name) {
  for(const id of ['setup','session','finish'])$(id).hidden=id!==name;
  window.scrollTo(0,0);
}
function enable(){$('start').disabled=!!run||!testOK||!$('adult').checked||!$('agree').checked;}
function reset(){
  form.reset();show('setup');enable();
  tell(testOK?'PCと接続できます。キーの入力は不要です。':'PCとの接続を確認しています。');
}
function link(onMessage,fail) {
  const ws=new WebSocket('wss://'+location.host+'/camera');
  const key=pair();
  ws.binaryType='arraybuffer';
  let box,closed=false;
  const close=()=>{
    if(closed)return;closed=true;
    key.secretKey.fill(0);box?.clear();
    if(ws.readyState<2)ws.close();
  };
  const fault=()=>{ if(!closed){close();fail('connect')} };
  ws.onerror=fault;ws.onclose=fault;
  ws.onmessage=ev=>{
    if(closed)return;
    try{
      const bytes=new Uint8Array(ev.data);
      if(!box){
        box=channel(key,bytes,false);
        ws.send(key.publicKey);return;
      }
      const [type,body]=box.open(bytes);
      if(type!==CONTROL)throw Error('Unknown event');
      onMessage(decode(body));
    }catch{fault()}
  };
  function send(type,msg){
    if(closed||!box||ws.readyState!==1)return false;
    try{ws.send(box.seal(type,msg));return true}catch{fault();return false}
  }
  return {close,event:m=>send(CONTROL,json(m)),room:()=>!closed&&ws.bufferedAmount<110000,frame:a=>send(FRAME,a)};
}
function precheck(){
  testOK=false;enable();
  if(!isSecureContext||!navigator.mediaDevices?.getUserMedia||!window.WebSocket){
    tell('カメラを使うには、SafariかChromeでメールのリンクを開いてください。');return;
  }
  const mock=location.hostname==='127.0.0.1'&&location.port==='8155';
  if(mock){tell('レイアウト確認用です。実測には認証済みのリンクを使ってください。');return}
  if(!/^https:\/\/[a-z0-9-]{6,120}\.trycloudflare\.com$/.test(location.origin)){
    tell('PCで発行した本人用のリンクを開いてください。');return;
  }
  const reject=()=>{testOK=false;enable();tell(why.connect)};
  let timeout;
  try {
    const probe=link(m=>{
      if(m.type!=='hello')return;
      clearTimeout(timeout);probe.close();testOK=true;enable();
      tell('PCに接続できます。キーの入力は不要です。');
    },reject);
    timeout=setTimeout(()=>{probe.close();reject()},16000);
  }catch{reject()}
}

function dark(r,retain=false) {
  r.ending=true;
  clearTimeout(r.timer);clearTimeout(r.clipTimer);
  clearInterval(r.drawTimer);clearInterval(r.interval);
  for(const t of r.stream?.getTracks()??[])t.stop();
  r.stream=null;
  video.pause();video.srcObject=null;
  if(r.frame){r.frame.width=r.frame.height=1;r.frame=null}
  $('lamp').classList.remove('lit');tone.hush();
  if(retain){return}
  r.lock?.release().catch(()=>{});r.lock=null;
}
function finish(reason) {
  const r=run;if(!r)return;
  run=null;dark(r);clearTimeout(r.wait);
  r.conn?.close();
  $('save').hidden=$('discard').hidden=$('save-note').hidden=true;
  $('retry').hidden=false;$('retry').disabled=false;
  say('result',reason==='saved'?'PCに保存しました':'測定を終了しました');
  say('details',reason==='saved'?'24秒分の波形と合図だけを保存しました。公開してよければチャットに「波形公開OK」とお知らせください。':why[reason]||why.connect);
  tell('カメラはオフです。');show('finish');
  const cv=$('trace');cv.getContext('2d').clearRect(0,0,cv.width,cv.height);
}
function review(r) {
  if(run!==r)return;
  dark(r,true);clearTimeout(r.wait);r.canSave=true;
  $('save-note').hidden=$('save').hidden=$('discard').hidden=false;
  $('save').disabled=false;$('retry').hidden=true;
  say('result','24秒の波形が取れました');
  say('details','顔や音声は含まれません。2分以内に保存するか選んでください。');
  tell('カメラはオフです。');show('finish');
}
function event(r,msg){
  if(run!==r)return;
  if(msg.type==='hello'){
    if(r.ending)return;
    r.conn.event({type:'begin',adult:true,agree:true,record:r.record});
  }else if(msg.type==='ready'&&!r.ending){
    clearTimeout(r.wait);r.ready=true;
    r.interval=setInterval(()=>frame(r),32);
    r.drawTimer=setInterval(()=>step(r),50);
    step(r);
  }else if(msg.type==='trace'&&!r.ending){
    const before=r.engine.taps.length;
    r.engine.ingest(msg.samples,now());
    if(r.phase==='taps'&&before&&!r.engine.taps.length){
      r.warn='波形が途切れたため、もう一度4回お願いします。';
      r.phase='warm';
    }
  }else if(msg.type==='hint'&&!r.ending){
    if(msg.code===MULTIPLE_FACES)return finish('crowd');
    r.hint=hints[msg.code]||'';r.engine.blocked=readHint(msg.code).blocking;
    if(r.engine.blocked){tone.hush();r.lit=0}
  }else if(msg.type==='error')finish(msg.why);
  else if(msg.type==='review')review(r);
  else if(msg.type==='saved')finish('saved');
}
async function frame(r) {
  if(run!==r||r.ending||r.encoding||video.readyState<2||!r.conn.room()||!video.videoWidth)return;
  if(video.currentTime===r.lastTime)return;
  r.lastTime=video.currentTime;r.encoding=true;
  try{
    const mark=Math.round(performance.now()*1000);
    const {videoWidth:w,videoHeight:h}=video;
    const scale=Math.max(480/w,640/h);
    const sw=480/scale,sh=640/scale;
    const ctx=r.frame.getContext('2d',{alpha:false});
    ctx.drawImage(video,(w-sw)/2,(h-sh)/2,sw,sh,0,0,480,640);
    const blob=await new Promise(cb=>r.frame.toBlob(cb,'image/jpeg',.78));
    if(!blob||blob.size+8>MAX)return;
    const jpeg=new Uint8Array(await blob.arrayBuffer());
    if(run!==r||r.ending||!r.conn.room())return;
    const payload=new Uint8Array(jpeg.length+8);
    new DataView(payload.buffer).setFloat64(0,mark);
    payload.set(jpeg,8);
    r.conn.frame(payload);payload.fill(0);
  }catch{if(run===r&&!r.ending)finish('frames')}
  finally{r.encoding=false}
}
function draw(e) {
  const canvas=$('trace'),w=canvas.width,h=canvas.height,g=canvas.getContext('2d');
  const data=e.tracker.smooth,last=data.at(-1)?.t;
  g.clearRect(0,0,w,h);
  g.lineWidth=1.8;g.strokeStyle='#ccc8ba';g.setLineDash([6,12]);
  g.beginPath();g.moveTo(8,h/2);g.lineTo(w-8,h/2);g.stroke();g.setLineDash([]);
  if(!data.length)return;
  const pts=data.filter(p=>p.t>=last-12);
  const ys=pts.map(p=>p.v),lo=Math.min(...ys),diff=Math.max(...ys)-lo;
  if(!diff)return;
  g.beginPath();g.lineJoin='round';g.strokeStyle='#01695b';g.lineWidth=5;
  let prev=-1e9;
  for(const p of pts){
    const x=w-8-(last-p.t)/12*(w-16),y=24+(h-48)*(1-(p.v-lo)/diff);
    if(p.t-prev>.4)g.moveTo(x,y);else g.lineTo(x,y);
    prev=p.t;
  }
  g.stroke();
}
function step(r){
  if(run!==r||r.ending)return;
  const t=now(),e=r.engine,state=e.status(t);
  const blocked=state==='blocked'||state==='lost';
  if(state==='calibrate'&&r.phase==='warm')r.phase='taps';
  if(r.phase==='taps'&&e.taps.length===4&&state==='calibrate'){
    const fit=e.tryCalibrate(t,{review:true});
    if(fit?.ok){
      r.phase='check';r.flash=false;r.warn='';
      $('flip').hidden=false;
    } else if(fit){e.clearTaps();r.warn='波形に合いませんでした。自然な呼吸で、もう4回お願いします。'}
  }
  if(['check','live'].includes(r.phase)&&state==='ready'){
    if(r.phase==='live'&&r.record&&!r.zero){
      r.zero=t;
      if(!r.conn.event({type:'record',confirmed:true}))return finish('connect');
      r.clipTimer=setTimeout(()=>{
        if(run!==r||r.ending)return;
        dark(r,true);say('stage','波形を確認しています');tell('カメラはオフです。');
        r.wait=setTimeout(()=>{if(run===r)finish('connect')},14000);
        if(!r.conn.event({type:'finish'}))finish('connect');
      },24000);
    }
    const cue=e.tick(t,{preview:r.phase==='check'});
    if(cue){
      r.flash=true;r.lit=t+(r.phase==='check'?Math.max(.38,cue.seconds):cue.seconds);
      if(r.phase==='live'){
        tone.rest(cue.seconds);
        if(r.zero)r.conn.event({type:'cue',width:cue.seconds,at:e.toSample(t)});
      }
    }

  }
  $('lamp').classList.toggle('lit',state==='ready'&&t<r.lit);
  const tap=r.phase==='taps',check=r.phase==='check';
  $('tap').hidden=!tap;
  $('tap').disabled=state!=='calibrate'||e.taps.length>=4;
  $('confirm').hidden=!check;$('confirm').disabled=!r.flash||state!=='ready';
  $('again').hidden=!(check||(tap&&e.taps.length>0));$('flip').hidden=!check;
  const guide=state==='irregular'?'呼吸の間隔が整うまで、合図を休みます。':state==='short'?'息の切れ目が短いので、今は合図を休みます。':blocked?'胸の動きを確認できません。正面を向いてください。':'';
  say('stage',r.zero?'波形を記録中':tap?'吐き終わりに4回タップ':check?'光るタイミングを確認':r.phase==='live'?'呼吸に合わせた合図':'呼吸を読み取っています');
  const regular=tap?(e.taps.length===4?'4回のタイミングを照合中です。':r.warn||'吐き終わるたびに、下のボタンを1回押してください。'):check?'吐き終わった直後に丸く光れば「タイミングが合う」を押します。逆なら向きを変えてください。':r.phase==='live'?'呼吸の切れ目を光と音で知らせます。':'顔と胸の上部を映し、自然に何度か呼吸してください。';
  say('guide',r.hint||guide||(state==='learning'?'光が出るまで、自然に数回呼吸してください。':regular));
  say('count',tap?e.taps.length+' / 4 回':check?'光だけで確認':r.zero?Math.min(24,Math.floor(t-r.zero))+' / 24 秒':r.phase==='warm'?'準備中':'測定中');
  say('progress',r.zero?'終了後に保存を選べます':Math.ceil(Math.max(0,r.offAt-t))+' 秒で自動停止');
  draw(e);
}
async function begin(ev){
  ev.preventDefault();
  if(run||!testOK||!$('adult').checked||!$('agree').checked||document.hidden)return;
  const r={engine:new QuietEngine(),record:$('record').checked,phase:'warm',warn:'',lit:0,lastTime:-1,offAt:now()+240};
  run=r;form.reset();enable();tone.wake();
  for(const id of ['tap','again','confirm','flip'])$(id).hidden=true;
  for(const id of ['count','progress'])say(id,'');
  say('stage','カメラの準備中');say('guide','スマホを固定し、顔と胸の上部を映します。');
  tell('マイクは使いません。');show('session');
  r.timer=setTimeout(()=>{if(run===r)finish('time')},240000);
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'user'},width:{ideal:640},height:{ideal:854},frameRate:{ideal:30,max:30}}});
    if(run!==r||r.ending){stream.getTracks().forEach(t=>t.stop());return}
    r.stream=stream;
    for(const t of stream.getTracks())t.onended=()=>{if(run===r&&!r.ending)finish('camera')};
    video.srcObject=stream;video.muted=true;await video.play();
    if(run!==r||r.ending)return;
    navigator.wakeLock?.request('screen').then(lock=>{if(run===r&&!r.ending)r.lock=lock;else lock.release()}).catch(()=>{});
    r.frame=document.createElement('canvas');r.frame.width=480;r.frame.height=640;
    tell('測定中はこの画面を開いたままにしてください。');say('stage','PCに接続中');
    r.wait=setTimeout(()=>{if(run===r)finish('start')},47000);
    r.conn=link(msg=>event(r,msg),reason=>{if(run===r)finish(reason)});
  }catch{if(run===r)finish('camera')}
}
form.addEventListener('change',enable);
form.addEventListener('submit',begin);
$('stop').onclick=()=>finish('user');
$('retry').onclick=()=>{reset();precheck()};
$('tap').onclick=()=>{if(run?.phase==='taps'&&run.engine.addTap(now()))run.warn=''};
$('again').onclick=()=>{if(!run||run.zero)return;run.engine.recalibrate();run.phase='taps';run.lit=0;run.flash=false;run.warn=''};
$('flip').onclick=()=>{if(run?.phase==='check'){run.engine.flip();run.lit=0;run.flash=false}};
$('confirm').onclick=()=>{if(run?.phase==='check'&&run.flash){tone.wake();run.phase='live';run.lit=0}};
$('save').onclick=()=>{if(!run?.canSave)return;$('save').disabled=true;if(!run.conn.event({type:'save',confirmed:true}))finish('write')};
$('discard').onclick=()=>finish('discarded');
const hide=()=>{if(run)finish('hidden')};
document.addEventListener('visibilitychange',()=>{if(document.hidden)hide()});
window.addEventListener('pagehide',hide);
window.addEventListener('pageshow',e=>{if(e.persisted){reset();precheck()}});
reset();precheck();
