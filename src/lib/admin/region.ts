// A missing business record or route must not disable its entire region.
export function regionMessage(status: number, code: string, canSelect: boolean) {
  if (status === 404 && code === "GWY_TENANT_NOT_FOUND")
    return "해당 지자체를 찾을 수 없습니다. 지자체 정보를 확인해 주세요.";
  if (status === 410 && code === "GWY_TENANT_REMOVED")
    return "현재 해당 지자체의 지역 업무를 이용할 수 없습니다. " + (canSelect
      ? "다른 지자체를 선택하거나 운영 상태를 확인해 주세요."
      : "소속 지자체의 운영 상태를 확인해 주세요.");
}

// One lifetime for the list, details, lookups and mutations in a regional view.
// Never cache a region failure on the authenticated session.
export class RegionalRequests {
  private requests = new AbortController();
  private writes = 0;
  private blocked = false;

  constructor(readonly tenantId: string, private readonly canSelect: boolean,
              private readonly onStop: (message: string) => void) {}

  mount() {
    // React may re-run effects without discarding component state.
    if (!this.blocked && this.requests.signal.aborted) this.requests = new AbortController();
    return () => this.requests.abort();
  }

  async run<T>(write: boolean, signal: AbortSignal | undefined, send: (signal: AbortSignal) => Promise<T>) {
    const current = this.requests;
    const active = signal ? AbortSignal.any([current.signal, signal]) : current.signal;
    active.throwIfAborted();
    if (write) this.writes++;
    try {
      const result = await send(active);
      active.throwIfAborted();
      return result;
    } catch (error) {
      active.throwIfAborted();
      if (error instanceof Error && "code" in error && typeof error.code === "string" &&
          "status" in error && typeof error.status === "number") {
        const message = regionMessage(error.status, error.code, this.canSelect);
        if (message) {
          this.blocked = true;
          current.abort();
          this.onStop(message + (this.writes
            ? " 변경 결과를 확인할 수 없습니다. 이용이 가능해지면 다시 제출하기 전에 최신 상태를 확인해 주세요."
            : ""));
        }
      }
      throw error;
    } finally {
      if (write) this.writes--;
    }
  }
}
