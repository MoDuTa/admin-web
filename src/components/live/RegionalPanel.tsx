"use client";

import { useLayoutEffect, useState, type ReactNode } from "react";
import type { Profile } from "@/lib/admin/access";
import { RegionalRequests } from "@/lib/admin/region";

type Props = {
  profile: Profile;
  tenantId: string;
  children: (local: Profile) => ReactNode;
};

function Region({ profile, tenantId, children }: Props) {
  const [message, stop] = useState("");
  const [local] = useState(() => ({
    ...profile, region: new RegionalRequests(tenantId, !profile.tenantId, stop),
  }));
  useLayoutEffect(() => local.region.mount(), [local]);
  if (message) return <section className="panel">
    <h2>지자체 {tenantId} 업무 이용 불가</h2>
    <p role="alert">{message}</p>
  </section>;
  return children(local);
}

// Keep navigation and the central tenant selector outside the failed region.
export function RegionalPanel(props: Props) {
  return <Region key={props.profile.context + ":" + props.tenantId} {...props}/>;
}
