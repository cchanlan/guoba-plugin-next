/** 浏览器multipart常把UTF-8文件名按latin1传给busboy；只在完整UTF-8往返成立时修复。 */
export function decodeUploadName(value){
  const name=String(value??'')
  if(!name||[...name].some(c=>c.codePointAt(0)>255))return name
  const bytes=Buffer.from(name,'latin1'),decoded=bytes.toString('utf8')
  return !decoded.includes('\uFFFD')&&Buffer.from(decoded,'utf8').equals(bytes)?decoded:name
}
