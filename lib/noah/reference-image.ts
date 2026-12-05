export const MAX_REFERENCE_BYTES = 5 * 1024 * 1024;
export const REFERENCE_TTL_MS = 10 * 60_000;
const MAX_EDGE = 4096;
const MAX_PIXELS = 12_000_000;
/** Read the declared raster dimensions before the browser decodes pixels. */
export function referenceImageInfo(bytes: Uint8Array, mime: string): {width:number;height:number} | null {
  if (bytes.length < 24 || bytes.length > MAX_REFERENCE_BYTES) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dimensions=(width:number,height:number)=>width>0&&height>0&&width<=MAX_EDGE&&height<=MAX_EDGE&&
    width*height<=MAX_PIXELS ? {width,height} : null;
  if(mime==="image/png"){
    const magic=[137,80,78,71,13,10,26,10];
    if(!magic.every((b,i)=>bytes[i]===b)||v.getUint32(8)!==13||v.getUint32(12)!==0x49484452) return null;
    return dimensions(v.getUint32(16),v.getUint32(20));
  }
  if(mime!=="image/jpeg"||bytes[0]!==0xff||bytes[1]!==0xd8)return null;
  let i=2;
  while(i+4<=bytes.length){
    if(bytes[i++]!==0xff)return null;
    while(i<bytes.length&&bytes[i]===0xff)i++;
    if(i+3>bytes.length)return null;
    const marker=bytes[i++];
    if(marker===0xda||marker===0xd9)return null;
    const length=v.getUint16(i);
    if(length<2||i+length>bytes.length)return null;
    if(marker===0xc0||marker===0xc1||marker===0xc2){
      return length>=8 ? dimensions(v.getUint16(i+5),v.getUint16(i+3)) : null;
    }
    i+=length;
  }
  return null;
}
