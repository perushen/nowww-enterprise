import { prisma } from "../lib/prisma";
const rows = await prisma.$queryRawUnsafe<Array<{table_name:string;column_name:string}>>(`
  SELECT table_name, column_name FROM information_schema.columns
  WHERE (table_name='Vendor' AND column_name IN ('proposalOnly','proposalNote'))
     OR (table_name='Product' AND column_name IN ('servedHot','priceConfirmed'))
  ORDER BY table_name, column_name`);
console.log("COLUMNS:", rows.length ? rows.map(r=>r.table_name+"."+r.column_name).join(", ") : "(NONE)");
const m = await prisma.$queryRawUnsafe<Array<{migration_name:string;finished_at:Date|null}>>(
  `SELECT migration_name, finished_at FROM "_prisma_migrations" ORDER BY started_at DESC LIMIT 3`);
console.log("MIGRATIONS:\n" + m.map(r=>"  "+r.migration_name+" finished="+(r.finished_at?"yes":"no")).join("\n"));
