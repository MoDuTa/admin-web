"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LocateFixed, Maximize2, Minus, Plus } from "lucide-react";
import { mapIndex, type MapPoint } from "@/lib/map-grid";
import { createRoadMap, type MapView } from "@/lib/naver-map";
import { loadNaverMaps, MapLoadError, onNaverAuthFailure } from "@/lib/naver-loader";

const errors = {
  missing: "네이버 지도 설정이 없습니다.",
  network: "네이버 지도에 연결하지 못했습니다.",
  timeout: "지도 응답이 지연되고 있습니다.",
  auth: "네이버 지도 인증에 실패했습니다. 서비스 주소와 지도 설정을 확인해 주세요.",
  init: "도로 지도를 표시할 수 없습니다.",
};

type Props = Omit<MapView, "index" | "selected"> & {
  points: MapPoint[];
  selectedId: string;
  fallback: ReactNode;
  legend?: ReactNode;
};

export function NaverMap({ points, selectedId, focus, select, loading, label, search, fallback, legend }: Props) {
  const index = useMemo(() => mapIndex(points), [points]);
  const selected = useMemo(() => points.find(p => p.id === selectedId), [points, selectedId]);
  const view = useRef<MapView>({ index, selected, focus, select, loading, label, search });
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<ReturnType<typeof createRoadMap> | null>(null);
  const [error, setError] = useState<keyof typeof errors>();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    view.current = { index, selected, focus, select, loading, label, search };
    map.current?.update(view.current);
  }, [index, selected, focus, select, loading, label, search]);

  useEffect(() => {
    const element = host.current;
    if (error || !element) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    function fail(reason: keyof typeof errors) {
      if (stopped) return;
      stopped = true;
      setReady(false);
      setError(reason);
    }
    const offline = () => fail("network");
    window.addEventListener("offline", offline);
    const unsubscribe = onNaverAuthFailure(() => fail("auth"));
    loadNaverMaps().then(() => {
      if (stopped) return;
      timer = setTimeout(() => fail("timeout"), 12_000);
      map.current = createRoadMap(element, view.current, () => {
        clearTimeout(timer);
        if (!stopped) setReady(true);
      }, () => fail("init"));
    }).catch(e => fail(e instanceof MapLoadError ? e.code : "init"));
    return () => {
      stopped = true;
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("offline", offline);
      map.current?.dispose();
      map.current = null;
      element.replaceChildren();
    };
  }, [error]);

  if (error) return <>
    <div className="flex flex-wrap items-center gap-2" role="alert">
      <span className="flex-1">{errors[error]} 등록 좌표로 위치를 표시합니다.</span>
      <button onClick={() => setError(undefined)}>지도 다시 시도</button>
    </div>
    {fallback}
  </>;

  return <div className="road-map">
    <div className="map-actions">
      {legend}
      <button onClick={() => map.current?.reset()} disabled={!ready}><Maximize2 size={15}/>전체 보기</button>
      <button onClick={() => map.current?.locate()} disabled={!ready || !selected}><LocateFixed size={16}/>선택 지점</button>
    </div>
    <div className="relative">
      <div className="map-canvas" role="region" aria-label="네이버 도로 지도" aria-busy={!ready}>
        <div ref={host} className="h-full w-full"/>
      </div>
      {!ready && <span className="map-progress">네이버 지도 불러오는 중…</span>}
      <div className="map-zoom">
        <button aria-label="지도 확대" disabled={!ready} onClick={() => map.current?.zoom(1)}><Plus size={18}/></button>
        <button aria-label="지도 축소" disabled={!ready} onClick={() => map.current?.zoom(-1)}><Minus size={18}/></button>
      </div>
    </div>
    <p className="muted mt-2 text-xs">묶음을 누르면 확대됩니다. 같은 위치의 대여소는 누를 때마다 차례로 선택됩니다.</p>
  </div>;
}
