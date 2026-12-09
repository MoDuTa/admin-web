import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { ComponentProps, ReactNode } from "react";

export function AuthField({ label, id, ...input }: ComponentProps<"input"> & { label: string; id: string }) {
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <Input id={id} name={id} {...input} />
    </div>
  );
}

export function Submit({ children, disabled }: { children: ReactNode; disabled?: boolean }) {
  return <Button type="submit" className="auth-primary" disabled={disabled}>{children}</Button>;
}
