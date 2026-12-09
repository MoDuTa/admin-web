"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DialogModel } from "@/lib/admin-design";
import { normalizeDialogValues } from "@/lib/dialog-validation";
import { fleet, readFleet, vehicleLabel } from "@/lib/fleet";
import { drivers } from "@/app/(operations)/seoul/redistribution/proposals";
import styles from "./workspace.module.css";

function stringFieldOptions(label: string, value: string): string[] | undefined {
  if (label === "배정 기사") return ["윤서진", "서준호", "홍도윤", "이수빈"];
  if (/변경할 상태|변경 상태/.test(label)) return value.includes("사용") ? ["사용 중", "사용 중지"] : ["운영 중", "운영 중지"];
  if (label === "운영 상태") return ["운영 중", "승인 대기", "운영 제외"];
  if (label === "판매 상태") return ["판매 중", "판매 중지", "판매 예정"];
  if (label === "연동 환경") return ["테스트", "운영"];
  if (label === "연동 방식") return ["데이터셋", "공공 API"];
  if (label === "처리 유형") return ["승인", "운영 대상 제외"];
  if (label === "처리 결정") return ["회수 필요", "현장 정비", "이상 없음"];
  if (label === "작업 유형") return ["재배치", "회수", "재투입"];
  if (label === "부여 권한") return ["지자체 담당자", "대표 관리자"];
  if (/소속 센터|입고 센터/.test(label)) return ["성수 정비센터", "왕십리 정비센터"];
  if (/예정 대여소|출발 대여소|도착 대여소/.test(label)) return ["성수역 2번 출구", "뚝섬역 5번 출구", "서울숲 동문", "왕십리역 광장", "금호역 1번 출구"];
}

export function fieldOptions(label: string, value: string): { value: string; label: string }[] | undefined {
  if (label === "배정 차량" || /기사.*차량/.test(label)) {
    let vehicles;
    try { vehicles = readFleet(); }
    catch { vehicles = fleet; } // Save still rejects an unreadable store.
    return label === "배정 차량" ? vehicles.map(vehicle => ({ value: vehicle.id, label: vehicleLabel(vehicle) }))
      : drivers.flatMap(driver => vehicles.map(vehicle => ({ value: JSON.stringify([driver, vehicle.id]), label: `${driver} · ${vehicle.name}` })));
  }
  return stringFieldOptions(label, value)?.map(option => ({ value: option, label: option }));
}

