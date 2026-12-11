import { screens, type Metric, type PanelModel, type Row } from "./admin-design";

// These fixtures and samples are the existing platform mock, not live telemetry.
// Figma determines presentation; it does not supply new measurements.
export type PlatformQuery = { region: "all" | "seoul" | "daejeon"; range: "15" | "60"; service: "all" | "payment" };
export type PlatformSearch = Record<string, string | string[] | undefined>;
export const platformAsOf = "2026.12.07 10:30:00 KST";
export const cityNames = { all: "전체 지자체", seoul: "서울특별시", daejeon: "대전광역시" };
export function platformQuery(search: PlatformSearch = {}): PlatformQuery {
  const first = (key: string) => Array.isArray(search[key]) ? search[key][0] : search[key];
  return { region: first("region") === "seoul" ? "seoul" : first("region") === "daejeon" ? "daejeon" : "all", range: first("range") === "60" ? "60" : "15", service: first("service") === "payment" ? "payment" : "all" };
}
export function platformPanel(id: string): PanelModel {
  const panel = screens.flatMap(screen => screen.panels).find(panel => panel.id === id);
  if (!panel) throw new Error(`Missing platform fixture ${id}`);
  return panel;
}
export function platformMetrics(screenId: string): Metric[] {
  return screens.find(screen => screen.id === screenId)?.panels.find(panel => panel.kind === "metrics")?.items ?? [];
}
export const numberFrom = (text: string) => Number(text.replace(/,/g, "").match(/[\d.]+/)?.[0] ?? 0);
export const count = (value: number) => value.toLocaleString("ko-KR");
const hourlyTraffic = [
  ["인증·계정", "28,500건", "7.9", "139 ms", "26건", "0.09%", "해당 없음"],
  ["대여·반납", "53,220건", "14.8", "226 ms", "95건", "0.18%", "반납 이벤트 18건"],
  ["결제", "18,480건", "5.1", "306 ms", "40건", "0.22%", "결제 이벤트 6건"],
  ["마일리지", "15,000건", "4.2", "108 ms", "18건", "0.12%", "해당 없음"],
  ["재배치 작업", "11,100건", "3.1", "121 ms", "14건", "0.13%", "해당 없음"],
  ["수요 예측", "6,900건", "1.9", "91 ms", "9건", "0.13%", "해당 없음"],
];
const requestSamples = { all: [34, 33, 36, 38, 41, 45, 40, 43, 54, 61, 49, 41, 34, 32, 31], payment: [4, 5, 4, 6, 8, 7, 5, 9, 10, 8, 6, 5, 6, 7, 6] };
const responseSamples = {
  "15": {
    "인증·계정": [118, 124, 128, 126, 132, 138, 142, 136, 149, 158, 151, 145, 139, 134, 129, 125],
    "대여·반납": [154, 158, 161, 164, 170, 178, 194, 202, 211, 224, 238, 241, 226, 208, 192, 184],
    "결제": [122, 130, 143, 139, 147, 160, 181, 175, 218, 286, 251, 232, 219, 188, 176, 168],
    "마일리지": [88, 91, 94, 92, 96, 102, 108, 104, 111, 119, 114, 109, 104, 99, 95, 92],
    "재배치 작업": [96, 101, 104, 102, 109, 115, 121, 118, 127, 136, 129, 124, 119, 114, 108, 103],
    "수요 예측": [72, 75, 78, 76, 81, 85, 91, 88, 94, 101, 97, 92, 88, 83, 79, 76],
  },
  "60": {
    "인증·계정": [126, 130, 134, 138, 143, 149, 156, 162, 169, 161, 153, 146, 139],
    "대여·반납": [178, 185, 192, 201, 209, 228, 236, 244, 252, 260, 248, 234, 222],
    "결제": [164, 172, 181, 176, 190, 214, 242, 268, 318, 294, 271, 249, 232],
    "마일리지": [92, 95, 99, 103, 108, 114, 121, 126, 132, 124, 117, 111, 105],
    "재배치 작업": [104, 109, 114, 119, 125, 132, 139, 145, 152, 143, 135, 128, 121],
    "수요 예측": [78, 81, 85, 89, 94, 99, 105, 111, 118, 109, 102, 96, 90],
  },
};
export const dailyLabels = ["12.01", "12.02", "12.03", "12.04", "12.05", "12.06", "12.07"];
export const outageSamples = { seoul: [0, 3, 0, 4, 2, 0, 9], daejeon: [1, 0, 0, 2, 0, 1, 3] };
const failureSamples = { seoul: [8, 12, 16, 10, 19, 13, 34], daejeon: [3, 4, 6, 4, 11, 7, 13] };

