"use client";

import { useId } from "react";
import styles from "./platform-workspace.module.css";

export type ChartSeries = { name: string; values: number[]; color: "green" | "blue" | "amber" };
const colors = { green: "#4B7767", blue: "#718295", amber: "#A47C4A" };

// The existing SVG chart approach, with data supplied by the shared mock model.
// Labels stay HTML-sized at narrow widths; only the plot scales with the card.
export function PlatformChart({ title, series, labels, unit, bars = false, ceiling }: { title: string; series: ChartSeries[]; labels: string[]; unit: string; bars?: boolean; ceiling?: number }) {
  const id = useId();
  const largest = Math.max(1, ...series.flatMap(item => item.values));
  const step = largest > 100 ? 100 : largest > 10 ? 10 : largest > 4 ? 5 : 1;
  const max = ceiling ? Math.max(ceiling, largest) : Math.ceil(largest / step) * step;
  const points = (values: number[]) => values.map((value, i) => `${i * 600 / Math.max(1, values.length - 1)},${130 - value / max * 124}`).join(" ");
  return <div className={styles.chart} data-chart={title} data-series={JSON.stringify(series.map(item => item.values))}>
    <div className={styles.plot}>
      <div className={styles.yAxis} aria-hidden="true"><span>{max}</span><span>{max / 2}</span><span>0</span></div>
      <svg viewBox="0 0 600 134" preserveAspectRatio="none" role="img" aria-labelledby={id}>
        <title id={id}>{`${title} (${unit}) · ${series.map(item => `${item.name}: ${item.values.join(", ")}`).join(" / ")}`}</title>
        {[6, 68, 130].map(y => <line key={y} x1="0" x2="600" y1={y} y2={y} stroke="#E7EDE8" strokeWidth="1" vectorEffect="non-scaling-stroke"/>)}
        {series.map((item, s) => <g key={item.name}>
          {bars ? item.values.map((value, i) => {
            const group = 600 / item.values.length;
            const width = Math.min(17, group * .62 / series.length);
            const clusterWidth = width * series.length + 4 * (series.length - 1);
            return <rect key={i} x={group * (i + .5) - clusterWidth / 2 + s * (width + 4)} y={130 - value / max * 124} width={width} height={value / max * 124} rx="2" fill={colors[item.color]}><title>{`${labels[i]} · ${item.name} ${value}${unit}`}</title></rect>;
          }) : <>
            <polygon points={`0,130 ${points(item.values)} 600,130`} fill={colors[item.color]} opacity=".06"/>
            <polyline points={points(item.values)} fill="none" stroke={colors[item.color]} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
            <circle cx="600" cy={130 - item.values[item.values.length - 1] / max * 124} r="2.7" fill={colors[item.color]}/>
          </>}
        </g>)}
      </svg>
    </div>
    <div className={styles.xAxis} aria-hidden="true" style={bars ? { display: "grid", gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))`, textAlign: "center" } : undefined}>{labels.map(label => <span key={label}>{label}</span>)}</div>
    {series.length > 1 && <div className={styles.legend}>{series.map(item => <span key={item.name}><i style={{ background: colors[item.color] }}/>{item.name}</span>)}</div>}
  </div>;
}

export function HealthRing({ normal, total }: { normal: number; total: number }) {
  const id = useId();
  return <div className={styles.ring}>
    <svg viewBox="0 0 100 100" role="img" aria-labelledby={id}><title id={id}>{`${total}개 서비스 중 ${normal}개 정상 응답`}</title><circle cx="50" cy="50" r="43" fill="none" stroke="#A47C4A" strokeWidth="8"/><circle cx="50" cy="50" r="43" fill="none" stroke="#4B7767" strokeWidth="8" strokeDasharray={`${normal / total * 270.18} 270.18`} transform="rotate(-90 50 50)"/></svg>
    <div aria-hidden="true"><strong>{normal} / {total}</strong><span>정상 응답</span></div>
  </div>;
}
