import { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;
type StockLine = {productId:string;quantity:number};

/** The caller holds the matching Product locks until it finishes. Held rows
 * stay held until a verified lifecycle action, not a wall-clock deadline. */
export async function heldCashStock(tx:Tx,ids:string[]) {
  const holds=await tx.$queryRaw<Array<{productId:string;units:bigint}>>(Prisma.sql`
    SELECT "productId", SUM(quantity) AS units FROM "InventoryReservation"
    WHERE state='HELD' AND "productId" IN (${Prisma.join(ids)}) GROUP BY "productId"
  `);
  return new Map(holds.map(row=>[row.productId,Number(row.units)]));
}

/** New orders only. Same transaction and Product locks as confirmation. */
export async function holdCashStock(tx:Tx,bookingId:string,lines:StockLine[],reviewBy:Date) {
  await tx.$executeRaw(Prisma.sql`
    INSERT INTO "InventoryReservation" (id,"bookingId","productId",quantity,state,"expiresAt")
    VALUES ${Prisma.join(lines.map(line=>Prisma.sql`(${bookingId+":"+line.productId},${bookingId},${line.productId},${line.quantity},'HELD',${reviewBy})`))}
  `);
}

/** Called with the Booking row locked. Serialize both dispositions with
 * new checkouts. A legacy order without a hold leaves stock untouched. */
export async function closeCashStock(tx:Tx,bookingId:string,disposition:"RELEASED"|"COMMITTED") {
  const holds=await tx.$queryRaw<Array<{id:string;productId:string;quantity:number}>>`
    SELECT h.id,h."productId",h.quantity
    FROM "InventoryReservation" h JOIN "Product" p ON p.id=h."productId"
    WHERE h."bookingId"=${bookingId} AND h.state='HELD'
    ORDER BY p.id FOR UPDATE OF p
  `;
  for(const hold of holds){
    if(disposition==="COMMITTED"){
      await tx.$executeRaw`
        UPDATE "Product"
        SET "stockRemaining"=CASE WHEN "stockRemaining" IS NULL THEN NULL ELSE GREATEST(0,"stockRemaining"-${hold.quantity}) END,
          available=available AND COALESCE("stockRemaining">${hold.quantity},false)
        WHERE id=${hold.productId}
      `;
    }
    await tx.$executeRaw`UPDATE "InventoryReservation" SET state=${disposition} WHERE id=${hold.id} AND state='HELD'`;
  }
}
