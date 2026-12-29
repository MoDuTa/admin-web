"use client";

import { useState } from "react";
import { object, type Profile } from "@/lib/admin/access";
import { call, requestId, RequestError } from "@/lib/admin/client";
import { bikeAttempt, blockRejected, validBlockReceipt, type BikeAttempt } from "@/lib/admin/bikes";
import { useMutation } from "./AccountParts";

export type Props = { profile: Profile };
export type Editor = Props & { close: () => void; saved: (message: string) => void };
export const unknownResult = "응답을 확인할 수 없습니다. 처리 결과를 다시 조회해 주세요.";

// Keep the original key on a manual retry after an uncertain write.
export function useWrite(profile: Profile) {
  const [attempt, remember] = useState<BikeAttempt>();
  const mutation = useMutation();
  async function send(command: string, body: Record<string, unknown>, params?: Record<string, string>, keyed = false) {
    const next = keyed ? bikeAttempt(attempt, profile, command, body, params, requestId) : undefined;
    if (attempt?.block && !next) throw new Error("먼저 기존 단말 차단 결과를 확인해 주세요.");
    if (next) remember(next);
    try {
      const { data, httpStatus } = await call(profile, command, { body, params, key: next?.key });
      if (!object(data) || httpStatus !== (command === "bikeCreate" ? 201 : 200)) throw new Error(unknownResult);
      if (next?.block) {
        if (!validBlockReceipt(data, body)) throw new Error(unknownResult);
        remember(undefined);
      }
      return data;
    } catch (cause) {
      if (next?.block && cause instanceof RequestError && blockRejected(cause.status, cause.code)) remember(undefined);
      throw cause;
    }
  }
  return { ...mutation, send, retryBlock: attempt?.block };
}
