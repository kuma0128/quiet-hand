// An authenticated, ordered, in-memory channel inside the email-gated WSS session.
// A fresh TweetNaCl key pair is made for each end of every connection.
import nacl from 'tweetnacl';

const utf8 = new TextEncoder();
const decoder = new TextDecoder('utf-8',{fatal:true});
export const json = obj => utf8.encode(JSON.stringify(obj));
export const decode = data => JSON.parse(decoder.decode(data));
export const pair = () => nacl.box.keyPair();
export const CONTROL=1;
export const FRAME=2;
export const MAX=240000;

export function channel(local, peer, server) {
  if (peer.length!==nacl.box.publicKeyLength) throw Error('Unexpected peer');
  const shared=nacl.box.before(peer,local.secretKey);
  local.secretKey.fill(0);
  let written=0,read=0,closed=false;
  // Every key is fresh. Each direction has its own nonce space.
  function nonce(index,out) {
    const n=new Uint8Array(nacl.box.nonceLength);
    n[0]=Number(out===server);
    new DataView(n.buffer).setUint32(n.length-4,index);
    return n;
  }
  return {
    seal(kind,bytes) {
      if(closed||bytes.length>MAX||written>35000) throw Error('Inactive channel');
      const a=new Uint8Array(1+bytes.length);
      a[0]=kind; a.set(bytes,1);
      const msg=nacl.box.after(a,nonce(written++,true),shared);
      a.fill(0);return msg;
    },
    open(buf) {
      if(closed||buf.length>MAX+17||buf.length<=16||read>35000)throw Error('Unexpected packet');
      const bytes=nacl.box.open.after(buf,nonce(read,false),shared);
      if(!bytes) throw Error('Invalid packet');
      read++;
      return [bytes[0],bytes.subarray(1)];
    },
    clear() {closed=true;shared.fill(0)}
  };
}
