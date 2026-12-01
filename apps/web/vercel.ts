import type { VercelConfig } from "@vercel/config/v1";

/**
 * Root directory is apps/web in the project settings.
 * Install still runs from the repository root: the lockfile and workspace live there.
 * Hobby schedules cannot run more often than every 15 minutes, and jitter is 15.
 */
export const config: VercelConfig = {
  framework: "nextjs",
  installCommand: "cd ../.. && pnpm install --frozen-lockfile",
  regions: ["cle1"],
  functions: {
    "src/app/api/health/**/*": { maxDuration: 10 },
    "src/app/api/ready/**/*": { maxDuration: 15 },
    "src/app/api/auth/**/*": { maxDuration: 15 },
    "src/app/api/internal/**/*": { maxDuration: 60 },
  },
  schedules: {
    "outbox-drain": {
      schedule: "*/15 * * * *",
      jitter: 15,
      path: "/api/internal/outbox-drain",
      requestMethod: "POST",
    },
    "lease-sweeper": {
      schedule: "*/15 * * * *",
      jitter: 15,
      path: "/api/internal/lease-sweep",
      requestMethod: "POST",
    },
    "voice-reconcile": {
      schedule: "*/15 * * * *",
      jitter: 15,
      path: "/api/internal/voice-reconcile",
      requestMethod: "POST",
    },
  },
};
