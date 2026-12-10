"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { navigationFor, screenForPath } from "@/lib/admin-design";
import styles from "./workspace.module.css";

export function OperationTabs({ className = styles.tabs }: { className?: string }) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  const screen = screenForPath(pathname);
  const navigation = screen ? navigationFor(screen.role, pathname) : null;

  useEffect(() => {
    const container = nav.current;
    const active = container?.querySelector('[aria-current="page"]');
    if (!container || !active) return;
    const bounds = container.getBoundingClientRect();
    const selected = active.getBoundingClientRect();
    if (selected.left < bounds.left) container.scrollLeft += selected.left - bounds.left;
    else if (selected.right > bounds.right) container.scrollLeft += selected.right - bounds.right;
  }, [pathname]);

  if (!navigation?.tabs.length) return null;
  const section = navigation.menus.find(menu => menu.active)?.label ?? screen?.section;
  return <nav ref={nav} className={className} aria-label={section + " 탭"}>
    {navigation.tabs.map(tab => <Link key={tab.href} href={tab.href} aria-current={tab.active ? "page" : undefined}>{tab.label}</Link>)}
  </nav>;
}
