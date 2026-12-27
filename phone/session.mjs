// A clip contains timestamps and *relative* chart heights from this session only.
// No network body can be passed to a file writer. No audio or image is recorded.
export const duration = 24;
export function startOptions(m) {
  if (m.type!=='begin' || m.adult!==true || m.agree!==true ||
      typeof m.record!=='boolean' || Object.keys(m).some(k=>!['type','adult','agree','record'].includes(k))) {
    throw Error('Consent required');
  }
  return {record:m.record};
}

export class Chart {
  constructor(zero) {
    if(!Number.isFinite(zero))throw Error('No measurements');
    this.zero=zero;this.pts=[];this.tones=[];this.last=zero;
  }
  add(samples) {
    for(const p of samples) {
      const dt=p.t-this.zero;
      if(p.stable!==true || !Number.isFinite(p.v) || !Number.isFinite(dt) ||
        dt<0 || dt>duration || p.t<=this.last || this.pts.length>=1800)continue;
      this.pts.push([Math.round(1000*dt),p.v]);this.last=p.t;
    }
  }
  cue(time,width) {
    if(time>=0&&time<duration&&width>=.1&&width<=.6&&this.tones.length<24)
      this.tones.push([Math.round(time*1000),Math.round(width*1000)]);
  }
  result() {
    if(this.pts.length<40||this.pts.at(-1)[0]-this.pts[0][0]<12000)return null;
    const ys=this.pts.map(p=>p[1]),lo=Math.min(...ys),hi=Math.max(...ys);
    if(!(hi>lo&&Number.isFinite(hi-lo)))return null;
    return {schema:1,source:'Presage SmartSpectra Node SDK 3.5.0',lengthMs:duration*1000,
      trace:this.pts.map(([t,v])=>[t,Math.round(10000*(v-lo)/(hi-lo))]),cues:this.tones};
  }
}

export function inspectFrame(bytes,prev) {
  if(bytes.length<80||bytes.length>240000||bytes[8]!==255||bytes[9]!==216||
      bytes.at(-2)!==255||bytes.at(-1)!==217)throw Error('Bad image');
  const time=new DataView(bytes.buffer,bytes.byteOffset,8).getFloat64(0);
  if(!Number.isSafeInteger(time)||time<=prev||time<=0)throw Error('Bad timing');
  return time;
}
