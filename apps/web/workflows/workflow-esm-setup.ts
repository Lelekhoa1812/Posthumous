import { register } from "tsx/esm/api";

// Registers tsx's ESM hook in the Vitest worker before @workflow/world-local dynamically imports
// the compiled __step_registrations.mjs bundle, which externalises workspace TypeScript packages
// (@posthumous/services, @posthumous/db) that use extensionless relative imports.
register();
