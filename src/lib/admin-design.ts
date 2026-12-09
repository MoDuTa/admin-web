import fixtures from "./admin-fixtures.json";
import type { MockRole } from "./mock-auth";
import { fleet } from "./fleet";

export type Cell = { text: string; tone?: string };
export type Row = { id: string; cells: Cell[] };
export type Action = { label: string; primary?: boolean; selected?: boolean; id?: string };
export type Fact = { label: string; value: string };
export type Metric = { label: string; value: string; note?: string; unit?: string; dark?: boolean };
export type PanelModel = Partial<Metric> & {
  id: string; name: string; heading: string; note: string; x: number; y: number; width: number; height: number;
  kind: string; actions: Action[]; columns?: { text: string; width: number }[]; rows?: Row[];
  footer?: string; facts?: Fact[]; paragraphs?: { text: string; size: number; y: number }[];
  title?: string; subtitle?: string; controls?: { label: string; kind: string }[]; items?: Metric[];
  blocks?: { name: string; texts: string[] }[];
};
export type ScreenModel = {
  id: string; name: string; title: string; subtitle: string; role: MockRole; section: string;
  menus: { label: string; active?: boolean }[]; tabs: string[]; actions: Action[];
  panels: PanelModel[]; filters: { label: string; value: string }[];
};
export type DialogModel = {
  id: string; title: string; role: string; note: string; confirm: string;
  blockedReason?: string;
  fields: { label: string; value: string; placeholder: boolean }[]; facts: Fact[];
};

export const screens = fixtures.screens as ScreenModel[];
// Vehicle list and assignment use the same canonical capacity fixtures.
for (const screen of screens) for (const panel of screen.panels) {
  if (panel.id !== "290:13674") continue;
  panel.rows = panel.rows?.map(row => {
    const vehicle = fleet.find(vehicle => vehicle.name === row.cells[0].text);
    return vehicle ? { ...row, cells: row.cells.map((cell, index) => index === 2 ? { ...cell, text: `${vehicle.capacity}대` } : cell) } : row;
  });
}
export const dialogs = fixtures.dialogs as DialogModel[];

export const screenRoutes: Record<string, string> = {
  "290:9077": "/national", "290:9187": "/national/tenants", "290:9332": "/national/preparation",
  "290:9462": "/national/activation", "290:9590": "/national/status", "290:9718": "/national/accounts",
  "290:9847": "/national/integration", "290:9992": "/national/statistics", "290:10115": "/national/terms",
  "290:10244": "/national/mileage-rules", "290:10358": "/national/budget",
  "290:11223": "/seoul", "290:11349": "/seoul/bicycle-status", "290:11471": "/seoul/scans",
  "290:11598": "/seoul/return-correction", "290:11694": "/seoul/unlock-correction",
  "290:11791": "/seoul/inventory", "290:11996": "/seoul/transactions", "290:12174": "/seoul/statistics",
  "290:12346": "/seoul/settlements", "290:12499": "/seoul/redistribution", "290:12689": "/seoul/tasks",
  "290:12829": "/seoul/reports", "290:12965": "/seoul/maintenance", "290:13104": "/seoul/exceptions",
  "290:13243": "/seoul/stations", "290:13469": "/seoul/bicycles", "290:13610": "/seoul/vehicles",
  "290:13750": "/seoul/policies", "290:13884": "/seoul/passes", "290:14021": "/seoul/accounts",
  "290:14258": "/seoul/drivers", "290:14397": "/seoul/payments",
  "308:7134": "/platform", "308:7349": "/platform/incidents", "308:7486": "/platform/uptime",
  "308:7854": "/platform/health", "308:8042": "/platform/health?region=daejeon",
  "308:8230": "/platform/traffic", "308:8846": "/platform/circuit",
};

const aliases: Record<string, string> = {
  "참여 지자체": "/national/tenants", "중앙 테넌트": "/national/tenants", "중앙 운영·정책": "/national/integration",
  "지역별 이용 통계": "/national/statistics", "지역 상세 통계": "/national/statistics", "데이터 연동": "/national/integration",
  "플랫폼 약관": "/national/terms", "권한·계정": "/seoul/accounts", "지자체 자산·정책": "/seoul/stations",
  "작업·신고": "/seoul/redistribution", "지자체 운영 조회": "/seoul/inventory", "재고·예측 전체": "/seoul/inventory",
  "회수·정비 기록": "/seoul/maintenance", "운영 대시보드": "/platform", "운영시간": "/platform/uptime",
  "헬스체크": "/platform/health", "장애 이력": "/platform/incidents", "장애 기록 열기": "/platform/incidents",
  "실제 잠금 기록 확인": "/seoul/return-correction", "임시잠금 해제 신고 검토": "/seoul/unlock-correction",
  "임시잠금 해제 실패 보기": "/seoul/unlock-correction", "반납 확인 실패 보기": "/seoul/return-correction",
  "요청량 추이": "/platform/traffic", "헬스체크 정상": "/platform/health", "전체 요청량": "/platform/traffic",
  "서비스 최대 P95": "/platform/traffic", "HTTP 5xx 비율": "/platform/traffic", "Kafka Lag": "/platform/traffic",
  "현재 서킷": "/platform/circuit", "15분 차단 요청": "/platform/circuit", "후속 확인": "/platform/traffic",
  "최근 7일 장애": "/platform/incidents", "장애 상세": "/platform/incidents",
  "공통 로그인": "/login?id=sd.admin", "최초 비밀번호 변경": "/first-password",
  "뚝섬역·서울숲 6대 배차": "/seoul/redistribution?proposal=seongsu",
};

