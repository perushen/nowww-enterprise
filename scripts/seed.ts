/**
 * Seed demo data: npx tsx scripts/seed.ts
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});
const prisma = new PrismaClient({ adapter });

async function main() {
  const admin = await prisma.user.upsert({
    where: { email: "admin@nowww.app" },
    update: {},
    create: {
      email: "admin@nowww.app",
      phone: "+27100000001",
      name: "nowww Admin",
      role: "ADMIN",
    },
  });

  const vendorUser = await prisma.user.upsert({
    where: { email: "ops@freshmart.co.za" },
    update: {},
    create: {
      email: "ops@freshmart.co.za",
      phone: "+27110002001",
      name: "FreshMart Ops",
      role: "VENDOR",
    },
  });

  const driverUser = await prisma.user.upsert({
    where: { email: "sipho.d@example.com" },
    update: {},
    create: {
      email: "sipho.d@example.com",
      phone: "+27710003001",
      name: "Sipho Driver",
      role: "DRIVER",
    },
  });

  const customer = await prisma.user.upsert({
    where: { email: "thabo@example.com" },
    update: {},
    create: {
      email: "thabo@example.com",
      phone: "+27820001001",
      name: "Thabo Mokoena",
      role: "USER",
      address: { city: "Durban", suburb: "Umhlanga" },
    },
  });

  await prisma.vendor.upsert({
    where: { userId: vendorUser.id },
    update: {},
    create: {
      userId: vendorUser.id,
      businessName: "FreshMart Umhlanga",
      services: ["GROCERY", "DELIVERY"],
      products: {
        create: [
          {
            name: "Braai pack for 6",
            price: 489,
            category: "Grocery",
          },
          {
            name: "Weekly veg box",
            price: 220,
            category: "Grocery",
          },
        ],
      },
    },
  });

  await prisma.driver.upsert({
    where: { userId: driverUser.id },
    update: { status: "ONLINE" },
    create: {
      userId: driverUser.id,
      vehicle: "Toyota Corolla · ND 482 GP",
      status: "ONLINE",
      currentLat: -29.725,
      currentLng: 31.065,
    },
  });

  await prisma.booking.create({
    data: {
      userId: customer.id,
      type: "RIDE",
      status: "PENDING",
      total: 89,
      pickup: { address: "Umhlanga Rocks" },
      dropoff: { address: "King Shaka International Airport" },
      aiAgentLog: { source: "seed" },
    },
  });

  console.log("Seeded users:", {
    admin: admin.email,
    vendor: vendorUser.email,
    driver: driverUser.email,
    customer: customer.email,
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
