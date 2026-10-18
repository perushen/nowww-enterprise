import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Prisma, PrismaClient } from "@prisma/client";

import { assertIntegrationDatabaseTarget } from "../helpers/database-target";
assertIntegrationDatabaseTarget();
Object.assign(process.env, { NODE_ENV: "test", ENTERPRISE_DEMO: "true" });
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VERCEL_ENV;
const { prisma } = await import("../../lib/prisma");
await prisma.$connect();
const globals = globalThis as unknown as { prisma: PrismaClient };
const db = globals.prisma;
const { sendChatMessage, ChatSendError, ensureConversation } = await import("../../lib/chat");
const route = await import("../../app/api/chat/[id]/route");
const reportRoute = await import("../../app/api/chat/[id]/report/route");
const realFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("External HTTP is forbidden in chat integration tests"); };
after(async () => { globals.prisma = db; globalThis.fetch = realFetch; await db.$disconnect(); });

async function fixture() {
  const users = await Promise.all(["customer", "general", "replacement"].map(kind => db.user.create({ data: {
    id: randomUUID(), email: `${randomUUID()}@example.invalid`, phone: `chat-fixture-${randomUUID()}`,
    name: `Synthetic ${kind} — isolated chat integration only`, role: kind === "customer" ? "USER" : "DRIVER",
  } })));
  const drivers = await Promise.all(users.slice(1).map(user => db.driver.create({ data: { userId: user.id, vehicle: "Synthetic fixture vehicle" } })));
  const booking = await db.booking.create({ data: {
    userId: users[0].id, driverId: drivers[0].id, type: "RIDE", status: "ASSIGNED",
    paymentStatus: "PAID", total: 10, totalCents: 1000, paymentProvider: "synthetic-test-only", fulfillment: "delivery",
  } });
  const conversation = await db.conversation.create({ data: {
    bookingId: booking.id, kind: "CUSTOMER_DRIVER", participants: { create: [
      { userId: users[0].id, actorType: "CUSTOMER", displayName: "Synthetic customer", joinedAt: new Date(0) },
      { userId: users[1].id, actorType: "DRIVER", displayName: "Synthetic General", joinedAt: new Date(0) },
    ] },
  } });
  await db.pushDevice.create({ data: { userId: users[1].id, platform: "ANDROID", token: `ExpoPushToken[synthetic-${randomUUID()}]` } });
  async function cleanup() {
    globals.prisma = db;
    await db.notification.deleteMany({ where: { userId: { in: users.map(user => user.id) } } });
    await db.supportCase.deleteMany({ where: { raisedById: { in: users.map(user => user.id) } } });
    await db.conversation.deleteMany({ where: { id: conversation.id } });
    await db.booking.deleteMany({ where: { id: booking.id } });
    await db.driver.deleteMany({ where: { id: { in: drivers.map(driver => driver.id) } } });
    await db.user.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
  }
  return { users, drivers, booking, conversation, cleanup };
}

test("PostgreSQL concurrent retries commit one message, redaction audit, inbox and outbox", async () => {
  const f = await fixture();
  try {
    const input = { body: "Call 0821112222 at the gate", clientMessageId: randomUUID() };
    const results = await Promise.all(Array.from({ length: 8 }, () => sendChatMessage(f.conversation.id, f.users[0].id, input)));
    assert.equal(results.filter(result => !result.replayed).length, 1);
    assert.equal(new Set(results.map(result => result.message.id)).size, 1);
    assert.equal(await db.message.count({ where: { conversationId: f.conversation.id } }), 1);
    assert.equal(await db.bookingEvent.count({ where: { bookingId: f.booking.id, event: "CHAT_REDACTED" } }), 1);
    const inbox = await db.notification.findMany({ where: { userId: f.users[1].id, type: "CHAT_MESSAGE" }, include: { deliveries: true } });
    assert.equal(inbox.length, 1); assert.equal(inbox[0].deliveries.length, 1);
    assert.equal(inbox[0].deliveries[0].status, "PENDING", "Queued work is not a provider receipt");
    const stored = await db.message.findUniqueOrThrow({ where: { id: results[0].message.id } });
    assert.equal(stored.body.includes("0821112222"), false);
    assert.equal((await db.conversation.findUniqueOrThrow({ where: { id: f.conversation.id } })).lastMessageAt?.getTime(), stored.createdAt.getTime());
    await assert.rejects(sendChatMessage(f.conversation.id, f.users[0].id, { ...input, body: "Different text" }), error => error instanceof ChatSendError && error.status === 409);
  } finally { await f.cleanup(); }
});

