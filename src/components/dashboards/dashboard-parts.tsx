"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import styles from "./dashboard.module.css";

export function DashboardHeading({ title, children }: { title: string; children: ReactNode }) {
  return <header className={styles.heading}><h1>{title}</h1><p>{children}</p></header>;
}

export function Metrics({ items }: { items: readonly (readonly [label: string, value: string, note: string])[] }) {
  return <div className={styles.metrics}>{items.map(([label, value, note]) => (
    <Card key={label} className={styles.metric}><p>{label}</p><strong>{value}</strong><small>{note}</small></Card>
  ))}</div>;
}

export function Panel({ title, note, action, className = "", children }: {
  title: string; note: string; action?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <Card className={`${styles.panel} ${className}`}>
      <div className={styles.panelHead}><div><h2>{title}</h2><p>{note}</p></div>{action}</div>
      {children}
    </Card>
  );
}

export function DataTable({ title, columns, widths, rows }: {
  title: string; columns: string[]; widths: number[]; rows: { name: string; cells: ReactNode[] }[];
}) {
  const router = useRouter();
  const destination = title === "지역별 이용과 품질" ? "/national/statistics" : "/seoul/inventory";
  return (
    <Table aria-label={title} className={styles.table}>
      <colgroup>{widths.map((width, i) => <col key={columns[i]} style={{ width: `${width}%` }} />)}</colgroup>
      <TableHeader><TableRow>{columns.map((col) => <TableHead key={col} scope="col">{col}</TableHead>)}</TableRow></TableHeader>
      <TableBody>{rows.map(({ name, cells }) => <TableRow key={name} onClick={() => router.push(destination + "?item=" + encodeURIComponent(name))} className="cursor-pointer"><TableCell><button className="cursor-pointer text-left" onClick={event => { event.stopPropagation(); router.push(destination + "?item=" + encodeURIComponent(name)); }}>{name}</button></TableCell>{cells.map((cell, index) => <TableCell key={columns[index + 1]}>{cell}</TableCell>)}</TableRow>)}</TableBody>
    </Table>
  );
}

export function Facts({ rows }: { rows: readonly (readonly string[])[] }) {
  return <dl className={styles.facts}>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

export function Status({ children, tone }: { children: ReactNode; tone: "amber" | "red" | "blue" }) {
  return <Badge variant="outline" className={`${styles.badge} ${styles[tone]}`}>{children}</Badge>;
}
