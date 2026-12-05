import assert from "node:assert/strict";
import test from "node:test";
import { EMBEDDING_DIMENSIONS as D, SEMANTIC_MODEL, fingerprint, validVector, retrieveHybrid,
  type SemanticProduct, type SemanticIndex, type Embed } from "../lib/noah/semantic-retrieval";
import { vertexEvaluationEmbed } from "../lib/ai/vertex-retrieval-eval";

const v=(axis:number)=>Array.from({length:D},(_,i)=>Number(i===axis));
const testProduct=(id:string,name:string,extras:Partial<SemanticProduct>={}):SemanticProduct=>({
 id,name,category:"Food",vendorId:"fixture-outlet",priceCents:9999,priceConfirmed:true,proposalOnly:false,stockRemaining:4,...extras,
});
const main=testProduct("main","Full chicken with chips");
const coke=testProduct("zero","Coke Zero 2 L",{priceCents:2500});
const alt=testProduct("regular","Coke Original 500 mL",{priceCents:1600});
const row=(p:SemanticProduct,axis=0)=>({id:p.id,fingerprint:fingerprint(p),values:v(axis)});
const idx=(rows:SemanticIndex["rows"]):SemanticIndex=>({version:1,model:SEMANTIC_MODEL,dimensions:D,rows});
const params={intent:"discovery" as const,query:"Dinner after a late shift",vendorId:"fixture-outlet",catalogue:[main,coke,alt],
 allowedIds:new Set([main.id,coke.id,alt.id]),index:idx([row(main),row(coke,1),row(alt,2)])};

