import type { Command } from "./commands";
import { accountCommands } from "./accounts";
import { tenantCommands } from "./tenants";
import { budgetCommands } from "./mileage-budget";
import { ruleCommands } from "./mileage-rules";
import { paymentCommands } from "./payment";
import { policyCommands } from "./policy";
import { bikeCommands } from "./bikes";
import { stationCommands } from "./stations";
import { fieldCommands } from "./field";
import { reportCommands } from "./reports";
import { simulatorCommands } from "./simulator";

// Only explicitly registered business operations may pass through /run.
// Authentication and readiness have their own handlers.
export const registry: Readonly<Record<string, Command>> = Object.freeze({
  ...accountCommands,
  ...tenantCommands,
  ...policyCommands,
  ...ruleCommands,
  ...budgetCommands,
  ...paymentCommands,
  ...bikeCommands,
  ...stationCommands,
  ...fieldCommands,
  ...reportCommands,
  ...simulatorCommands,
});
