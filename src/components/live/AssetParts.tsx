"use client";

import { useRef } from "react";
import { object, type Profile } from "@/lib/admin/access";
import { call, requestId } from "@/lib/admin/client";
import { useMutation } from "./AccountParts";

export type Props = { profile: Profile };
export type Editor = Props & { close: () => void; saved: (message: string) => void };
export const unknownResult = "응답을 확인할 수 없습니다. 처리 결과를 다시 조회해 주세요.";

// Keep the original key on a manual retry after an uncertain write.
export function useWrite(profile: Profile) {
  const last = useRef<{ fingerprint: string; key: string } | null>(null);
  const mutation = useMutation();
  async function send(command: string, body: Record<string, unknown>, params?: Record<string, string>, keyed = false) {
    const fingerprint = JSON.stringify([command, body, params]);
    if (keyed && last.current?.fingerprint !== fingerprint) last.current = { fingerprint, key: requestId() };
    const { data, httpStatus } = await call(profile, command, { body, params, key: keyed ? last.current?.key : undefined });
    if (!object(data) || httpStatus !== (command === "bikeCreate" ? 201 : 200)) throw new Error(unknownResult);
    return data;
  }
  return { ...mutation, send };
}