export function ActionDialog({ model, initialValues = {}, onClose, onConfirm }: {
  model: DialogModel; initialValues?: Record<string, string>; onClose: () => void;
  onConfirm: (values: Record<string, string>) => void | Promise<void>;
}) {
  const dialogId = useId();
  const titleId = `${dialogId}-title`;
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(model.fields.map(field => {
    const options = fieldOptions(field.label, field.value);
    const candidate = initialValues[field.label] ?? (field.placeholder ? "" : field.value);
    return [field.label, options ? options.find(option => option.value === candidate || option.label === candidate)?.value ?? initialValues[field.label] ?? options[0].value : candidate];
  })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Operations pages scroll the document, not the workspace panel. Fix the
    // body at its visible position as well, so touch scrolling cannot move it.
    const root = document.documentElement;
    const body = document.body;
    const { scrollX, scrollY } = window;
    const rootStyles = { overflow: root.style.overflow, overscrollBehavior: root.style.overscrollBehavior };
    const bodyStyles = {
      position: body.style.position, top: body.style.top, left: body.style.left,
      width: body.style.width, overflow: body.style.overflow, paddingRight: body.style.paddingRight,
    };
    const scrollbarWidth = window.innerWidth - root.clientWidth;
    const paddingRight = parseFloat(window.getComputedStyle(body).paddingRight);
    Object.assign(root.style, { overflow: "hidden", overscrollBehavior: "none" });
    Object.assign(body.style, {
      position: "fixed", top: `-${scrollY}px`, left: `-${scrollX}px`, width: "100%", overflow: "hidden",
      paddingRight: `${paddingRight + scrollbarWidth}px`,
    });

    function containScroll(event: WheelEvent | TouchEvent) {
      // Keep zoom gestures and native scrolling inside the form available.
      if (("ctrlKey" in event && event.ctrlKey) || ("touches" in event && event.touches.length > 1)) return;
      if (!(event.target instanceof Node) || !content.current?.contains(event.target)) event.preventDefault();
    }
    document.addEventListener("wheel", containScroll, { passive: false, capture: true });
    document.addEventListener("touchmove", containScroll, { passive: false, capture: true });
    element.showModal();
    return () => {
      document.removeEventListener("wheel", containScroll, true);
      document.removeEventListener("touchmove", containScroll, true);
      element.close();
      Object.assign(body.style, bodyStyles);
      Object.assign(root.style, rootStyles);
      window.scrollTo({ left: scrollX, top: scrollY, behavior: "instant" });
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (error && content.current) content.current.scrollTop = content.current.scrollHeight;
  }, [error]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      if (model.blockedReason) throw new Error(model.blockedReason);
      await onConfirm(normalizeDialogValues(values)); onClose();
    }
    catch (failure) { setError(failure instanceof Error ? failure.message : "저장하지 못했습니다. 다시 시도해 주세요."); }
    finally { setBusy(false); }
  }

  return <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }} onClick={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <form onSubmit={submit}>
      <header><h2 id={titleId}>{model.title}</h2><Button variant="ghost" size="icon" type="button" aria-label="닫기" onClick={onClose} disabled={busy}><X size={19}/></Button></header>
      <div ref={content} className={styles.dialogBody}>
        <p className={styles.dialogNote}>{model.note}</p>
        <div className={styles.dialogFields}>
        {model.fields.map((field, index) => {
          const choices = fieldOptions(field.label, field.value);
          const options = choices && [...choices];
          if (options && field.label !== "배정 차량" && !/기사.*차량/.test(field.label)) for (const value of [initialValues[field.label], values[field.label]]) {
            if (value && !options.some(option => option.value === value)) options.push({ value, label: value });
          }
          const fieldId = `${dialogId}-field-${index}`;
          const readOnly = /상차 \/ 하차|검증 결과|최근 수집|초기 상태|가맹점 식별|인증 키 검증|결제 요청 응답|선택 계정|대상 계정|재발급 대상|작업 번호/.test(field.label);
          return <div key={field.label} className={styles.dialogField}>
            <label htmlFor={fieldId}>{field.label}</label>
            {options ? <select id={fieldId} value={values[field.label]} onChange={event => setValues(previous => ({ ...previous, [field.label]: event.target.value }))}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
              : field.label === "제출 파일" ? <Input id={fieldId} type="file" accept=".csv" required onChange={event => setValues(previous => ({ ...previous, [field.label]: event.target.files?.[0]?.name ?? "" }))}/>
              : <Input id={fieldId} type={field.label === "시행일" ? "date" : field.label === "인증 키" ? "password" : "text"} required={!readOnly} readOnly={readOnly} placeholder={field.placeholder ? field.value : undefined} value={values[field.label]} onChange={event => setValues(previous => ({ ...previous, [field.label]: event.target.value }))}/>}
          </div>;
        })}
        {model.facts.length > 0 && <dl className={styles.facts}>{model.facts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>}
        {(error || model.blockedReason) && <p role="alert" className={styles.error}>{error || model.blockedReason}</p>}
        </div>
      </div>
      <footer><Button type="button" variant="outline" onClick={onClose} disabled={busy}>닫기</Button><Button className={styles.primary} type="submit" disabled={busy || Boolean(model.blockedReason)}>{busy ? "저장 중…" : model.confirm}</Button></footer>
    </form>
  </dialog>;
}
