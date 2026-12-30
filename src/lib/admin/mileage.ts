import type { Params } from "./commands";
import { malformed, type Payload } from "./gateway";
import { budgetOverview, budgetResult } from "./mileage-budget";
import { validRules, validRuleSave } from "./mileage-rules";

// Keep unexpected status codes, mismatched writes and unrelated aggregates out of the browser.
export function checkedMileage(command: string, { query, body }: Params, result: Payload): Payload {
  const { httpStatus, data, page } = result;
  if (httpStatus !== 200) malformed();
  try {
    switch (command) {
      case "mileageRules":
        if (validRules(data, page, query)) return { httpStatus, data, page };
        break;
      case "mileageRulesSave":
        if (validRuleSave(data, body)) return { httpStatus, data };
        break;
      case "mileageBudgets":
        return { httpStatus, data: budgetOverview(query, data, httpStatus), readAt: Date.now() };
      case "mileageBudgetAdjust":
      case "mileageAnnualSave":
        return { httpStatus, data: budgetResult({ command, body }, data, httpStatus) };
    }
  } catch {
    malformed();
  }
  malformed();
}
