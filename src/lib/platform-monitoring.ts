export const monitoringMinutes = [
  "10:15", "10:16", "10:17", "10:18", "10:19", "10:20", "10:21", "10:22",
  "10:23", "10:24", "10:25", "10:26", "10:27", "10:28", "10:29", "10:30",
] as const;

export type MonitoringMinute = typeof monitoringMinutes[number];
export type MonitoringCity = "seoul" | "daejeon";
export type MetricKey = "requests" | "p95" | "timeouts";
export type ServiceStatus = "정상" | "지연";

export interface PaymentSample {
  time: MonitoringMinute;
  requests: number;
  p95: number;
  timeouts: number;
}

export interface MonitoringIncident {
  id: string;
  time: MonitoringMinute;
  event: string;
  title: string;
  service: string;
  impact: ServiceStatus;
  status: "대응 중" | "복구 완료";
  cause: string;
}

export interface CityMonitoring {
  id: MonitoringCity;
  name: string;
  shortName: string;
  services: { rental: ServiceStatus; returns: ServiceStatus; payment: ServiceStatus };
  samples: readonly PaymentSample[];
  incidents: readonly MonitoringIncident[];
}

export const latestMinute = monitoringMinutes[monitoringMinutes.length - 1];
export const demonstrationThresholds = { p95: 500, timeouts: 1.0 } as const;

// Fixed one-minute samples for the Figma demonstration. No clock, polling, or API.
function samples(requests: readonly number[], p95: readonly number[], timeouts: readonly number[]): PaymentSample[] {
  return monitoringMinutes.map((time, index) => ({ time, requests: requests[index], p95: p95[index], timeouts: timeouts[index] }));
}

export const monitoringCities: Record<MonitoringCity, CityMonitoring> = {
  seoul: {
    id: "seoul", name: "서울특별시", shortName: "서울",
    services: { rental: "정상", returns: "정상", payment: "지연" },
    samples: samples(
      [4.2, 4.3, 4.1, 4.4, 4.6, 4.5, 4.8, 4.5, 4.6, 5.0, 5.8, 5.6, 5.4, 5.3, 5.2, 5.1],
      [180, 190, 200, 192, 194, 200, 193, 198, 192, 197, 198, 196, 210, 590, 900, 840],
      [0, 0, 0.2, 0, 0, 0, 0, 0.2, 0, 0, 0, 0, 0.2, 1.1, 2.2, 1.6],
    ),
    incidents: [
      { id: "seoul-payment-1028", time: "10:28", event: "이용권 결제 승인 지연", title: "PG 결제 승인 응답 지연", service: "결제 승인", impact: "지연", status: "대응 중", cause: "PG 응답시간 초과" },
      { id: "seoul-return-1021", time: "10:21", event: "반납 확인 응답시간 회복", title: "반납 확인 응답시간 회복", service: "반납", impact: "정상", status: "복구 완료", cause: "반납 확인 응답 정상화" },
    ],
  },
  daejeon: {
    id: "daejeon", name: "대전광역시", shortName: "대전",
    services: { rental: "정상", returns: "정상", payment: "정상" },
    samples: samples(
      [3.2, 3.1, 3.0, 3.2, 3.2, 3.1, 3.0, 3.2, 3.4, 3.3, 3.2, 3.2, 3.4, 3.3, 3.2, 3.2],
      [180, 188, 175, 190, 188, 180, 176, 186, 190, 182, 180, 188, 184, 180, 190, 182],
      [0, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ),
    incidents: [],
  },
};

export function monitoringView(cityId: MonitoringCity, selectedTime: MonitoringMinute | null) {
  const city = monitoringCities[cityId];
  const sample = city.samples.find(point => point.time === (selectedTime ?? latestMinute))!;
  const currentIncident = city.incidents.find(incident => incident.status === "대응 중");
  const selectedIncident = city.incidents.find(incident => incident.time === selectedTime);
  return { city, sample, currentIncident, incident: selectedIncident ?? currentIncident };
}

export function metricValue(metric: MetricKey, value: number) {
  return metric === "p95" ? value.toFixed(0) : value.toFixed(1);
}
