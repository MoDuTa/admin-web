"use client";

import { useId, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { routeFor } from "@/lib/admin-design";
import styles from "./dashboard.module.css";

export function DetailButton({ title, trigger, className = "", children }: {
  title: string; trigger?: ReactNode; className?: string; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const router = useRouter();
  const destination = routeFor(title);
  return (
    <>
      <Button type="button" variant="outline" aria-haspopup={destination ? undefined : "dialog"} className={`${styles.action} ${className}`} onClick={() => destination ? router.push(destination) : dialog.current?.showModal()}>{trigger ?? title}</Button>
      <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId}>
        <h2 id={titleId}>{title}</h2>{children}
        <form method="dialog"><Button autoFocus type="submit" variant="outline" className={styles.action}>닫기</Button></form>
      </dialog>
    </>
  );
}