test("an explicit pack lookup does not send a query to the vector model or substitute another pack",async()=>{
 let calls=0;
 const embed:Embed=async()=>{calls++;return v(2);};
 const exact=await retrieveHybrid({...params,query:"Find Coke Zero 2 L",embed});
 assert.deepEqual(exact.hits.map(x=>x.product.id),["zero"]);
 assert.deepEqual((await retrieveHybrid({...params,query:"Find Coke Zero 750 mL",embed})).hits,[]);
 assert.equal(calls,0);
});
test("semantic recall can find a current approved candidate that lexical search missed",async()=>{
 assert.deepEqual((await retrieveHybrid(params)).hits,[]);
 const result=await retrieveHybrid({...params,embed:async(_q,use)=>{assert.equal(use,"RETRIEVAL_QUERY");return v(0);}});
 assert.equal(result.mode,"hybrid");
 assert.deepEqual(result.hits.map(x=>[x.product.id,x.evidence]),[["main","semantic"]]);
});
test("a match in both lanes is deduplicated and ahead of a single-lane alternative",async()=>{
 const result=await retrieveHybrid({...params,query:"Chicken",index:idx([row(main),row(coke)]),embed:async()=>v(0)});
 assert.deepEqual(result.hits.map(x=>[x.product.id,x.evidence]),[["main","both"],["zero","semantic"]]);
});
test("a vector cannot lift hard constraints or restore a stale indexed name",async()=>{
 const wrong=testProduct("other","Dinner",{vendorId:"different"});
 const gone=testProduct("gone","Dinner",{stockRemaining:0});
 const unknown=testProduct("unknown","Dinner",{stockRemaining:null});
 const unpriced=testProduct("unpriced","Dinner",{priceConfirmed:false});
 const pricey=testProduct("expensive","Dinner",{priceCents:59999});
 const dietary=testProduct("dietary","Dinner");
 const changed={...main,name:"Renamed chicken"};
 const proposal=testProduct("proposal","Dinner",{proposalOnly:true});
 const bad=[wrong,gone,unknown,unpriced,pricey,dietary,proposal];
 const result=await retrieveHybrid({...params,catalogue:[changed,coke,...bad],allowedIds:new Set([main.id,coke.id,...bad.filter(p=>p.id!=="dietary").map(p=>p.id)]),
   maxItemCents:10000,index:idx([row(main),...bad.map(p=>row(p)),row(coke)]),embed:async()=>v(0)});
 assert.deepEqual(result.hits.map(x=>x.product.id),["zero"]);
});
test("bad vectors, duplicate IDs, missing version and a failed provider degrade to lexical",async()=>{
 assert.equal(validVector([1]),false);
 const sparse=Array<number>(D);sparse[0]=1;
 assert.equal(validVector(sparse),false);
 assert.equal(validVector(Array.from({length:D},()=>0)),false);
 const bad=v(0);bad[0]=NaN;
 assert.equal(validVector(bad),false);
 const query="Chicken";
 const baseline=await retrieveHybrid({...params,query});
 for(const replacement of [
   {embed:async()=>bad},
   {embed:async()=>{throw new Error("provider down");}},
   {embed:async()=>v(0),index:idx([row(main),row(main)])},
   {embed:async()=>v(0),index:{...params.index,model:"different-version"}},
 ]){
   assert.deepEqual(await retrieveHybrid({...params,query,...replacement}),baseline);
 }
});
test("a stopped or timed-out provider cannot keep retrieval waiting",async()=>{
 const embed:Embed=async(_q,_use,signal)=>new Promise(()=>{assert.equal(signal.aborted,false);});
 const result=await retrieveHybrid({...params,query:"Chicken",embed,timeoutMs:10});
 assert.equal(result.mode,"lexical");
 const controller=new AbortController();controller.abort();
 await retrieveHybrid({...params,signal:controller.signal,embed:async()=>{throw Error("must not be called");}});
});
test("Vertex adapter is guarded, uses bounded distinct tasks and rejects invalid vectors",async()=>{
 const old={...process.env};
 const seam=globalThis as typeof globalThis&{vertexClient?:unknown};
 const previous=seam.vertexClient;
 try{
   delete process.env.NOAH_VERTEX_EVAL_APPROVED;
   assert.throws(()=>vertexEvaluationEmbed(1),/requires explicit approval/);
   Object.assign(process.env,{NOAH_VERTEX_EVAL_APPROVED:"true",NOAH_VERTEX_EVAL_PROJECT:"isolated-fixture",GOOGLE_CLOUD_PROJECT:"isolated-fixture",VERCEL_ENV:"preview"});
   const sent:unknown[]=[];
   seam.vertexClient={models:{embedContent:async(x:unknown)=>{sent.push(x);return {embeddings:[{values:v(0)}]};}}};
   const embed=vertexEvaluationEmbed(2);
   await embed("synthetic catalogue", "RETRIEVAL_DOCUMENT",new AbortController().signal);
   await embed("synthetic query", "RETRIEVAL_QUERY",new AbortController().signal);
   await assert.rejects(embed("another query","RETRIEVAL_QUERY",new AbortController().signal),/budget exhausted/);
   const config=sent.map((x)=>x as {model:string;config:{taskType:string;outputDimensionality:number;autoTruncate:boolean}});
   assert.equal(sent.length,2);
   assert.deepEqual(config.map(x=>x.config.taskType),["RETRIEVAL_DOCUMENT","RETRIEVAL_QUERY"]);
   assert.ok(config.every(x=>x.model===SEMANTIC_MODEL&&x.config.outputDimensionality===D&&!x.config.autoTruncate));
   seam.vertexClient={models:{embedContent:async()=>({embeddings:[{values:[1]}]})}};
   await assert.rejects(vertexEvaluationEmbed(1)("bad","RETRIEVAL_QUERY",new AbortController().signal),/Invalid Vertex embedding response/);
 }finally{
   for(const key of ["NOAH_VERTEX_EVAL_APPROVED","NOAH_VERTEX_EVAL_PROJECT","GOOGLE_CLOUD_PROJECT","VERCEL_ENV"]){
    if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];
   }
   if(previous===undefined)delete seam.vertexClient;else seam.vertexClient=previous;
 }
});
