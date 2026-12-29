"use client";

import { useState, type ReactNode } from "react";
import { type Profile } from "@/lib/admin/access";
import {
  isReadiness, matchesTransactions, matchesFilters, isAction, isDevice, isBeacon, resetLookup, searchError, targets,
  type Action, type Anomaly, type Device, type Lookup,
} from "@/lib/admin/simulator";
import { Metrics } from "@/components/dashboards/dashboard-parts";
import styles from "@/components/dashboards/dashboard.module.css";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { date, Facts, useRead, values } from "./AccountParts";

const tabs = {
  simulatorReadiness: "준비 상태", simulatorDevices: "가상 단말", simulatorBeacons: "가상 비콘",
  simulatorTransactions: "모의 거래", simulatorActions: "조작 기록",
};

const labels: Record<string, string> = {
  ...targets, WAREHOUSE: "창고", STATION: "대여소", MOVING: "이동 중", VEHICLE: "차량", CENTER: "정비센터",
  STREET: "도로", LOCKED: "잠김", OPEN: "열림", INSTALLED: "설치", REMOVED: "철거", BIKE: "자전거",
  LTE_DOWN: "LTE 장애", BLE_NO_RESPONSE: "블루투스 무응답", UNLOCK_BLOCKED: "잠금 해제 차단",
  UNLOCK_SENSOR_ERROR: "해제 센서 오류", LEVER_HALF_LOCKED: "레버 불완전 잠금", SIGNATURE_MISMATCH: "서명 불일치",
  FAKE_CANDIDATE: "가짜 후보", GPS_NONE: "GPS 미수신", GPS_OFFSET: "위치 오차", BEACON_OFF: "비콘 꺼짐",
  CANCEL_DECLINE: "취소 거절", CANCEL_NO_RESPONSE: "취소 무응답", ALL_NO_RESPONSE: "전체 무응답",
  KEY_LOAD: "키 적재", COMMON_KEY_SET: "공통 키 설정", PLACE: "배치", PLACE_BULK: "일괄 배치", MOVE: "이동",
  LOCK: "잠금", MOVE_LOCK: "이동 후 잠금", STOP: "중지", ANOMALY_ON: "이상 재현 시작", ANOMALY_OFF: "이상 재현 종료",
  FORCE_OPEN: "강제 열림", REBOOT: "재부팅", APPROVE: "승인", DECLINE: "거절", NO_RESPONSE_APPROVE: "무응답 후 승인",
  NO_RESPONSE_DECLINE: "무응답 후 거절", LATE_APPROVE: "지연 승인", APPROVED: "승인", DECLINED: "거절",
  CANCELED: "취소 완료", CANCEL_DECLINED: "취소 거절", NOT_APPROVED: "미승인", OVER_AMOUNT: "금액 초과", ANOMALY: "이상 재현",
};
const label = (code?: string | null) => code ? Object.hasOwn(labels, code) ? labels[code] : code : "—";
const won = (value: number) => value.toLocaleString("ko-KR") + "원";

function Grid({ columns, rows, empty = "조회 조건에 맞는 기록이 없습니다." }: {
  columns: string[]; rows: ReactNode[][]; empty?: string;
}) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  return <Table>
    <TableHeader><TableRow>{columns.map(column => <TableHead key={column}>{column}</TableHead>)}</TableRow></TableHeader>
    <TableBody>{rows.map((row, i) => <TableRow key={i}>{row.map((cell, j) =>
      <TableCell key={columns[j]}>{cell ?? "—"}</TableCell>)}</TableRow>)}</TableBody>
  </Table>;
}

function anomalies(items: Anomaly[]) {
  return items.length ? items.map((item, i) =>
    <p key={i}>{label(item.anomalyType)} · {date(item.turnedOnAt)}</p>) : "없음";
}

function Invalid({ retry }: { retry: () => void }) {
  return <div className="toolbar"><p role="alert">조회 결과의 필수 항목이나 검색 조건과의 일치 여부를 확인할 수 없습니다.</p>
    <button onClick={retry}>다시 조회</button></div>;
}

