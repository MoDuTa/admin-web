/** Serialize mock writes across tabs without relying on stale React state. */
export async function withOperationLock<T>(write: () => T | Promise<T>): Promise<T> {
  if (!navigator.locks) throw new Error("이 브라우저에서는 안전하게 저장할 수 없습니다. 최신 Chrome에서 다시 시도해 주세요.");
  return navigator.locks.request("moduta.mock.operations", write);
}

export const storageMessage = "브라우저 저장소를 사용할 수 없습니다. 저장소 접근을 허용한 뒤 다시 시도해 주세요.";
