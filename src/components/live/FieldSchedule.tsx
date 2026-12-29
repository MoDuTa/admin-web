"use client";

import Link from "next/link";
import { useState } from "react";
import { Clock3, Route, Wrench, ChartNoAxesCombined, PackageCheck, type LucideIcon } from "lucide-react";
import type { Profile } from "@/lib/admin/access";
import { call } from "@/lib/admin/client";
import { validDepartures, validTimes, type Departures } from "@/lib/admin/field";
import { Dialog, date, useRead, useMutation } from "./AccountParts";

function DepartureEditor({profile, original, close, saved}: {
  profile: Profile; original: Departures; close: () => void; saved: () => void;
}) {
  const [times, setTimes] = useState(original.departureTimes.length ? original.departureTimes : [""]);
  const {pending, error, run} = useMutation();
  const [stale, setStale] = useState(false);
  return <Dialog title="재배치 출발 시간 설정" onClose={close} pending={pending}>
    <p>소속 지자체의 모든 센터에 적용할 하루 출발 시간을 한국 시간으로 입력하세요. 기존 시간을 모두 교체합니다.</p>
    <form onSubmit={event => {
      event.preventDefault();
      run(async () => {
        if (!validTimes(times)) throw new Error("겹치지 않는 시간을 한 개 이상 입력하세요.");
        const departureTimes = [...times].sort();
        if (departureTimes.join() === original.departureTimes.join()) throw new Error("변경한 시간이 없습니다.");
        if (!window.confirm("출발 시간을 " + departureTimes.join(", ") + "로 변경할까요?")) return;
        try {
          const latest = await call<Departures>(profile, "departureTimes");
          if (latest.httpStatus !== 200 || !validDepartures(latest.data) || latest.data.updatedAt !== original.updatedAt ||
              latest.data.departureTimes.join() !== original.departureTimes.join())
            throw new Error("기존 설정이 바뀌었거나 확인할 수 없습니다.");
          const { data, httpStatus } = await call<Departures>(profile, "departureReplace", {body: {departureTimes}});
          if (httpStatus !== 200 || !validDepartures(data) || data.departureTimes.join() !== departureTimes.join())
            throw new Error("저장 결과를 확인할 수 없습니다.");
          saved();
        } catch (e) {
          setStale(true);
          throw e;
        }
      });
    }}>
      <fieldset disabled={pending || stale}>
        {times.map((time,i) => <div key={i} className="toolbar">
          <label>출발 시간 {i+1}<input type="time" required value={time}
            onChange={e => setTimes(times.map((v,j) => i === j ? e.target.value : v))}/></label>
          <button type="button" disabled={times.length === 1} aria-label={"출발 시간 " + (i+1) + " 삭제"}
            onClick={() => setTimes(times.filter((_,j) => i !== j))}>삭제</button>
        </div>)}
        <div className="toolbar">
          <button type="button" disabled={times.length >= 1440} onClick={() => setTimes([...times,""])}>시간 추가</button>
          <button className="primary">출발 시간 저장</button>
        </div>
      </fieldset>
      {error && <p role="alert">{error}{stale && " 창을 닫고 새로고침한 뒤 다시 확인하세요."}</p>}
    </form>
  </Dialog>;
}

export function DeparturePanel({profile, overview}: {profile: Profile; overview: boolean}) {
  const { data, feedback, refresh } = useRead<Departures>(profile, "departureTimes", {});
  const [open, setOpen] = useState(false);
  const [success, setSuccess] = useState(false);
  const ready = data && validDepartures(data);
  return <section className="panel">
    <div className="toolbar">
      <h2 className="mr-auto inline-flex items-center gap-2"><Clock3 size={20}/>재배치 출발 시간</h2>
      <button onClick={() => { setSuccess(false); refresh(); }}>시간 새로고침</button>
      {overview ? <Link className="self-center font-semibold text-emerald-800 underline" href="/seoul/redistribution">출발 시간 관리</Link> :
        <button className="primary" disabled={!ready} onClick={() => { setSuccess(false); setOpen(true); }}>출발 시간 설정</button>}
    </div>
    {feedback}
    {success && <p role="status">출발 시간을 저장했습니다.</p>}
    {data && !ready && <p role="alert">출발 시간 응답을 확인할 수 없습니다. 다시 조회하세요.</p>}
    {ready && (data.isConfigured ? <>
      <ul className="flex flex-wrap gap-2">{data.departureTimes.map(t =>
        <li key={t} className="rounded-lg bg-emerald-50 px-4 py-2 text-lg font-bold text-emerald-900 tabular-nums">{t}</li>)}</ul>
      <p className="muted mt-3">한국 시간 기준 · 마지막 변경 {date(data.updatedAt)}</p>
    </> : <p>등록된 출발 시간이 없습니다.</p>)}
    {ready && open && <DepartureEditor original={data} profile={profile} close={() => setOpen(false)}
      saved={() => { setOpen(false); setSuccess(true); refresh(); }}/>}
  </section>;
}

const upcoming: [LucideIcon,string,string][] = [
  [Route, "재배치 요청과 기사별 경로", "재고 기준·AI 추천, 미배정 작업 상세와 작업 한 건씩 배정·재배정"],
  [PackageCheck, "고장 회수와 입고", "회수 대상, 대여소 밖 위치, 미발견 이력과 오프라인 입고 완료 기록"],
  [Wrench, "정비 결과 제출", "센터별 정비 대기 자전거, 점검 사유와 정비 결과 확인"],
  [ChartNoAxesCombined, "기사별 업무 통계", "완료한 재배치 방문, 회수·배치 수량과 센터 입고 내역"],
];

export function FieldPending() {
  return <section className="panel">
    <h2>현장 작업</h2>
    <p className="muted">현재 관할과 기사별 업무·적재 상태는 <Link className="underline" href="/seoul/centers">센터·기사 관할</Link>에서 확인하세요.</p>
    <ul className="mt-5 grid gap-3 md:grid-cols-2">
      {upcoming.map(([Icon,title,note]) => <li key={title} className="rounded-xl border border-slate-200 p-4">
        <div className="flex items-center justify-between gap-3 text-emerald-900"><Icon size={22}/>
          <span className="state-tag" data-state="PENDING">연동 준비 중</span></div>
        <h3>{title}</h3><p className="muted">{note}</p>
      </li>)}
    </ul>
  </section>;
}
