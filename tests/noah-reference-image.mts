import assert from "node:assert/strict";
import test from "node:test";
import { MAX_REFERENCE_BYTES,referenceImageInfo } from "../lib/noah/reference-image";
const png=(w:number,h:number)=>{
 const b=new Uint8Array(33);b.set([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]);
 const v=new DataView(b.buffer);v.setUint32(16,w);v.setUint32(20,h);return b;
};
const jpg=(width:number,height:number)=>{
 const b=new Uint8Array(30);
 b.set([255,216,255,224,0,4,0,0,255,194,0,8,8,height>>>8,height&255,width>>>8,width&255,1]);
 return b;
};
test("sniffs bounded JPEG/PNG headers and rejects mismatched MIME",()=>{
 assert.deepEqual(referenceImageInfo(png(640,320),"image/png"),{width:640,height:320});
 assert.deepEqual(referenceImageInfo(jpg(640,320),"image/jpeg"),{width:640,height:320});
 assert.equal(referenceImageInfo(jpg(640,320),"image/png"),null);
 assert.equal(referenceImageInfo(png(640,320),"image/svg+xml"),null);
});
test("rejects oversized declarations before native decode",()=>{
 const candidates=[png(0,10),png(4097,10),png(4096,4096),jpg(4096,4096),new Uint8Array(MAX_REFERENCE_BYTES+1)];
 for(let i=0;i<candidates.length;i++)assert.equal(referenceImageInfo(candidates[i],i===3?"image/jpeg":"image/png"),null);
});
test("format metadata extra markers never bypass dimensions or truncated headers",()=>{
 const badPng=png(64,64);badPng[15]=0;
 const badJpg=jpg(64,64);badJpg[4]=255;
 assert.equal(referenceImageInfo(badPng,"image/png"),null);
 assert.equal(referenceImageInfo(badJpg,"image/jpeg"),null);
 assert.equal(referenceImageInfo(jpg(64,64).slice(0,16),"image/jpeg"),null);
 const offset=new Uint8Array(100);offset.set(png(9,8),20);
 assert.deepEqual(referenceImageInfo(offset.subarray(20,53),"image/png"),{width:9,height:8});
});
