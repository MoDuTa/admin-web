export type AuthQueryValue = string | string[] | undefined;
export type AuthSearchParams = Record<string, AuthQueryValue>;

// Repeated keys are ambiguous; do not pass arrays into string-only form props.
export function authQueryString(value: AuthQueryValue): string | undefined {
  return typeof value === "string" ? value : undefined;
}