export function routeFor(label: string, role?: MockRole): string | undefined {
  const normalized = label.replace(/\s*[›〉]$/, "").trim();
  const matching = screens.find(screen => screen.name === normalized && (!role || screen.role === role));
  return matching ? screenRoutes[matching.id] : aliases[normalized];
}

export function screenForPath(path: string) {
  return screens.find(screen => screenRoutes[screen.id] === path);
}

// All national screens share the dashboard's menu order. Tenant workflow tabs
// belong to the same sidebar entry; the current URL determines selection.
export function nationalNavigation(pathname: string) {
  const dashboard = screenForPath("/national");
  const tenantRoute = routeFor("참여 지자체", "national");
  const tenantTabs = screenForPath(tenantRoute ?? "")?.tabs ?? [];
  const activeRoute = tenantTabs.some(tab => routeFor(tab, "national") === pathname)
    ? tenantRoute
    : pathname;

  return (dashboard?.menus ?? []).map(menu => {
    const href = routeFor(menu.label, "national") ?? "/national";
    return { label: menu.label, href, active: href === activeRoute };
  });
}

const localMenuLabels = ["서울시 현장 운영", "지자체 운영 조회", "작업·신고", "지자체 자산·정책", "권한·계정"];
const fieldOperationRoutes = ["/seoul", "/seoul/bicycle-status", "/seoul/scans"];
const parentTabs: Record<string, string> = {
  "/seoul/return-correction": "/seoul/exceptions",
  "/seoul/unlock-correction": "/seoul/exceptions",
};

// Sidebar groups and body tabs use the same route mapping, including details
// that belong to a parent tab rather than having a separate navigation entry.
export function navigationFor(role: MockRole, url: string) {
  const pathname = url.split(/[?#]/)[0];
  const tabPath = parentTabs[pathname] ?? pathname;
  const screen = screenForPath(tabPath);
  const localGroups = localMenuLabels.map(label => {
    const href = routeFor(label, "local")!;
    const tabs = href === "/seoul"
      ? fieldOperationRoutes.map(path => screenForPath(path)!.name)
      : screenForPath(href)?.tabs ?? [];
    return { label, href, tabs };
  });
  const localGroup = localGroups.find(group => group.href === tabPath || group.tabs.some(tab => routeFor(tab, "local") === tabPath));
  const menus = role === "national" ? nationalNavigation(pathname)
    : role === "local" ? localGroups.map(group => ({ label: group.label, href: group.href, active: group === localGroup }))
    : (screenForPath("/platform")?.menus ?? []).map(menu => {
      const href = routeFor(menu.label, "platform")!;
      return { label: menu.label, href, active: href === pathname };
    });
  const tabs = (role === "local" ? localGroup?.tabs ?? [] : screen?.tabs ?? []).map(label => {
    const href = routeFor(label, role)!;
    return { label, href, active: href === tabPath };
  });
  return { menus, tabs };
}

export function dialogFor(label: string, screenName = "") {
  const contextual: Record<string, string> = {
    "대표 계정 재발급": "대표 계정 재발급 확인", "승인·제외": "대여소 승인·제외",
    "연결 테스트": "PG 연결 테스트", "설정 변경": "PG 설정 변경",
    "임시 비밀번호 재발급": screenName.includes("기사") ? "기사 임시 비밀번호 재발급" : "담당자 임시 비밀번호 재발급",
    "계정 사용 중지": screenName.includes("기사") ? "기사 계정 상태 변경" : "담당자 계정 상태 변경",
    "계정 상태 변경": screenName.includes("기사") ? "기사 계정 상태 변경" : "담당자 계정 상태 변경",
    "반납 보정 검토": "반납 보정 검토 · RP-1207-16", "해제 실패 보정 검토": "해제 실패 보정 검토 · RP-1207-18",
    "재투입 배정": "배치 작업 배정", "보정 검토": "예외 보정 검토",
    "대여소 재투입": "배치 작업 배정", "발견 처리": "회수 대상 확인", "배정 변경": "작업 재배정",
  };
  const title = contextual[label] ?? label;
  return dialogs.find(dialog => dialog.title === title);
}
