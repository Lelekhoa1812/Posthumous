export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.VERCEL) return;
  const { appPool } = await import("@/lib/db");
  appPool();
}
