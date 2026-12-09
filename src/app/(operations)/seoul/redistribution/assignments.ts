"use client";

import { useEffect, useState } from "react";
import { drivers, proposals, vehicles, type Assignment, type Proposal } from "./proposals";

const prefix = "moduta:seoul:assignment:";

function getAssignment(id: string): Assignment | undefined {
  const value = localStorage.getItem(prefix + id);
  if (!value) return;
  try {
    const assignment = JSON.parse(value);
    if (assignment && drivers.includes(assignment.driver) && vehicles.includes(assignment.vehicle)) {
      return { driver: assignment.driver, vehicle: assignment.vehicle };
    }
  } catch {
    // An outdated mock record can be replaced with a new assignment.
  }
}

function readAssignments() {
  const result: Record<string, Assignment> = {};
  let allProposals: Proposal[] = proposals;
  try {
    const saved = JSON.parse(localStorage.getItem("moduta.proposals.v1") ?? "null");
    if (Array.isArray(saved)) allProposals = saved;
  } catch { allProposals = proposals; }
  for (const proposal of allProposals) {
    const assignment = proposal.assignment ?? getAssignment(proposal.id);
    if (assignment) result[proposal.id] = assignment;
  }
  return result;
}

export function useAssignments() {
  const [assignments, setAssignments] = useState<Record<string, Assignment>>(
    () => Object.fromEntries(proposals.flatMap(p => p.assignment ? [[p.id, p.assignment]] : [])),
  );

  useEffect(() => {
    const update = () => setAssignments(readAssignments());
    update();
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(prefix)) update();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("moduta-assignment", update);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener("moduta-assignment", update); };
  }, []);

  async function assign(id: string, next: Assignment) {
    function save() {
      const existing = proposals.find(p => p.id === id)?.assignment ?? getAssignment(id);
      if (!existing) localStorage.setItem(prefix + id, JSON.stringify(next));
      setAssignments(previous => ({ ...previous, [id]: existing ?? next }));
      window.dispatchEvent(new Event("moduta-assignment"));
      return !existing;
    }
    // Serialise submissions for the same proposal across open mock tabs.
    return navigator.locks ? navigator.locks.request(prefix + id, save) : save();
  }

  return { assignments, assign };
}