test("PostgreSQL outbox constraint failure rolls back the message, audit, inbox and ordering", async () => {
  const f = await fixture();
  try {
    globals.prisma = new Proxy(db, { get(target, property) {
      if (property === "$transaction") return (work: (tx: Prisma.TransactionClient) => Promise<unknown>) => target.$transaction(tx => work(new Proxy(tx, {
        get(transaction, field) {
          if (field === "notificationDelivery") return {
            createMany: (args: Prisma.NotificationDeliveryCreateManyArgs) => transaction.notificationDelivery.createMany({
              ...args, data: (Array.isArray(args.data) ? args.data : [args.data]).map(row => ({ ...row, deviceId: "nonexistent-chat-fixture-device" })),
            }),
          };
          const value = Reflect.get(transaction, field);
          return typeof value === "function" ? value.bind(transaction) : value;
        },
      })));
      const value = Reflect.get(target, property); return typeof value === "function" ? value.bind(target) : value;
    } });
    const input = { body: "Call 0821112222", clientMessageId: randomUUID() };
    await assert.rejects(sendChatMessage(f.conversation.id, f.users[0].id, input));
    globals.prisma = db;
    assert.equal(await db.message.count({ where: { conversationId: f.conversation.id } }), 0);
    assert.equal(await db.bookingEvent.count({ where: { bookingId: f.booking.id } }), 0);
    assert.equal(await db.notification.count({ where: { userId: f.users[1].id } }), 0);
    assert.equal((await db.conversation.findUniqueOrThrow({ where: { id: f.conversation.id } })).lastMessageAt, null);
    const retry = await sendChatMessage(f.conversation.id, f.users[0].id, input);
    assert.equal(retry.replayed, false);
    assert.equal(await db.message.count({ where: { conversationId: f.conversation.id } }), 1);
  } finally { await f.cleanup(); }
});

