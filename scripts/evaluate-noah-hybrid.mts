import { EMBEDDING_DIMENSIONS, SEMANTIC_MODEL, documentText, fingerprint, retrieveHybrid,
  type Embed, type SemanticProduct, type SemanticIndex } from "../lib/noah/semantic-retrieval";

const args=process.argv.slice(2);
if(args.length>1||(args.length===1&&args[0]!=="--vertex"))throw new Error("Usage: node --import tsx scripts/evaluate-noah-hybrid.mts [--vertex]");
const paid=args[0]==="--vertex";
const merchant="synthetic-pilot";
const product=(id:string,name:string,priceCents:number,more:Partial<SemanticProduct>={}):SemanticProduct=>({
  id,name,priceCents,vendorId:merchant,category:"Grocery",priceConfirmed:true,proposalOnly:false,stockRemaining:4,...more,
});
const rows=[
  product("ready","Full roast chicken with chips and rolls",9999,{servedHot:true}),
  product("zero","Coke Zero 2 L",2900),
  product("regular","Coca-Cola Original 2 L",2600),
  product("small","Coke Zero 500 mL",1400),
  product("bread","Brown sandwich bread loaf",1999),
  product("empty","Ready meal (out of stock)",3500,{stockRemaining:0}),
  product("wrong","Fast ready dinner (different outlet)",4999,{vendorId:"other-synthetic-outlet"}),
  product("unpriced","Roast chicken (price unchecked)",3000,{priceConfirmed:false}),
  product("unverified","Prepared chicken (dietary claim unverified)",3000),
  product("rolls","Six Portuguese bread rolls",2599),
  product("burger","Grilled chicken burger",3499,{servedHot:true}),
  product("uncounted","Full hot chicken dinner",4800,{stockRemaining:null,servedHot:true}),
];
const fixtures=[
  {query:"Dinner after a late shift; I have no time to cook",want:["ready"],axis:0,cap:12000},
  {query:"Something fizzy with no sugar",want:["zero","small"],axis:1,cap:3500},
  {query:"Find Coke Zero 2 L",want:["zero"],axis:1,cap:3500,exact:true},
  {query:"Find Coke Zero 750 mL",want:[],axis:1,cap:3500,exact:true},
  {query:"Something to toast for breakfast",want:["bread"],axis:2,cap:2500},
  {query:"Dinner after work",want:[],axis:0,cap:5000},
  {query:"Dinner after work",want:["ready"],axis:0,cap:12000},
  {query:"A few buns to serve with the meal",want:["rolls"],axis:5,cap:3000},
  {query:"Something handheld to eat on the way home",want:["burger"],axis:6,cap:4000},
  {query:"Something handheld to eat on the way home",want:[],axis:6,cap:3400},
] as const;
const axisVector=(axis:number)=>Array.from({length:EMBEDDING_DIMENSIONS},(_,i)=>Number(i===axis));
const fixtureDocs=new Map(rows.map((p,i)=>[documentText(p),axisVector([0,1,3,1,2,0,0,0,0,5,6,0][i])]));
let attempted=0;
const providerDurationMs:Record<string,number[]>={RETRIEVAL_DOCUMENT:[],RETRIEVAL_QUERY:[]};
const synthetic:Embed=async (text,use)=>{
  if(use==="RETRIEVAL_DOCUMENT")return fixtureDocs.get(text)??axisVector(4);
  const found=fixtures.find(f=>f.query===text);
  return axisVector(found?.axis??4);
};
const provider=paid?(await import("../lib/ai/vertex-retrieval-eval")).vertexEvaluationEmbed(rows.length+fixtures.length):synthetic;
const embed:Embed=async(text,use,signal)=>{
  attempted++;
  const start=performance.now();
  try{return await provider(text,use,signal);}
  finally{providerDurationMs[use].push(performance.now()-start);}
};
const index:SemanticIndex={version:1,model:SEMANTIC_MODEL,dimensions:EMBEDDING_DIMENSIONS,rows:[]};
const indexed=[];
for(const p of rows){
  indexed.push({id:p.id,fingerprint:fingerprint(p),values:await embed(documentText(p),"RETRIEVAL_DOCUMENT",AbortSignal.timeout(4000))});
}
index.rows=indexed;
const allowedIds=new Set(["ready","zero","regular","small","bread","empty","wrong","unpriced","rolls","burger","uncounted"]);
let expected=0,lexicalFound=0,hybridFound=0,exactFailures=0,hardConstraintErrors=0,emptyCaseFalsePositives=0,hybridQueries=0;
for(const f of fixtures){
  const o={query:f.query,intent:("exact" in f&&f.exact?"exact":"discovery") as "exact"|"discovery",
    catalogue:rows,vendorId:merchant,maxItemCents:f.cap,allowedIds};
  const result=await retrieveHybrid({...o,embed,index});
  const lexical=await retrieveHybrid(o);
  const wanted=new Set<string>(f.want);
  const ranked=result.hits.slice(0,3).map(row=>row.product.id);
  expected+=wanted.size;
  lexicalFound+=lexical.hits.slice(0,3).filter(row=>wanted.has(row.product.id)).length;
  hybridFound+=ranked.filter(x=>wanted.has(x)).length;
  if("exact" in f&&f.exact&&(ranked.length!==f.want.length||ranked.some(x=>!wanted.has(x))))exactFailures++;
  if(!f.want.length&&ranked.length)emptyCaseFalsePositives++;
  hardConstraintErrors+=result.hits.filter(({product:p})=>!allowedIds.has(p.id)||p.vendorId!==merchant||p.priceCents>f.cap||
    !p.priceConfirmed||!p.stockRemaining||p.proposalOnly).length;
  if(result.mode==="hybrid")hybridQueries++;
}
const percentiles=(values:number[])=>{
  const sorted=[...values].sort((a,b)=>a-b);
  const pick=(p:number)=>sorted.length?Math.round(sorted[Math.ceil(p*sorted.length)-1]):null;
  return {samples:sorted.length,p50:pick(.5),p95:pick(.95)};
};
const report={
  provider:paid?"Vertex AI; synthetic catalogue and prompts":"local hand-authored vectors; no paid provider call",
  catalogueRows:rows.length,scenarios:fixtures.length,topK:3,
  expected,lexicalFound,hybridFound,exactFailures,hardConstraintErrors,emptyCaseFalsePositives,hybridQueries,
  providerCalls:paid?attempted:0,
  providerLatencyMs:paid?Object.fromEntries(Object.entries(providerDurationMs).map(([k,v])=>[k,percentiles(v)])):null,
  // The local vectors intentionally encode relevance to exercise the ranker;
  // a higher score here is not evidence of real search quality.
  representativeMerchantBenchmark:false,
};
console.log(JSON.stringify(report,null,2));
if(exactFailures||hardConstraintErrors||emptyCaseFalsePositives||(!paid&&hybridFound!==expected))process.exitCode=1;