function Readiness({ profile }: { profile: Profile }) {
  const { data, feedback, refresh } = useRead(profile, "simulatorReadiness", {});
  if (feedback) return feedback;
  if (!isReadiness(data)) return <Invalid retry={refresh} />;
  return <>
    <div className="toolbar"><h3 className="mr-auto">시연 준비 상태</h3><button onClick={refresh}>새로고침</button></div>
    <div className={styles.dashboard}>
      <Metrics items={[
        ["연결된 단말", data.linkedDeviceCount.toLocaleString("ko-KR") + "대", "자전거 번호 연결 완료"],
        ["연결 대기", data.waitingDeviceCount.toLocaleString("ko-KR") + "대", "가상 단말 기준"],
        ["미전송 사건", data.waitingPendingEventCount.toLocaleString("ko-KR") + "건", "연결 대기 단말 기준"],
        ["결제 이상 재현", data.pgAnomalies.length + "건", "현재 켜진 설정"],
      ]} />
    </div>
    {!!data.pgAnomalies.length && <div role="status">{anomalies(data.pgAnomalies)}</div>}
    <h3>지자체별 단말 설정</h3>
    <Grid columns={["지자체 번호", "배포 설정", "서명 키 ID", "봉인 공개키"]}
      rows={data.serverKeys.map(row => [row.tenantId, row.isConfigured ? "등록" : "미등록",
        row.signKeyIds.join(", ") || "미등록", row.hasSealKey ? "등록" : "미등록"])}
      empty="등록된 지자체 단말 설정이 없습니다." />
    <h3>자산 사본 대조</h3>
    <Grid columns={["지자체 번호", "원본", "최근 대조 시각", "연속 무응답"]}
      rows={data.copySyncs.map(row => [row.tenantId, label(row.source), date(row.lastSyncedAt), row.failCount + "회"])}
      empty="사본 대조 기록이 없습니다." />
  </>;
}

function Transactions({ profile, query }: { profile: Profile; query: Record<string, string> }) {
  const { data, feedback, refresh } = useRead(profile, "simulatorTransactions", { query });
  if (feedback) return feedback;
  if (!matchesTransactions(data, query)) return <Invalid retry={refresh} />;
  const { payment, cancels } = data;
  if (!payment && !cancels.length) return <p className="muted">해당 번호의 모의 거래가 없습니다.</p>;
  return <>
    <h3>승인 기록</h3>
    {payment ? <Facts items={{ "결제 번호": payment.paymentId, "모의 카드": label(payment.mockCard),
      "승인 결과": label(payment.result), "승인액": won(payment.amount), "취소 누계": won(payment.canceledTotal),
      "요청 일시": date(payment.requestedAt), "거래 조회 반영": date(payment.visibleAt) }} /> : <p>원 결제 승인 기록이 없습니다.</p>}
    <h3>취소 기록</h3>
    <Grid columns={["처리 일시", "환불 번호", "결제 번호", "취소액", "결과", "거절 사유"]}
      rows={cancels.map(row => [date(row.processedAt), row.refundId, row.paymentId, won(row.cancelAmount),
        label(row.result), label(row.declineReason)])} empty="취소 기록이 없습니다." />
  </>;
}

function actionDetail(detail: Action["detail"]) {
  if (!detail) return "—";
  const fields: Record<string, string> = {
    placeType: "배치 위치", destinationType: "도착지", stationId: "대여소", latitude: "위도", longitude: "경도",
    loadedCount: "적재", linkedCount: "연결", waitingCount: "대기", placedCount: "배치", stationCount: "대여소 수",
    remainingCount: "잔여", failureCount: "실패", lockOutcome: "잠금 결과", anomalyType: "이상 종류", signKeyIds: "서명 키 ID",
  };
  const items = Object.entries(fields).flatMap(([key, name]) => {
    const value = detail[key];
    if (Array.isArray(value) && key === "signKeyIds") return [name + " " + value.join(", ")];
    if (typeof value === "string" || typeof value === "number") return [name + " " + label(String(value))];
    return [];
  });
  return items.join(" · ") || "—";
}

function DeviceDetail({ device }: { device: Device }) {
  return <details><summary className="cursor-pointer font-semibold text-emerald-800">단말 상세</summary>
    <div className="min-w-60 whitespace-normal">
      <Facts items={{ "단말 번호": device.deviceId, "대여소 번호": device.stationId, "위도": device.latitude,
        "경도": device.longitude, "최근 확인 순번": device.ackedSeq, "최근 보고": date(device.lastReportAt),
        "공개키 지문": <span className="break-all">{device.keyFingerprint}</span> }} />
    </div>
  </details>;
}

