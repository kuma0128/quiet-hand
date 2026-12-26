// Optional local presenter. The only stream created here comes from a new
// canvas. Its only image source is the chart drawn by the app, never a camera.
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const length = 24;
  const label = byId('film-status');
  const clip = byId('film-play');
  const link = byId('film-save');
  const type = ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm']
    .find(mime => globalThis.MediaRecorder?.isTypeSupported(mime));
  if (!type || !HTMLCanvasElement.prototype.captureStream) return;

  let current = null;
  let url = '';
  let generation = 0;

  function interrupt() {
    if (!current) return;
    const r = current;
    current = null;
    r.cancelled = true;
    clearInterval(r.timer);
    if (r.recorder?.state === 'recording') r.recorder.stop();
    for (const track of r.stream?.getTracks() || []) track.stop();
    r.parts.length = 0;
  }

  function discard() {
    generation++;
    interrupt();
    clip.pause();
    clip.removeAttribute('src');
    clip.load();
    link.removeAttribute('href');
    link.removeAttribute('download');
    if (url) URL.revokeObjectURL(url);
    url = '';
    byId('film-review').hidden = true;
    byId('film-info').textContent = '';
    label.textContent = '';
    label.hidden = true;
  }

  function paint(g, demo, trace, data, time) {
    const bg = '#0b2b28', dim = '#a6c4b6', gold = '#ffcf7a', white = '#fff7e6';
    g.fillStyle = bg;
    g.fillRect(0,0,1280,720);
    const text = (s,x,y,font,color=white) => {
      g.fillStyle = color;
      g.font = font;
      g.fillText(s,x,y);
    };
    const line = (x,y,w,h,color) => {
      g.fillStyle = color;
      g.fillRect(x,y,w,h);
    };
    const number = n => String(n).padStart(2,'0');
    const words = data.state === 'ready' ? (data.lit ? 'Cue now' : 'Following the signal') : 'Cue withheld';
    text('Quiet Hand',62,78,'44px Georgia');
    text(demo ? 'SIMULATED BREATHING' : 'LIVE   /   PRESAGE SMARTSPECTRA',444,72,'bold 26px Consolas',gold);
    text('00:'+number(Math.floor(time)),1110,75,'32px Consolas',dim);
    line(64,106,1150,2,'#356158');
    text(words,62,220,'68px Georgia');
    text(demo ? 'Generated trace. No camera or SDK.' : 'Chest movement from the SmartSpectra Node SDK',
      64,281,'30px Segoe UI',dim);
    g.beginPath();
    g.arc(1110,219,74,0,Math.PI*2);
    g.fillStyle = data.lit ? gold : '#143a32';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = data.lit ? gold : '#609c85';
    g.stroke();
    line(63,341,1152,173,'#081e1b');
    if (trace.width && trace.height) g.drawImage(trace,64,342,1150,171);
    text('Last 20 seconds',64,558,'26px Segoe UI',dim);
    text('Shading marks the estimated pauses.',379,558,'26px Segoe UI',dim);
    text('Cues offered   '+data.offered,64,643,'bold 31px Segoe UI',gold);
    text('Inside a pause   '+data.landed+' / '+data.checked+' checked',562,643,'bold 31px Segoe UI',white);
    line(64,688,1150,4,'#396158');
    line(64,688,1150*Math.min(1,time/length),4,gold);
  }

  function start({demo, trace, read, complete, failed}) {
    // A wrong canvas reference fails closed. A caller never supplies a stream.
    if (current || url || trace !== byId('trace') || !(trace instanceof HTMLCanvasElement)) {
      failed();
      return;
    }
    const r = {parts:[], cancelled:false, generation};
    current = r;
    try {
      const page = document.createElement('canvas');
      page.width = 1280;
      page.height = 720;
      const g = page.getContext('2d',{alpha:false});
      paint(g,demo,trace,read(),0);
      r.stream = page.captureStream(24);
      const recorder = new MediaRecorder(r.stream,{mimeType:type,videoBitsPerSecond:3000000});
      r.recorder = recorder;
      recorder.ondataavailable = event => {
        if (!r.cancelled && r.generation === generation && event.data.size) r.parts.push(event.data);
      };
      recorder.onerror = () => {
        if (r !== current) return;
        interrupt();
        failed();
      };
      recorder.onstop = () => {
        if (r === current) {
          interrupt();
          failed();
          return;
        }
        if (r.cancelled || r.generation !== generation) return;
        const review=byId('film-review');
        review.hidden = false;
        if (!r.parts.length) {
          byId('film-info').textContent = 'The encoder produced no video. There is nothing to save.';
          link.hidden = clip.hidden = true;
          return;
        }
        url = URL.createObjectURL(new Blob(r.parts,{type:'video/webm'}));
        r.parts.length = 0;
        link.href = clip.src = url;
        link.download = demo ? 'Quiet-Hand-simulation.webm' : 'Quiet-Hand-chart.webm';
        link.hidden = clip.hidden = false;
        byId('film-info').textContent = demo
          ? 'This is a simulated rehearsal. No live measurements were used.'
          : 'This clip shows your breathing pattern. Review it before saving or sharing.';
      };
      label.hidden = false;
      const began = performance.now();
      recorder.start(1000);
      r.timer = setInterval(() => {
        if (r !== current) return;
        try {
          const time = (performance.now()-began)/1000;
          paint(g,demo,trace,read(),time);
          const message = 'Recording chart only · '+Math.max(0,Math.ceil(length-time))+' s left · Esc discards this take';
          if (label.textContent !== message) label.textContent = message;
          if (time >= length) {
            clearInterval(r.timer);
            recorder.stop();
            for (const track of r.stream.getTracks()) track.stop();
            current = null;
            complete();
          }
        } catch {
          interrupt();
          failed();
        }
      },1000/24);
    } catch {
      interrupt();
      failed();
    }
  }

  byId('film-demo').hidden = false;
  byId('film-option').hidden = false;
  globalThis.chartClip = Object.freeze({start,discard,interrupt});
  window.addEventListener('pagehide',discard);
})();
