"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { object, type Profile } from "@/lib/admin/access";
import { call, RequestError } from "@/lib/admin/client";
import type { Params } from "@/lib/admin/commands";

export function date(value?: string | null) {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" })
    : "—";
}

export function values(form: HTMLFormElement): Record<string, string> {
  return Object.fromEntries(Array.from(new FormData(form), ([name, value]) => [name, String(value).trim()]));
}

export function uncertain(error: unknown) {
  return !(error instanceof RequestError) || !error.status || error.status >= 500 ||
    (error.status >= 200 && error.status < 300) || error.status === 401 ||
    ["ADMIN_CONTEXT", "GWY_TENANT_MISMATCH", "ACC_RESULT_UNCONFIRMED"].includes(error.code);
}

function businessError(error: unknown) {
  const message = error instanceof Error ? error.message : "처리 결과를 확인할 수 없습니다.";
  if (!(error instanceof RequestError) || error.status < 500) return message;
  const hints: Record<string, string> = {
    ACC_RESULT_UNCONFIRMED: "같은 요청 번호로 처리 결과를 확인해 주세요.",
    ACC_SESSION_SYNC_FAILED: "기존 세션과 동기화하지 못했습니다. 최신 계정 상태를 확인해 주세요.",
    ACC_TENANT_CHECK_UNAVAILABLE: "계정 관리가 가능한 지자체인지 확인할 수 없습니다.",
    POL_TENANT_STATUS_UNAVAILABLE: "정책을 적용할 지자체 상태를 확인할 수 없습니다.",
  };
  return Object.hasOwn(hints, error.code) ? hints[error.code] + " " + message : message;
}

export function useMutation() {
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(businessError(e));
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return { pending, run, error };
}

export function useRead<T>(profile: Profile, command: string, args: Params, list = false, active = true) {
  const [attempt, retry] = useState(0);
  const input = JSON.stringify(args);
  const key = JSON.stringify([profile.context, command, input, attempt]);
  const [result, setResult] = useState<{ key: string; data?: T; error?: string; next?: string | null; clock?: () => number }>();
  useEffect(() => {
    if (!active) {
      setResult(undefined);
      return;
    }
    const controller = new AbortController();
    call<T>(profile, command, JSON.parse(input), controller.signal).then(({ data, page, readAt }) => {
      if (controller.signal.aborted) return;
      // ACC-36 returns null when the driver has no stop request.
      if (data == null && !(command === "driverStopResult" && data === null)) throw new Error("조회 결과를 확인할 수 없습니다.");
      // Tenant history validates individual rows so a partial record does not hide its neighbours.
      const history = command === "ownTenantHistory" || command === "tenantHistory";
      if (list && (!Array.isArray(data) || (!history && !data.every(object)) || !page ||
        !(page.nextCursor === null || typeof page.nextCursor === "string"))) {
        throw new Error("목록 응답을 확인할 수 없습니다.");
      }
      const received = performance.now();
      const clock = typeof readAt === "number" ? () => readAt + performance.now() - received : undefined;
      setResult({ key, data, next: page?.nextCursor, clock });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ key, error: businessError(error) });
    });
    return () => controller.abort();
  }, [profile, command, input, key, list, active]);
  const refresh = () => retry(n => n + 1);
  const current = result?.key === key ? result : undefined;
  const feedback = !current ? <p role="status">조회 중입니다.</p> : current.error
    ? <div className="toolbar"><p role="alert">{current.error}</p><button type="button" onClick={refresh}>다시 시도</button></div>
    : null;
  return { data: current?.data, next: current?.next, clock: current?.clock, failed: !!current?.error, feedback, refresh };
}

export function usePages<T>(profile: Profile, command: string, params?: Params["params"], active = true) {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [pages, setPages] = useState<string[]>([]);
  const page = useRead<T[]>(profile, command, { params, query: { ...filters, size: 10, cursor: pages.at(-1) } }, true, active);
  function restart() {
    setPages([]);
    page.refresh();
  }
  function search(form: HTMLFormElement) {
    setFilters(values(form));
    restart();
  }
  const controls = <div className="toolbar pages">
    <button disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>이전</button>
    <span>{pages.length + 1}쪽</span>
    <button disabled={!page.next} onClick={() => page.next && setPages([...pages, page.next])}>다음</button>
    <button onClick={page.refresh}>새로고침</button>
  </div>;
  return { ...page, search, controls, restart };
}

export function Dialog({ title, children, onClose, pending = false }: {
  title: string; children: ReactNode; onClose: () => void; pending?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current!;
    const trigger = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element.showModal();
    return () => {
      element.close();
      document.body.style.overflow = overflow;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} aria-label={title}
    className="max-h-[90dvh] bg-white shadow-xl"
    onCancel={e => { e.preventDefault(); if (!pending) onClose(); }}>
    <div className="grid gap-3">
      <div className="toolbar dialog-title"><h2 className="mr-auto">{title}</h2>
        <button type="button" disabled={pending} onClick={onClose}>닫기</button>
      </div>
      {children}
    </div>
  </dialog>;
}

export function Facts({ items }: { items: Record<string, ReactNode> }) {
  return <dl className="grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2">
    {Object.entries(items).map(([label, value]) =>
      <div key={label}><dt className="muted">{label}</dt><dd className="break-words font-semibold">{value ?? "—"}</dd></div>)}
  </dl>;
}

export type Issued = { loginId?: string; temporaryPassword?: string | null; temporaryExpiresAt?: string | null };

export function Credential({ data }: { data: Issued }) {
  const [visible, show] = useState(false);
  return <>
    <Facts items={{ "로그인 ID": data.loginId, "임시 비밀번호 만료": date(data.temporaryExpiresAt) }} />
    {data.temporaryPassword ? <>
      <p className="muted">임시 비밀번호는 창을 닫으면 다시 확인할 수 없습니다. 본인에게 안전하게 전달해 주세요.</p>
      <div className="toolbar"><code>{visible ? data.temporaryPassword : "••••••••"}</code>
        <button type="button" onClick={() => show(!visible)}>{visible ? "숨기기" : "임시 비밀번호 보기"}</button>
      </div>
    </> : <p className="muted">비밀번호가 표시되지 않았습니다. 필요한 경우 임시 비밀번호를 재발급해 주세요.</p>}
  </>;
}
