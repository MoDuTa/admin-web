import { central, local, platform, type Profile, type Role } from "./access";

export type Menu = {
  path: string;
  title: string;
  roles: readonly Role[];
  view: "start" | "accounts" | "assets" | "ops" | "policy" | "mileage" | "payment" | "simulator" | "waiting";
  note?: string;
};

const root = ["ROOT"] as const;
const catalog: Menu[] = [
  { path: "/national", title: "전국 운영 현황", roles: central, view: "start" },
  { path: "/national/tenants", title: "참여 지자체", roles: central, view: "accounts" },
  { path: "/national/accounts", title: "대표·담당자 계정", roles: central, view: "accounts" },
  { path: "/national/bicycles", title: "지역별 자전거", roles: central, view: "assets" },
  { path: "/national/reports", title: "지역별 신고 현황", roles: central, view: "ops" },
  { path: "/national/budget", title: "마일리지 예산", roles: central, view: "mileage" },
  { path: "/national/mileage-rules", title: "마일리지 지급 기준", roles: central, view: "mileage" },
  { path: "/national/terms", title: "플랫폼 약관 관리", roles: central, view: "policy" },
  { path: "/seoul", title: "현장 운영", roles: local, view: "start" },
  { path: "/seoul/preparation", title: "운영 준비", roles: local, view: "accounts" },
  { path: "/seoul/accounts", title: "담당자 계정", roles: local, view: "accounts" },
  { path: "/seoul/drivers", title: "기사 계정", roles: ["TENANT_MASTER"], view: "accounts" },
  { path: "/seoul/stations", title: "대여소 관리", roles: local, view: "assets" },
  { path: "/seoul/beacons", title: "비콘 점검", roles: local, view: "assets" },
  { path: "/seoul/bicycles", title: "자전거 관리", roles: local, view: "assets" },
  { path: "/seoul/inventory", title: "현장 지도·재고", roles: local, view: "assets" },
  { path: "/seoul/centers", title: "센터·기사 관할", roles: local, view: "ops" },
  { path: "/seoul/redistribution", title: "재배치·기사 배정", roles: local, view: "ops" },
  { path: "/seoul/reports", title: "신고·회수", roles: local, view: "ops" },
  { path: "/seoul/transactions", title: "거래 내역", roles: local, view: "payment" },
  { path: "/seoul/policies", title: "운영 정책", roles: local, view: "policy" },
  { path: "/platform", title: "운영 개요", roles: root, view: "start" },
  { path: "/platform", title: "업무 점검", roles: platform.filter(role => role !== "ROOT"), view: "start" },
  ...["uptime", "health", "traffic", "circuit", "incidents"].map((slug, index) => ({
    path: "/platform/" + slug, roles: root, view: "waiting" as const,
    title: ["운영시간", "헬스체크", "트래픽 분석", "서킷 브레이커", "장애 이력"][index],
  })),
  { path: "/platform/simulator", title: "시뮬레이터", roles: root, view: "simulator" },
  { path: "/platform/accounts", title: "운영 계정 관리", roles: root, view: "accounts" },
];

export function menusFor(profile: Profile) {
  return catalog.filter(menu => profile.sessionType === "NORMAL" && menu.roles.includes(profile.roleCode));
}