test("PostgreSQL send waits for reassignment, then denies the revoked General and protects absence history", async () => {
  const f = await fixture();
  let release = () => {};
  try {
    const oldInput = { body: "Original General message", clientMessageId: randomUUID() };
    await sendChatMessage(f.conversation.id, f.users[1].id, oldInput);
    let locked = () => {}; const hasLock = new Promise<void>(resolve => { locked = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const reassignment = db.$transaction(async tx => {
      await tx.booking.update({ where: { id: f.booking.id }, data: { driverId: f.drivers[1].id } });
      locked(); await gate;
    });
    await hasLock;
    let attempted = () => {}; const attemptingLock = new Promise<void>(resolve => { attempted = resolve; });
    globals.prisma = new Proxy(db, { get(target, property) {
      if (property === "$transaction") return (work: (tx: Prisma.TransactionClient) => Promise<unknown>) => target.$transaction(tx => work(new Proxy(tx, {
        get(transaction, field) {
          if (field === "$queryRaw") return (...args: Parameters<Prisma.TransactionClient["$queryRaw"]>) => {
            const pending = transaction.$queryRaw(...args); attempted(); return pending;
          };
          const value = Reflect.get(transaction, field); return typeof value === "function" ? value.bind(transaction) : value;
        },
      })));
      const value = Reflect.get(target, property); return typeof value === "function" ? value.bind(target) : value;
    } });
    const denied = sendChatMessage(f.conversation.id, f.users[1].id, { body: "Race with release", clientMessageId: randomUUID() });
    const assertion = assert.rejects(denied, error => error instanceof ChatSendError && error.status === 404);
    await attemptingLock; release(); await reassignment; await assertion;
    globals.prisma = db;
    assert.equal(await db.message.count({ where: { conversationId: f.conversation.id } }), 1);
    const read = (userId: string) => route.GET(new Request(`http://127.0.0.1/api/chat/${f.conversation.id}`, { headers: { "x-nowww-user-id": userId } }), { params: Promise.resolve({ id: f.conversation.id }) });
    assert.equal((await read(f.users[1].id)).status, 404);
    const currentBooking = () => db.booking.findUniqueOrThrow({ where: { id: f.booking.id }, include: { user: true, vendor: true, driver: { include: { user: true } } } });
    await ensureConversation(await currentBooking(), "CUSTOMER_DRIVER");
    await sendChatMessage(f.conversation.id, f.users[0].id, { body: "Private for replacement", clientMessageId: randomUUID() });
    await db.booking.update({ where: { id: f.booking.id }, data: { driverId: f.drivers[0].id } });
    await ensureConversation(await currentBooking(), "CUSTOMER_DRIVER");
    const returned = await (await read(f.users[1].id)).json();
    assert.equal(returned.messages.some((message: { body: string }) => message.body === "Private for replacement"), false);
    await assert.rejects(sendChatMessage(f.conversation.id, f.users[1].id, oldInput), error => error instanceof ChatSendError && error.status === 404);
  } finally { release(); await f.cleanup(); }
});


test("actual chat report handler rolls back case, flag, audit and inbox when PostgreSQL outbox insert fails", async () => {
  const f = await fixture();
  try {
    const [customer] = f.users;
    await db.pushDevice.create({data:{userId:customer.id,platform:"WEB",token:`https://push.example.invalid/${randomUUID()}`}});
    globals.prisma = new Proxy(db,{get(target,key){
      if(key === "$transaction") return (work:(tx:Prisma.TransactionClient)=>Promise<unknown>)=>target.$transaction(tx=>work(new Proxy(tx,{get(transaction,field){
        if(field === "notificationDelivery") return new Proxy(transaction.notificationDelivery,{get(delegate,method){
          if(method === "createMany") return (args:Prisma.NotificationDeliveryCreateManyArgs)=>delegate.createMany({...args,data:(Array.isArray(args.data)?args.data:[args.data]).map(row=>({...row,deviceId:"synthetic-nonexistent-chat-report-device"}))});
          const value = Reflect.get(delegate,method); return typeof value === "function"?value.bind(delegate):value;
        }});
        const value=Reflect.get(transaction,field);return typeof value === "function"?value.bind(transaction):value;
      }})));
      const value=Reflect.get(target,key);return typeof value === "function"?value.bind(target):value;
    }});
    const report = ()=>reportRoute.POST(new Request(`http://127.0.0.1/api/chat/${f.conversation.id}/report`,{method:"POST",headers:{"content-type":"application/json","x-nowww-user-id":customer.id},body:JSON.stringify({category:"OTHER",reason:"Synthetic report tests transactional persistence."})}),{params:Promise.resolve({id:f.conversation.id})});
    assert.equal((await report()).status,500);
    globals.prisma=db;
    assert.equal(await db.supportCase.count({where:{bookingId:f.booking.id}}),0);
    assert.equal((await db.conversation.findUniqueOrThrow({where:{id:f.conversation.id}})).flaggedAt,null);
    assert.equal(await db.bookingEvent.count({where:{bookingId:f.booking.id,event:"CHAT_REPORTED"}}),0);
    assert.equal(await db.notification.count({where:{userId:customer.id,type:"CHAT_REPORTED"}}),0);
    assert.equal((await report()).status,201);
    assert.equal(await db.supportCase.count({where:{bookingId:f.booking.id}}),1);
    assert.notEqual((await db.conversation.findUniqueOrThrow({where:{id:f.conversation.id}})).flaggedAt,null);
    assert.equal(await db.bookingEvent.count({where:{bookingId:f.booking.id,event:"CHAT_REPORTED"}}),1);
    const notices=await db.notification.findMany({where:{userId:customer.id,type:"CHAT_REPORTED"},include:{deliveries:true}});
    assert.equal(notices.length,1);assert.equal(notices[0].deliveries.length,1);assert.equal(notices[0].deliveries[0].status,"PENDING");
  } finally {await f.cleanup();}
});

test("replacement General cannot quote a message from before joining into a support report",async()=>{
 const f=await fixture();
 try{
  const message=await sendChatMessage(f.conversation.id,f.users[0].id,{body:"Synthetic private history for original General",clientMessageId:randomUUID()});
  await db.booking.update({where:{id:f.booking.id},data:{driverId:f.drivers[1].id}});
  const current=await db.booking.findUniqueOrThrow({where:{id:f.booking.id},include:{user:true,vendor:true,driver:{include:{user:true}}}});
  await ensureConversation(current,"CUSTOMER_DRIVER");
  const result=await reportRoute.POST(new Request(`http://127.0.0.1/api/chat/${f.conversation.id}/report`,{method:"POST",headers:{"content-type":"application/json","x-nowww-user-id":f.users[2].id},body:JSON.stringify({category:"OTHER",reason:"Synthetic replacement report of present conversation.",messageId:message.message.id})}),{params:Promise.resolve({id:f.conversation.id})});
  assert.equal(result.status,201);
  const created=await db.supportCase.findFirstOrThrow({where:{raisedById:f.users[2].id},include:{messages:true}});
  assert.equal(created.messages.some(row=>row.body.includes("Synthetic private history for original General")),false);
  assert.equal(created.messages.some(row=>row.body.includes("Reported message")),false);
 }finally{await f.cleanup();}
});
