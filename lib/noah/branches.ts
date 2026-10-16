import { prisma } from "@/lib/prisma";
import { pilotMerchantWhere } from "@/lib/pilot-merchant-scope";
import { storefrontBrandName } from "@/lib/storefront-identity";
import type { NoahResearchBranch } from "./research";

/** Public branch evidence only. No hours exist in the current schema: unknown
 * is intentional. An area's personalized storefront title is not branch proof. */
export async function loadNoahResearchBranches(area:string):Promise<NoahResearchBranch[]>{
 const vendors=await prisma.vendor.findMany({where:{approvalStatus:"APPROVED",...pilotMerchantWhere()},take:50,select:{id:true,businessName:true,approvalStatus:true,proposalOnly:true,user:{select:{address:true}},products:{where:{available:true},select:{priceConfirmed:true},take:1}}});
 const normalized=area.toLocaleLowerCase("en-ZA");
 return vendors.flatMap(vendor=>{
  const address=vendor.user.address&&typeof vendor.user.address==="object"&&!Array.isArray(vendor.user.address)?vendor.user.address as Record<string,unknown>:{};
  const city=typeof address.city==="string"?address.city:"";
  const line=typeof address.address==="string"?address.address:"";
  if(![city,...line.split(",")].some(part=>part.trim().toLocaleLowerCase("en-ZA")===normalized))return [];
  return [{id:vendor.id,name:vendor.businessName||storefrontBrandName(vendor.id,vendor.proposalOnly)||"Listed merchant",area,url:`/merchants/${encodeURIComponent(vendor.id)}`,approvalStatus:vendor.approvalStatus,proposalOnly:vendor.proposalOnly,available:vendor.products.length>0,priceConfirmed:vendor.products[0]?.priceConfirmed===true,hours:null}];
 });
}
