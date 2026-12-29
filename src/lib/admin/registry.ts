import type { Command } from "./commands";
import { accountCommands } from "./accounts";
import { tenantCommands } from "./tenants";
import { policyCommands } from "./policy";

// Only explicitly registered business operations may pass through /run.
// Authentication and readiness have their own handlers.
export const registry: Readonly<Record<string, Command>> = Object.freeze({
  ...accountCommands,
  ...tenantCommands,
  ...policyCommands,
});