export function trafficData(query: Pick<PlatformQuery, "range" | "service">) {
  const hour = query.range === "60";
  const table = platformPanel("308:8345");
  const allRows: Row[] = hour ? hourlyTraffic.map((cells, i) => ({ id: `hour-${i}`, cells: cells.map(text => ({ text })) })) : table.rows ?? [];
  const rows = query.service === "payment" ? allRows.filter(row => row.cells[0].text === "결제") : allRows;
  const sum = (column: number) => rows.reduce((total, row) => total + numberFrom(row.cells[column].text), 0);
  const requests = sum(1), errors = sum(4), backlog = sum(6);
  const p95 = Math.max(...rows.map(row => numberFrom(row.cells[3].text)));
  const slowest = rows.find(row => numberFrom(row.cells[3].text) === p95)?.cells[0].text;
  const seconds = hour ? 3600 : 900;
  const average = (requests / seconds).toFixed(1);
  const errorRate = requests ? (errors / requests * 100).toFixed(2) : "0.00";
  const backlogNote = rows.filter(row => numberFrom(row.cells[6].text)).map(row => row.cells[6].text).join(" · ") || "처리 대기 없음";
  const metrics: Metric[] = [
    { label: "총 요청", value: `${count(requests)}건`, note: "응답 코드 전체" },
    { label: "평균 요청량", value: `${average} RPS`, note: `${count(requests)}건 ÷ ${count(seconds)}초` },
    { label: "가장 느린 서비스 P95", value: `${p95} ms`, note: `${slowest} 서비스` },
    { label: "서버 오류 (5xx)", value: `${count(errors)}건`, note: `오류율 ${errorRate}%` },
    { label: "이벤트 처리 대기", value: `${backlog}건`, note: backlogNote },
  ];
  const requestsSeries = requestSamples[query.service].map(value => hour ? Number((value * (query.service === "payment" ? .71 : 54 / 61)).toFixed(1)) : value);
  const serviceResponses = responseSamples[query.range];
  const responseSeries = serviceResponses["결제"].map((value, index) => query.service === "payment" ? value : Math.max(...Object.values(serviceResponses).map(samples => samples[index])));
  return { rows, metrics, requests, average, p95, errors, errorRate, backlog, backlogNote, requestsSeries, responseSeries, responseStepMinutes: hour ? 5 : 1, timeLabels: hour ? ["09:30", "09:50", "10:10", "10:30"] : ["10:15", "10:20", "10:25", "10:30"], interval: hour ? "09:30–10:30" : "10:15–10:30" };
}

export function healthData(region: PlatformQuery["region"]) {
  const seoul = platformPanel("308:7977").rows ?? [];
  const daejeon = platformPanel("308:8165").rows ?? [];
  const source = region === "all" ? [...seoul, ...daejeon] : region === "seoul" ? seoul : daejeon;
  const sum = (column: number) => source.reduce((total, row) => total + numberFrom(row.cells[column].text), 0);
  const success = sum(3), failure = sum(4), missing = sum(5), scheduled = success + failure + missing;
  const normal = source.filter(row => row.cells[2].text === "정상").length;
  const rows = region === "all" ? seoul.map(row => {
    const other = daejeon.find(item => item.cells[0].text === row.cells[0].text)!;
    return { ...row, cells: row.cells.map((cell, i) => i === 1 ? { text: "서울 · 대전" } : i >= 3 && i <= 5 ? { text: `${count(numberFrom(cell.text) + numberFrom(other.cells[i].text))}회` } : cell) };
  }) : source;
  const metrics: Metric[] = [
    { label: "현재 정상", value: `${normal} / ${source.length}`, note: "10:30:00 기준 · 30초 간격" },
    { label: "7일 성공", value: `${count(success)}회`, note: `예정 검사 대비 ${(success / scheduled * 100).toFixed(3)}%` },
    { label: "7일 실패", value: `${count(failure)}회`, note: "응답 실패 또는 제한시간 초과" },
    { label: "7일 미수집", value: `${count(missing)}회`, note: "관측 결과 미도착" },
    { label: "예정 검사", value: `${count(scheduled)}회`, note: `대상 ${source.length}개 · 최근 7일` },
  ];
  const dailyFailures = region === "all" ? failureSamples.seoul.map((value, i) => value + failureSamples.daejeon[i]) : failureSamples[region];
  return { rows, metrics, normal, total: source.length, success, failure, missing, scheduled, dailyFailures };
}

export function overviewData() {
  const traffic = trafficData({ range: "15", service: "all" });
  const health = healthData("all");
  const uptime = platformPanel("308:7268").rows ?? [];
  const refresh = platformPanel("308:7325").rows ?? [];
  const cities: Row[] = uptime.map(row => {
    const latest = refresh.find(item => item.cells[0].text === row.cells[0].text)!;
    return { id: row.id, cells: [{ text: row.cells[0].text === "서울" ? cityNames.seoul : cityNames.daejeon }, { text: `${row.cells[3].text}\n${row.cells[2].text}` }, row.cells[1], latest.cells[1], latest.cells[2], latest.cells[4], latest.cells[5]] };
  });
  const metrics: Metric[] = [
    { label: "정상 응답", value: `${health.normal} / ${health.total}`, note: "2개 도시 × 6개 서비스" },
    { label: "전체 요청량", value: `${traffic.average} RPS`, note: `15분 동안 ${count(traffic.requests)}건 수신` },
    { label: "가장 느린 서비스 P95", value: `${traffic.p95} ms`, note: "이용권 결제 응답시간" },
    { label: "서버 오류율 (5xx)", value: `${traffic.errorRate}%`, note: `전체 요청 중 ${traffic.errors}건 오류` },
    { label: "이벤트 처리 대기", value: `${traffic.backlog}건`, note: traffic.backlogNote },
  ];
  return { traffic, health, cities, metrics };
}
