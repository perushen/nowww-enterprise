import { prisma } from "@/lib/prisma";
import { resolveIdentity,requireRole } from "@/lib/auth/identity";
import { jsonError,jsonOk } from "@/lib/api";
export const runtime="nodejs";
export async function GET(req:Request){
 const actor=await resolveIdentity(req);if(!actor)return jsonError("Unauthorized",401);if(!requireRole(actor,["DRIVER"]))return jsonError("Drivers only",403);
 const driver=await prisma.driver.findUnique({where:{userId:actor.userId}});if(!driver)return jsonError("Not onboarded",404);
 const rows=await prisma.booking.findMany({where:{driverId:driver.id,status:"COMPLETED",paymentStatus:"PAID"},orderBy:{createdAt:"desc"},take:10000});
 const keepRate=Number(process.env.NOWWW_DRIVER_KEEP_RATE||0.8);
 const total=(since:number)=>{const selected=rows.filter(b=>b.lifecycleUpdatedAt.getTime()>=since);const cents=selected.reduce((sum,b)=>sum+(Number((b.aiAgentLog as {transportCents?:number})?.transportCents)||0),0);return{trips:selected.length,gross:cents/100,net:Math.round(cents*keepRate)/100};};
 const today=new Date();today.setHours(0,0,0,0);
 return jsonOk({earnings:{today:total(today.getTime()),week:total(Date.now()-7*86400000),allTime:total(0),keepRate,currency:"ZAR"},recent:rows.slice(0,20).map(b=>({id:b.id,type:b.type,total:Number((b.aiAgentLog as {transportCents?:number})?.transportCents||0)/100,paymentStatus:b.paymentStatus,createdAt:b.lifecycleUpdatedAt,pickup:b.pickup,dropoff:b.dropoff}))});
}
