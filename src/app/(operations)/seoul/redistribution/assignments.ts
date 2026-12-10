"use client";

import { useCallback, useEffect, useState } from "react";
import { recordAssignedTask } from "@/lib/workspace-store";
import { fleet, fleetWorkspaceKey } from "@/lib/fleet";
import {
  assignmentStoragePrefix, assignProposal, createProposal, editProposal, proposalsStorageKey,
  readRedistributionState, recoverAssignedTasks, redistributionEvent, type RedistributionState,
} from "@/lib/redistribution-store";
import { proposals, type Assignment, type Proposal } from "./proposals";

const initial: RedistributionState = {
  proposals,
  assignments: Object.fromEntries(proposals.flatMap(proposal => proposal.assignment ? [[proposal.id, proposal.assignment]] : [])),
  fleet: [...fleet],
};
const message = (failure: unknown) => failure instanceof Error ? failure.message : "저장소를 확인한 뒤 다시 시도해 주세요.";

export function useAssignments() {
  const [state, setState] = useState(initial);
  const [ready, setReady] = useState(false);
  const [readError, setReadError] = useState("");
  const [recoveryError, setRecoveryError] = useState("");
  const [recovering, setRecovering] = useState(false);

  const refresh = useCallback(() => {
    try {
      setState(readRedistributionState());
      setReady(true);
      setReadError("");
      return true;
    } catch (failure) {
      setReady(false);
      setReadError(message(failure));
      return false;
    }
  }, []);

  const retry = useCallback(async () => {
    if (!refresh()) return;
    setRecovering(true);
    try {
      await recoverAssignedTasks(recordAssignedTask);
      setRecoveryError("");
    } catch (failure) { setRecoveryError(message(failure)); }
    finally { refresh(); setRecovering(false); }
  }, [refresh]);

  useEffect(() => {
    void retry();
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === proposalsStorageKey || event.key === fleetWorkspaceKey || event.key.startsWith(assignmentStoragePrefix)) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(redistributionEvent, refresh);
    window.addEventListener("moduta-workspace", refresh);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(redistributionEvent, refresh); window.removeEventListener("moduta-workspace", refresh); };
  }, [refresh, retry]);

  async function assign(expected: Proposal, assignment: Assignment) {
    try {
      const saved = await assignProposal(expected.id, assignment, recordAssignedTask, expected);
      setRecoveryError("");
      return saved;
    } catch (failure) {
      setRecoveryError(message(failure));
      throw failure;
    } finally { refresh(); }
  }

  async function create(input: Parameters<typeof createProposal>[0]) {
    try { return await createProposal(input); }
    finally { refresh(); }
  }

  async function edit(id: string, input: Parameters<typeof editProposal>[1], expected: Proposal) {
    try { await editProposal(id, input, expected); }
    finally { refresh(); }
  }

  return { ...state, ready, error: readError || recoveryError, recovering, retry, assign, create, edit };
}
