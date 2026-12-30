type Failure = "missing" | "network" | "auth" | "timeout";
type MapsWindow = Window & typeof globalThis & {
  naver?: { maps?: { Map?: unknown } };
  navermap_authFailure?: () => void;
  [callback: `modutaMapsReady${number}`]: (() => void) | undefined;
};

export class MapLoadError extends Error {
  constructor(readonly code: Failure) {
    super(code);
  }
}

const authListeners = new Set<() => void>();
let sdk: Promise<void> | undefined;
let attempt = 0;

export function onNaverAuthFailure(listener: () => void): () => void {
  authListeners.add(listener);
  return () => { authListeners.delete(listener); };
}

async function readClientId(signal: AbortSignal) {
  const response = await fetch("/internal/map-config", { cache: "no-store", signal });
  if (!response.ok) throw new MapLoadError("network");
  const { clientId } = await response.json();
  if (clientId === null) return "";
  if (typeof clientId !== "string") throw new MapLoadError("network");
  return clientId.trim();
}

export function loadNaverMaps(): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new MapLoadError("network"));
  }
  if (sdk) return sdk;

  const target = window as MapsWindow;
  const callback = `modutaMapsReady${++attempt}` as const;
  const controller = new AbortController();
  const script = document.createElement("script");
  const previousAuthFailure = target.navermap_authFailure;

  sdk = new Promise<void>((resolve, reject) => {
    let check: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => fail("timeout"), 10_000);
    function clearLoading() {
      clearTimeout(timer);
      clearTimeout(check);
      delete target[callback];
      script.onerror = null;
    }

    function fail(code: Failure) {
      if (controller.signal.aborted) return;
      controller.abort();
      clearLoading();
      script.remove();
      if (target.navermap_authFailure === authFailure) {
        target.navermap_authFailure = previousAuthFailure;
      }
      sdk = undefined;
      reject(new MapLoadError(code));
    }

    // 인증 오류가 SDK 준비 이후에 도착해도 다음 시도에서는 설정을 새로 읽는다.
    function authFailure() {
      if (controller.signal.aborted) return;
      fail("auth");
      for (const listener of authListeners) listener();
      previousAuthFailure?.();
    }

    readClientId(controller.signal).then(clientId => {
      if (controller.signal.aborted) return;
      if (!clientId) return fail("missing");

      const url = new URL("https://oapi.map.naver.com/openapi/v3/maps.js");
      url.searchParams.set("ncpKeyId", clientId);
      url.searchParams.set("callback", callback);
      target.navermap_authFailure = authFailure;
      // The callback may run before the SDK finishes publishing its constructors.
      // Keep the original deadline and ignore callbacks from cancelled loads.
      function ready(remaining = 20) {
        if (controller.signal.aborted) return;
        if (typeof target.naver?.maps?.Map === "function") {
          clearLoading();
          resolve();
        } else if (remaining > 0) {
          check = setTimeout(() => ready(remaining - 1), 50);
        } else fail("network");
      }
      target[callback] = () => {
        delete target[callback];
        ready();
      };
      script.async = true;
      script.referrerPolicy = "origin";
      script.onerror = () => fail("network");
      script.src = url.href;
      document.head.appendChild(script);
    }).catch(() => fail("network"));
  });

  return sdk;
}