function Results({ profile, lookup, query }: { profile: Profile; lookup: Lookup; query: Record<string, string> }) {
  const [pages, setPages] = useState<string[]>([]);
  const { data, feedback, refresh, next } = useRead<unknown[]>(profile, lookup,
    { query: { ...query, size: 10, cursor: pages.at(-1) } }, true);
  if (feedback) return feedback;
  if (!data || !data.every(row => matchesFilters(row, query))) return <Invalid retry={refresh} />;
  let table;
  if (lookup === "simulatorDevices" && data.every(isDevice)) {
    table = <Grid columns={["자전거 번호", "지자체", "위치", "잠금", "세션", "미전송", "이상 재현", "상세"]}
      rows={data.map(row => [row.bikeNo, row.tenantId, label(row.locationType), label(row.lockState),
        row.hasSession ? "있음" : "없음", row.pendingEventCount,
        anomalies(row.anomalies), <DeviceDetail key={row.deviceId} device={row} />])} />;
  } else if (lookup === "simulatorBeacons" && data.every(isBeacon)) {
    table = <Grid columns={["비콘 번호", "지자체", "설치 대여소", "상태", "이상 재현"]}
      rows={data.map(row => [row.beaconId, row.tenantId, row.stationId, label(row.status), anomalies(row.anomalies)])} />;
  } else if (lookup === "simulatorActions" && data.every(isAction)) {
    table = <Grid columns={["조작 일시", "조작", "대상 종류", "대상 번호", "자전거 번호", "처리자", "내용"]}
      rows={data.map(row => [date(row.actedAt), label(row.actionType), label(row.targetType), row.targetId,
        row.bikeNo, row.operatorId, actionDetail(row.detail)])} />;
  } else return <Invalid retry={refresh} />;
  return <>{table}<div className="toolbar">
    <button disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>이전</button>
    <span>{pages.length + 1}쪽</span><button disabled={!next} onClick={() => next && setPages([...pages, next])}>다음</button>
    <button onClick={refresh}>새로고침</button>
  </div></>;
}

function LookupPanel({ profile, lookup }: { profile: Profile; lookup: Lookup }) {
  const [tenant, setTenant] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState(() => resetLookup(lookup));
  const nextRevision = (search?.revision ?? 0) + 1;
  const transactions = lookup === "simulatorTransactions";
  return <>
    <form onReset={() => {
      setTenant("");
      setError("");
      setSearch(resetLookup(lookup, nextRevision));
    }} onSubmit={e => {
      e.preventDefault();
      const query = values(e.currentTarget);
      const error = searchError(lookup, query);
      setError(error);
      setSearch(error ? null : { query, revision: nextRevision });
    }}>
      <div className="toolbar">
        {(lookup === "simulatorDevices" || lookup === "simulatorBeacons") && <>
          <label>지자체 번호<input name="tenantId" maxLength={3} inputMode="numeric" placeholder="숫자 3자리"
            value={tenant} onChange={event => {
              setTenant(event.target.value);
              setSearch(null);
              setError("");
            }}/></label>
          <label>대여소 번호<input key={tenant} name="stationId" maxLength={40} /></label>
        </>}
        {(lookup === "simulatorDevices" || lookup === "simulatorActions") &&
          <label>자전거 번호<input key={tenant} name="bikeNo" placeholder="001-000001" maxLength={10} /></label>}
        {lookup === "simulatorActions" && <>
          <label>대상 종류<select name="targetType"><option value="">전체</option>
            {Object.entries(targets).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
          <label>대상 번호<input name="targetId" maxLength={40} /></label>
        </>}
        {transactions && <>
          <label>결제 번호<input name="paymentId" maxLength={40} /></label>
          <label>환불 번호<input name="refundId" maxLength={40} /></label>
        </>}
        <button className="primary">조회</button>
        <button type="reset">초기화</button>
      </div>
    </form>
    {error ? <p role="alert">{error}</p> : !search ?
      <p className="muted">{transactions ? "결제 번호 또는 환불 번호 하나로 조회하세요." : "검색 조건을 하나 이상 입력해 주세요."}</p> :
      transactions ? <Transactions key={search.revision} profile={profile} query={search.query} />
        : <Results key={search.revision} profile={profile} lookup={lookup} query={search.query} />}
  </>;
}

export function Simulator({ profile }: { profile: Profile }) {
  const [tab, setTab] = useState<keyof typeof tabs>("simulatorReadiness");
  if (profile.roleCode !== "ROOT" || profile.sessionType !== "NORMAL") return null;
  return <section className="panel">
    <h2>시뮬레이터 점검</h2>
    <p className="muted">준비 상태와 가상 단말의 기록을 조회합니다. 실제 자전거 위치와 운영 결제 내역은 표시하지 않습니다.</p>
    <div className="toolbar">{(Object.keys(tabs) as (keyof typeof tabs)[]).map(id =>
      <button key={id} aria-pressed={id === tab} onClick={() => setTab(id)}>{tabs[id]}</button>)}</div>
    {tab === "simulatorReadiness" ? <Readiness profile={profile} /> :
      <LookupPanel key={profile.context + tab} profile={profile} lookup={tab} />}
  </section>;
}
