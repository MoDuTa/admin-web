"use client";

import { useId } from "react";
import { ChevronDown } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import styles from "./platform-workspace.module.css";

// The five Figma popups share one presentation. The URL owns their selection.
export function PlatformFilter({ label, name, value, options, disabled = false, onChange }: {
  label: string; name: string; value: string; options: { value: string; label: string }[];
  disabled?: boolean; onChange: (value: string) => void;
}) {
  const id = useId();
  return <div className={styles.filter}>
    <label htmlFor={id}>{label}</label>
    <DropdownMenu>
      <DropdownMenuTrigger id={id} className={styles.filterTrigger} aria-label={name} disabled={disabled} data-value={value}>
        <span>{options.find(option => option.value === value)?.label}</span><ChevronDown size={12}/>
      </DropdownMenuTrigger>
      <DropdownMenuContent className={styles.filterPopup} align="start" sideOffset={6} aria-label={name}>
        <DropdownMenuGroup>
          <DropdownMenuLabel className={styles.filterTitle}>{name}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
            {options.map(option => <DropdownMenuRadioItem key={option.value} value={option.value} className={styles.filterOption} closeOnClick>{option.label}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  </div>;
}
