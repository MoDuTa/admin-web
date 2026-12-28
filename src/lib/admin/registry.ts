import type { Command } from "./commands";

// Only explicitly registered business operations may pass through /run.
// Authentication and readiness have their own handlers.
export const registry: Readonly<Record<string, Command>> = {};
