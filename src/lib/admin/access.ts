export const roles = {
  CENTRAL_MASTER: "행안부 대표 관리자",
  CENTRAL_GENERAL: "행안부 담당자",
  TENANT_MASTER: "지자체 대표 관리자",
  TENANT_GENERAL: "지자체 담당자",
  ROOT: "플랫폼 총괄 관리자",
  ACCOUNT_OPERATOR: "계정 운영 담당자",
  BILLING_OPERATOR: "청구 운영 담당자",
} as const;

export type Role = keyof typeof roles;
export const central = ["CENTRAL_MASTER", "CENTRAL_GENERAL"] as const;
export const local = ["TENANT_MASTER", "TENANT_GENERAL"] as const;
export const platform = ["ROOT", "ACCOUNT_OPERATOR", "BILLING_OPERATOR"] as const;

export type Profile = {
  context: string;
  roleCode: Role;
  tenantId: string | null;
  sessionType: "NORMAL" | "FIRST_CHANGE_RESTRICTED" | "READY_CHECK_PENDING";
  expiresAt: number;
};

export function home({ roleCode, sessionType }: Profile) {
  if (sessionType === "FIRST_CHANGE_RESTRICTED") return "/first-password";
  if (sessionType === "READY_CHECK_PENDING") return "/ready";
  if (roleCode.startsWith("TENANT_")) return "/seoul";
  if (roleCode.startsWith("CENTRAL_")) return "/national";
  return "/platform";
}

export const validTenant = (id: unknown): id is string =>
  typeof id === "string" && /^(?!000)\d{3}$/.test(id);

export const validPassword = (value: string) =>
  /^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[^a-zA-Z0-9])[!-~]{8,64}$/.test(value);

export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export const recoverySeconds = 60;
export const logoutUnconfirmed = "서버 로그아웃을 확인할 수 없습니다. 로그인 상태를 다시 확인해 주세요.";
