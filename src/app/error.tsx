"use client";

import { SessionProblem } from "@/components/auth/SessionProblem";

// The parent boundary also handles errors thrown by the route group layouts.
export default function ErrorPage() {
  return <SessionProblem />;
}
