import { connection } from "next/server";
import "@/lib/store-guard";
import { readiness } from "@/lib/ready";

export async function GET() {
  await connection();
  const report = await readiness();
  return Response.json(report, {
    status: report.status === "ok" ? 200 : 503,
    headers: { "cache-control": "no-store" },
  });
}
