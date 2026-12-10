// Browser-local fixtures for the clickable prototype.
export type MockRole = "national" | "local" | "platform";

export interface MockAccount {
  id: string;
  email: string;
  role: MockRole;
  organization: string;
  label: string;
  representative: boolean;
}

export const accounts: readonly MockAccount[] = [
  { id: "central.ops", email: "central.ops@moduta.example", role: "national", organization: "행정안전부", label: "행정안전부", representative: false },
  { id: "sd.admin", email: "sd.admin@moduta.example", role: "local", organization: "서울특별시", label: "지자체 담당자", representative: true },
  { id: "sd.operator", email: "sd.operator@moduta.example", role: "local", organization: "서울특별시", label: "지자체 담당자", representative: false },
  { id: "platform.ops", email: "platform.ops@moduta.example", role: "platform", organization: "플랫폼 운영진", label: "플랫폼 운영진", representative: false },
  { id: "central.first", email: "central.first@moduta.example", role: "national", organization: "행정안전부", label: "행정안전부", representative: false },
  { id: "platform.first", email: "platform.first@moduta.example", role: "platform", organization: "플랫폼 운영진", label: "플랫폼 운영진", representative: false },
];

const prefix = "moduta.mock.";
const active = prefix + "active";
const pending = prefix + "first-password";
const latestMail = prefix + "mail-link";
const temporaryIds = ["sd.admin", "central.first", "platform.first"];
export const temporaryPassword = "Temp!2026";

export class MockAuthStorageError extends Error {
  constructor(action: string) {
    super(action + " 브라우저 저장소 접근을 허용한 뒤 다시 시도해 주세요.");
    this.name = "MockAuthStorageError";
  }
}

export class MockPasswordSavedError extends Error {
  constructor(action: string) {
    super(`새 비밀번호는 저장되었지만 ${action}에 실패했습니다. 브라우저 저장소 접근을 허용한 뒤 새 비밀번호로 로그인해 주세요.`);
    this.name = "MockPasswordSavedError";
  }
}

function accessStorage<T>(action: string, operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof MockAuthStorageError) throw error;
    throw new MockAuthStorageError(action);
  }
}

export function findAccount(id: string | null) {
  return typeof id === "string" ? accounts.find((a) => a.id === id.trim().toLowerCase()) ?? null : null;
}

export function canEditPaymentSettings(account: MockAccount | null): boolean {
  return account?.role === "local" && account.representative === true;
}

export function accountHome(account: MockAccount) {
  return { national: "/national", local: "/seoul", platform: "/platform" }[account.role];
}

export function readSession() {
  return accessStorage("로그인 정보를 조회하지 못했습니다.", () => findAccount(sessionStorage.getItem(active)));
}

export function readPendingAccount() {
  return accessStorage("최초 비밀번호 변경 상태를 조회하지 못했습니다.", () => {
    const account = findAccount(sessionStorage.getItem(pending));
    if (!account) return null;
    if (!temporaryIds.includes(account.id) || localStorage.getItem(passwordKey(account.id)) !== null) {
      // A different tab may have completed the change while this tab was pending.
      sessionStorage.removeItem(pending);
      return null;
    }
    return account;
  });
}

export function signOut() {
  accessStorage("로그아웃 정보를 저장하지 못했습니다.", () => {
    sessionStorage.removeItem(active);
    sessionStorage.removeItem(pending);
  });
}

const passwordKey = (id: string) => prefix + "password." + id;
const readPassword = (id: string) => accessStorage("비밀번호 정보를 조회하지 못했습니다.", () => localStorage.getItem(passwordKey(id)));

async function digest(account: MockAccount, password: string) {
  const value = new TextEncoder().encode(account.id + "\0" + password);
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", value));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function login(id: string, password: string, firstOnly = false) {
  const account = findAccount(id);
  if (!account) throw new Error("관리자 ID와 비밀번호를 확인하세요.");
  const saved = readPassword(account.id);
  const temporary = temporaryIds.includes(account.id) && saved === null;
  const matches = saved !== null
    ? saved === await digest(account, password)
    : password === (temporary ? temporaryPassword : "1234");
  if (!matches) throw new Error("관리자 ID와 비밀번호를 확인하세요.");
  if (firstOnly && !temporary) throw new Error("최초 비밀번호 변경이 완료된 계정입니다. 로그인 버튼을 눌러 주세요.");
  signOut();
  accessStorage("로그인 정보를 저장하지 못했습니다.", () => sessionStorage.setItem(temporary ? pending : active, account.id));
  return temporary ? "/first-password" : accountHome(account);
}

export async function finishFirstPassword(password: string) {
  const account = readPendingAccount();
  if (!account) {
    throw new Error("최초 변경을 마쳤다면 새 비밀번호로 일반 로그인하세요. 아직 변경하지 않았다면 임시 비밀번호로 다시 로그인하세요.");
  }
  if (password === temporaryPassword) throw new Error("임시 비밀번호와 다른 비밀번호를 입력하세요.");
  const saved = await digest(account, password);
  if (readPassword(account.id) !== null) {
    throw new Error("최초 변경이 완료되었습니다. 새 비밀번호로 로그인하세요.");
  }
  accessStorage("새 비밀번호를 저장하지 못했습니다.", () => {
    localStorage.setItem(passwordKey(account.id), saved);
  });
  try {
    sessionStorage.removeItem(pending);
    sessionStorage.setItem(active, account.id);
  } catch { throw new MockPasswordSavedError("로그인 세션 활성화"); }
  return accountHome(account);
}

interface MockMail {
  id: string;
  token: string;
}

const mailKey = (id: string) => prefix + "mail." + id;

export function requestReset(email: string) {
  const account = accounts.find((a) => a.email === email.trim().toLowerCase());
  const token = account ? crypto.randomUUID() : null;
  accessStorage("재설정 메일을 요청하지 못했습니다.", () => {
    if (!account || !token) {
      localStorage.removeItem(latestMail);
      return;
    }
    localStorage.setItem(mailKey(account.id), token);
    localStorage.setItem(latestMail, token);
  });
  return account ?? null;
}

// Only the mock-mail preview uses the most recent request. Link validation never does.
export function readLatestMail(): MockMail | null {
  const token = accessStorage("최근 모의 메일을 조회하지 못했습니다.", () => localStorage.getItem(latestMail));
  return readMail(token);
}

export function readMail(token: string | null | undefined): MockMail | null {
  if (typeof token !== "string" || !token) return null;
  const account = accessStorage("재설정 링크를 조회하지 못했습니다.", () =>
    accounts.find((a) => localStorage.getItem(mailKey(a.id)) === token),
  );
  return account ? { id: account.id, token } : null;
}

export async function finishReset(token: string, password: string) {
  const mail = readMail(token);
  const account = findAccount(mail?.id ?? null);
  if (!account) throw new Error("재설정 링크를 다시 요청하세요.");
  const saved = await digest(account, password);
  if (!readMail(token)) throw new Error("재설정 링크를 다시 요청하세요.");
  accessStorage("새 비밀번호를 저장하지 못했습니다.", () => {
    localStorage.setItem(passwordKey(account.id), saved);
  });
  try {
    localStorage.removeItem(mailKey(account.id));
    if (localStorage.getItem(latestMail) === token) localStorage.removeItem(latestMail);
    signOut();
  } catch { throw new MockPasswordSavedError("재설정 링크 정리 또는 로그아웃"); }
}
