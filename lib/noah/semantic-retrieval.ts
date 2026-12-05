import { createHash } from "node:crypto";
import { conciergeExactLookupRequested, conciergeShortlist } from "../noah-search";

/** Evaluation-only until a real catalogue and a representative relevance set
 * pass. No mutation, public-data lookup, production flag, or checkout tool. */
export const SEMANTIC_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 256;
export const MAX_INDEX_ROWS = 80;
export const MAX_EMBED_TEXT_LENGTH = 240;
export const MAX_HITS = 6;

export type SemanticProduct = {
  id:string; vendorId:string; name:string; category:string; priceCents:number;
  priceConfirmed:boolean; proposalOnly:boolean; stockRemaining:number|null;
  servedHot?:boolean;
};
export type EmbeddingUse = "RETRIEVAL_QUERY"|"RETRIEVAL_DOCUMENT";
export type Embed = (text:string,use:EmbeddingUse,signal:AbortSignal)=>Promise<readonly number[]>;
export type IndexEntry = {id:string; fingerprint:string; values:readonly number[]};
export type SemanticIndex = {version:1; model:string; dimensions:number; rows:readonly IndexEntry[]};
export type RetrievalHit<T> = { product:T; evidence:"lexical"|"semantic"|"both" };
export type Retrieval<T> = { hits:RetrievalHit<T>[]; mode:"exact"|"lexical"|"hybrid" };
type Options<T extends SemanticProduct> = {
  query:string;
  intent:"exact"|"discovery";
  vendorId:string;
  /** Set only after upstream verified dietary, budget and orderability checks.
   * Absence/uncertainty is not an approval. */
  allowedIds:ReadonlySet<string>;
  maxItemCents?:number;
  catalogue:readonly T[];
  index?:SemanticIndex;
  embed?:Embed;
  signal?:AbortSignal;
  timeoutMs?:number;
};

const text = (value:string) => value.normalize("NFKC").replace(/\s+/g," ").trim();
export const documentText = (p:SemanticProduct) => text(p.name+" | "+p.category).slice(0,MAX_EMBED_TEXT_LENGTH);
export const fingerprint = (p:SemanticProduct) => createHash("sha256").update(JSON.stringify([p.id,p.vendorId,documentText(p)])).digest("hex");

export function validVector(v:unknown):v is readonly number[] {
  return Array.isArray(v)&&v.length===EMBEDDING_DIMENSIONS&&
    Array.from(v).every(n=>typeof n==="number"&&Number.isFinite(n)&&Math.abs(n)<=100)&&v.some(n=>n!==0);
}

function cosine(a:readonly number[],b:readonly number[]){
  let dot=0,x=0,y=0;
  for(let i=0;i<a.length;i++){dot+=a[i]*b[i];x+=a[i]**2;y+=b[i]**2;}
  return dot/Math.sqrt(x*y);
}

async function queryVector(embed:Embed,q:string,signal:AbortSignal,timeoutMs:number){
  if(signal.aborted) return null;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let onAbort:(()=>void)|undefined;
  const controller=new AbortController();
  try{
    const stop = new Promise<null>(resolve=>{
      onAbort=()=>{controller.abort();resolve(null);};
      signal.addEventListener("abort",onAbort,{once:true});
      timer=setTimeout(onAbort,timeoutMs);
    });
    const result=await Promise.race([embed(q,"RETRIEVAL_QUERY",controller.signal),stop]);
    return validVector(result)?result:null;
  }catch{return null;}
  finally{ if(timer)clearTimeout(timer);if(onAbort)signal.removeEventListener("abort",onAbort); }
}

export async function retrieveHybrid<T extends SemanticProduct>(o:Options<T>):Promise<Retrieval<T>>{
  const cap=o.maxItemCents;
  const eligible=o.catalogue.filter(p=>p.vendorId===o.vendorId&&o.allowedIds.has(p.id)&&
    p.proposalOnly===false&&p.priceConfirmed===true&&Number.isSafeInteger(p.priceCents)&&p.priceCents>0&&
    (cap===undefined||(Number.isSafeInteger(cap)&&cap>=p.priceCents))&&
    Number.isSafeInteger(p.stockRemaining)&&(p.stockRemaining??0)>0);
  const exact=o.intent==="exact"||conciergeExactLookupRequested(o.query);
  const lexical=conciergeShortlist(o.query,eligible).matches.slice(0,MAX_HITS);
  const fallback:Retrieval<T>={mode:exact?"exact":"lexical",hits:lexical.map(product=>({product,evidence:"lexical"}))};
  const index=o.index,embed=o.embed,q=text(o.query);
  if(exact||!eligible.length||!embed||!index||!q||q.length>MAX_EMBED_TEXT_LENGTH||o.signal?.aborted||
     index.version!==1||index.model!==SEMANTIC_MODEL||index.dimensions!==EMBEDDING_DIMENSIONS||
     !Array.isArray(index.rows)||index.rows.length>MAX_INDEX_ROWS) return fallback;

  // Ignore ambiguous duplicate IDs, changed product metadata and vectors that
  // are invalid or from a different edition. A vector never carries sale facts.
  const byId=new Map<string,IndexEntry>();
  const duplicates=new Set<string>();
  for(const row of index.rows){
    if(typeof row?.id!=="string")continue;
    if(byId.has(row.id))duplicates.add(row.id);
    byId.set(row.id,row);
  }
  const current=eligible.flatMap(product=>{
    const r=byId.get(product.id);
    return !duplicates.has(product.id)&&r?.fingerprint===fingerprint(product)&&validVector(r.values)?[{product,values:r.values}]:[];
  });
  if(!current.length)return fallback;
  const qv=await queryVector(embed,q,o.signal??new AbortController().signal,Math.max(1,Math.min(o.timeoutMs??1600,5000)));
  if(!qv)return fallback;
  const semantic=current.map(x=>({...x,similarity:cosine(qv,x.values)})).filter(x=>x.similarity>=.35)
    .sort((a,b)=>b.similarity-a.similarity||a.product.id.localeCompare(b.product.id)).slice(0,MAX_HITS);
  if(!semantic.length)return fallback;

  const ranked=new Map<string,{product:T; score:number; local:boolean; vector:boolean}>();
  const put=(product:T,score:number,local:boolean)=>{
    const prev=ranked.get(product.id);
    ranked.set(product.id,{product,score:score+(prev?.score??0),local:local||!!prev?.local,vector:!local||!!prev?.vector});
  };
  lexical.forEach((p,i)=>put(p,1.3/(12+i),true));
  semantic.forEach((p,i)=>put(p.product,1/(12+i),false));
  return {mode:"hybrid",hits:[...ranked.values()].sort((a,b)=>b.score-a.score||a.product.id.localeCompare(b.product.id))
    .slice(0,MAX_HITS).map(({product,local,vector})=>({product,evidence:local?(vector?"both":"lexical"):"semantic"}))};
}
