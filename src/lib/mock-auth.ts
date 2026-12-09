// Browser-local fixtures for the clickable prototype.
export type MockRole = "national" | "local" | "platform";

export interface MockAccount {
  id: string;
  email: string;
  role: MockRole;
  organization: string;
  label: string;
}

export const accounts: readonly MockAccount[] = [
  { id: "central.ops", email: "central.ops@moduta.example", role: "national", organization: "행정안전부", label: "행정안전부" },
  { id: "sd.admin", email: "sd.admin@moduta.example", role: "local", organization: "서울특별시", label: "지자체 담당자" },
  { id: "sd.operator", email: "sd.operator@moduta.example", role: "local", organization: "서울특별시", label: "지자체 담당자" },
  { id: "platform.ops", email: "platform.ops@moduta.example", role: "platform", organization: "플랫폼 운영진", label: "플랫폼 운영진" },
  { id: "central.first", email: "central.first@moduta.example", role: "national", organization: "행정안전부", label: "행정안전부" },
  { id: "platform.first", email: "platform.first@moduta.example", role: "platform", organization: "플랫폼 운영진", label: "플랫폼 운영진" },
];

const prefix = "moduta.mock.";
const active = prefix + "active";
const pending = prefix + "first-password";
const latestMail = prefix + "mail-link";
const temporaryIds = ["sd.admin", "central.first", "platform.first"];
export const temporaryPassword = "Temp!2026";

export function findAccount(id: string | null) {
  return accounts.find((a) => a.id === id?.trim().toLowerCase()) ?? null;
}

export function accountHome(account: MockAccount) {
  return { national: "/national", local: "/seoul", platform: "/platform" }[account.role];
}

export function readSession() {
  return findAccount(sessionStorage.getItem(active));
}

export function readPendingAccount() {
  return findAccount(sessionStorage.getItem(pending));
}

export function signOut() {
  sessionStorage.removeItem(active);
  sessionStorage.removeItem(pending);
}

const passwordKey = (id: string) => prefix + "password." + id;

async function digest(account: MockAccount, password: string) {
  const value = new TextEncoder().encode(account.id + "\0" + password);
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", value));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function login(id: string, password: string, firstOnly = false) {
  const account = findAccount(id);
  if (!account) throw new Error("관리자 ID와 비밀번호를 확인하세요.");
  const saved = localStorage.getItem(passwordKey(account.id));
  const temporary = temporaryIds.includes(account.id) && saved === null;
  const matches = saved !== null
    ? saved === await digest(account, password)
    : password === (temporary ? temporaryPassword : "1234");
  if (!matches) throw new Error("관리자 ID와 비밀번호를 확인하세요.");
  if (firstOnly && !temporary) throw new Error("최초 비밀번호 변경이 완료된 계정입니다. 로그인 버튼을 눌러 주세요.");
  signOut();
  sessionStorage.setItem(temporary ? pending : active, account.id);
  return temporary ? "/first-password" : accountHome(account);
}

export async function finishFirstPassword(password: string) {
  const account = readPendingAccount();
  if (!account || localStorage.getItem(passwordKey(account.id)) !== null) {
    throw new Error("로그인 화면에서 임시 비밀번호로 다시 로그인하세요.");
  }
  if (password === temporaryPassword) throw new Error("임시 비밀번호와 다른 비밀번호를 입력하세요.");
  const saved = await digest(account, password);
  if (localStorage.getItem(passwordKey(account.id)) !== null) {
    throw new Error("최초 변경이 완료되었습니다. 새 비밀번호로 로그인하세요.");
  }
  localStorage.setItem(passwordKey(account.id), saved);
  sessionStorage.removeItem(pending);
  sessionStorage.setItem(active, account.id);
  return accountHome(account);
}

interface MockMail {
  id: string;
  token: string;
}

const mailKey = (id: string) => prefix + "mail." + id;

export function requestReset(email: string) {
  const account = accounts.find((a) => a.email === email.trim().toLowerCase());
  if (!account) {
    localStorage.removeItem(latestMail);
    return null;
  }
  const token = crypto.randomUUID();
  localStorage.setItem(mailKey(account.id), token);
  localStorage.setItem(latestMail, token);
  return account;
}

export function readMail(token?: string | null): MockMail | null {
  const candidate = token ?? localStorage.getItem(latestMail);
  if (!candidate) return null;
  const account = accounts.find((a) => localStorage.getItem(mailKey(a.id)) === candidate);
  return account ? { id: account.id, token: candidate } : null;
}

export async function finishReset(token: string, password: string) {
  const mail = readMail(token);
  const account = findAccount(mail?.id ?? null);
  if (!account) throw new Error("재설정 링크를 다시 요청하세요.");
  const saved = await digest(account, password);
  if (!readMail(token)) throw new Error("재설정 링크를 다시 요청하세요.");
  localStorage.setItem(passwordKey(account.id), saved);
  localStorage.removeItem(mailKey(account.id));
  if (localStorage.getItem(latestMail) === token) localStorage.removeItem(latestMail);
  signOut();
}
