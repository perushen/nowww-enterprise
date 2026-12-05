/**
 * Offline visual-cue rehearsal only. This module never receives an image or
 * fetches a URL; the caller must supply shopper-confirmed observations and a
 * previously text-ranked shortlist. Visual similarity cannot establish
 * identity, size, ingredients, price, availability, or a basket action.
 */
const FORMS = ["bottle", "can", "carton", "bag", "box", "jar"] as const;
const COLOURS = ["black", "white", "red", "blue", "green", "yellow", "orange", "purple", "brown", "silver", "pink", "clear"] as const;
const MAX_SHORTLIST = 12;
export type PackAppearance = { form: typeof FORMS[number]; labelColour: typeof COLOURS[number] };
export type VisualCandidate = {
  id: string; vendorId: string; priceCents: number; priceConfirmed: boolean;
  proposalOnly: boolean; stockRemaining: number | null;
  catalogueAppearance?: { reviewed: true; cues: PackAppearance };
};
type Ranked<T> = { candidate: T; reasons: ("same pack form" | "same label colour")[] };
type Input<T> = {
  briefId: string;
  vendorId: string;
  intent: "exact" | "discovery";
  /** Current approval set from text, dietary and service constraints. */
  allowedIds: ReadonlySet<string>;
  maxItemCents?: number;
  shortlist: readonly T[];
  confirmedReference?: unknown;
};

function record(value: unknown): Record<string,unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const proto=Object.getPrototypeOf(value);
  return proto===Object.prototype||proto===null ? value as Record<string,unknown> : null;
}
function only(value:Record<string,unknown>, keys:readonly string[]) {
  const own=Object.keys(value);
  return own.length===keys.length && keys.every(x=>Object.hasOwn(value,x));
}
const includes = (list:readonly string[], value: unknown) => typeof value==="string" && list.includes(value);

function appearance(value:unknown): PackAppearance | null {
  const v=record(value);
  if(!v||!only(v,["form","labelColour"])||!includes(FORMS,v.form)||!includes(COLOURS,v.labelColour)) return null;
  return {form:v.form as PackAppearance["form"],labelColour:v.labelColour as PackAppearance["labelColour"]};
}

function confirmedReference(value:unknown,briefId:string,vendorId:string) {
  const v=record(value);
  return v&&only(v,["consent","briefId","vendorId","cues"])&&v.consent===true&&briefId.length>0&&
    v.briefId===briefId&&v.vendorId===vendorId ? appearance(v.cues) : null;
}

export function rerankPackAppearance<T extends VisualCandidate>(input:Input<T>): Ranked<T>[] {
  const { shortlist, allowedIds, vendorId, maxItemCents:cap }=input;
  const bounded=shortlist.slice(0,MAX_SHORTLIST);
  const counts=new Map<string,number>();
  for(const p of bounded) counts.set(p.id,(counts.get(p.id)??0)+1);
  const eligible=bounded.filter(p=>typeof p.id==="string"&&p.id.length>0&&counts.get(p.id)===1&&
    p.vendorId===vendorId&&allowedIds.has(p.id)&&p.priceConfirmed===true&&p.proposalOnly===false&&
    Number.isSafeInteger(p.priceCents)&&p.priceCents>=50&&
    (cap===undefined||(Number.isSafeInteger(cap)&&p.priceCents<=cap))&&
    Number.isSafeInteger(p.stockRemaining)&&(p.stockRemaining??0)>0);
  const photo=input.intent==="discovery"&&shortlist.length<=MAX_SHORTLIST ?
    confirmedReference(input.confirmedReference,input.briefId,vendorId) : null;
  const ordered=eligible.map((candidate,index)=>{
    const listing=photo&&candidate.catalogueAppearance?.reviewed===true ? appearance(candidate.catalogueAppearance.cues) : null;
    const reasons: Ranked<T>["reasons"] = photo&&listing&&photo.form===listing.form&&photo.labelColour===listing.labelColour
      ? ["same pack form","same label colour"] : [];
    return {candidate,reasons,index};
  });
  return ordered.sort((a,b)=>b.reasons.length-a.reasons.length||a.index-b.index)
    .map(({candidate,reasons})=>({candidate,reasons}));
}
