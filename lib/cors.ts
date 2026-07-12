import { NextResponse } from "next/server";

/** Allow Expo / mobile clients to call the public API. */
export function withCors(res: NextResponse) {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set(
    "Access-Control-Allow-Methods",
    "GET,POST,PATCH,PUT,DELETE,OPTIONS",
  );
  res.headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization",
  );
  return res;
}

export function corsOptions() {
  return withCors(new NextResponse(null, { status: 204 }));
}
