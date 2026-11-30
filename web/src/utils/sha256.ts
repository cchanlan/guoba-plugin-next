/** 增量 SHA-256：局域网 HTTP 无 SubtleCrypto 时也可用，不把大文件整体读入内存。 */
const K = new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2])
const rotr=(n:number,b:number)=>(n>>>b)|(n<<(32-b))
export class Sha256 {
  private h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19])
  private w=new Uint32Array(64)
  private tail=new Uint8Array(64)
  private used=0
  private length=0
  private finished=false
  private block(bytes:Uint8Array,at:number) {
    const w=this.w
    for(let i=0;i<16;i++)w[i]=((bytes[at+i*4]<<24)|(bytes[at+i*4+1]<<16)|(bytes[at+i*4+2]<<8)|bytes[at+i*4+3])>>>0
    for(let i=16;i<64;i++) {const a=w[i-15],b=w[i-2];w[i]=((rotr(a,7)^rotr(a,18)^(a>>>3))+w[i-16]+(rotr(b,17)^rotr(b,19)^(b>>>10))+w[i-7])>>>0}
    let [a,b,c,d,e,f,g,h]=this.h
    for(let i=0;i<64;i++) {const t1=(h+(rotr(e,6)^rotr(e,11)^rotr(e,25))+((e&f)^(~e&g))+K[i]+w[i])>>>0,t2=((rotr(a,2)^rotr(a,13)^rotr(a,22))+((a&b)^(a&c)^(b&c)))>>>0;h=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0}
    for(const [i,n] of [a,b,c,d,e,f,g,h].entries())this.h[i]=(this.h[i]+n)>>>0
  }
  update(bytes:Uint8Array) {
    if(this.finished)throw new Error('摘要已结束')
    this.length+=bytes.length
    let at=0
    if(this.used){const n=Math.min(64-this.used,bytes.length);this.tail.set(bytes.subarray(0,n),this.used);this.used+=n;at+=n;if(this.used===64){this.block(this.tail,0);this.used=0}}
    while(at+64<=bytes.length){this.block(bytes,at);at+=64}
    if(at<bytes.length){this.tail.set(bytes.subarray(at),0);this.used=bytes.length-at}
    return this
  }
  digest() {
    if(this.finished)throw new Error('摘要已结束')
    const size=this.used<56?64:128,pad=new Uint8Array(size)
    pad.set(this.tail.subarray(0,this.used));pad[this.used]=0x80
    const view=new DataView(pad.buffer),bits=this.length*8
    view.setUint32(size-8,Math.floor(bits/0x100000000));view.setUint32(size-4,bits>>>0)
    for(let i=0;i<size;i+=64)this.block(pad,i)
    this.finished=true
    return [...this.h].map(x=>x.toString(16).padStart(8,'0')).join('')
  }
}
export const sha256=(bytes:Uint8Array)=>new Sha256().update(bytes).digest()
