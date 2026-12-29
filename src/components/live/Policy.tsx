"use client";

import { useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Profile } from "@/lib/admin/access";
import { call, requestId } from "@/lib/admin/client";
import {
  canSave, confirmedSave, confirmedTermsText, followUpIds, localMinute, numbers, policyCommands, readProducts, ruleChange, schedule, statuses,
  validProducts, validResultContent, validRule,
  type Review, type Rule, type Slot, type Version,
} from "@/lib/admin/policy";
import { ProductEditor, Products, ProductTotals } from "./PolicyProducts";
import { date, Dialog, Facts, useMutation, usePages, useRead } from "./AccountParts";

type Props = { profile: Profile; group: "terms" | "policy" };
type Target = { products?: boolean; base?: Version; version?: Version; action: "CANCEL" | "REGISTER" | "ADD" | "REPLACE" };
const titles = { REGISTER: "새 버전 등록", ADD: "예약에 추가", REPLACE: "예약 교체", CANCEL: "예약 취소" };
const months = Array.from({ length: 12 }, (_, i) => i + 1);
const outcomes: Record<string, string> = { REGISTERED: "등록", REPLACED: "교체", CANCELLED: "취소", RECALCULATED: "재계산", KEPT: "유지" };
const reasons: Record<string, string> = {
  NOTICE_PERIOD_SHORT: "고지 기간이 부족합니다.", RULE_MISMATCH: "직전 버전의 운영 조건을 다시 확인하세요.",
  FOLLOW_UP_UNCONFIRMED: "뒤에 예정된 버전의 내용을 확인하세요.", RESERVATION_INVALID: "예약이 변경됐습니다.",
  EFFECTIVE_AT_OUT_OF_RANGE: "시행 시각을 확인하세요.", SAME_TIME_DUPLICATE: "시행 시각이 겹칩니다.",
  FEE_OUT_OF_RANGE: "최대 초과 요금이 허용 범위를 넘습니다. 요금과 상한을 조정하세요.",
  REFUND_RULE_MISSING: "판매 상품이 있는 버전에는 환불 기준이 필요합니다.",
  PRODUCT_CODE_DUPLICATE: "상품 코드가 중복됩니다.",
  PRODUCT_COUNT_OUT_OF_RANGE: "운영 중인 지자체는 판매 상품이 1~20개여야 합니다.",
  PRODUCT_CHANGE_CONFLICT: "상품 변경이 없거나 이전 구성과 충돌합니다. 기존 상품은 삭제할 수 없습니다. 판매 중지 가격은 시행 직전 가격과 같아야 합니다.",
};
const notices: Record<string, string> = { PUBLISH: "게시", REPLACE: "교체", REMOVE: "내림" };
const keys = Object.keys(numbers) as (keyof typeof numbers)[];
const refundLabels: Record<string, string> = { NONE: "불가", PRORATED: "일할 계산" };

function Month({ month, slot }: { month: number; slot?: Slot }) {
  const [mode, setMode] = useState(slot?.isClosed ? "closed" : slot ? "hours" : "all");
  return <div className="toolbar">
    <label>{month}월<select name={"month" + month} value={mode} onChange={e => setMode(e.target.value)}>
      <option value="all">24시간</option><option value="closed">휴무</option><option value="hours">시간 지정</option>
    </select></label>
    {mode === "hours" && <>
      <label>시작<input type="time" required name={"start" + month} defaultValue={slot?.startTime}/></label>
      <label>종료<input name={"end" + month} placeholder="24:00" required defaultValue={slot?.endTime} pattern="([01][0-9]|2[0-3]):[0-5][0-9]|24:00"/></label>
    </>}
  </div>;
}

function Rules({ rule, editable = false }: { rule: Rule; editable?: boolean }) {
  if (!editable) return <Facts items={{
    ...Object.fromEntries(keys.map(k => [numbers[k][0], rule[k] ?? "미설정"])),
    "부분 환불": refundLabels[rule.refundType ?? ""] ?? "미설정",
    "월별 운영시간": rule.monthlyOperatingHours.map(s =>
      s.month + "월 " + (s.isClosed ? "휴무" : s.startTime + " ~ " + s.endTime)).join(", ") || "연중 24시간",
  }}/>;
  return <>
    <div className="fields">
      {keys.map(k => <label key={k}>{numbers[k][0]}<input type="number" name={k} min={numbers[k][1]}
        max={k === "lossHours" ? 72 : 2147483647} required={k !== "feeCap" && k !== "refundDays"} defaultValue={rule[k] ?? ""}/></label>)}
      <label>부분 환불<select name="refundType" defaultValue={rule.refundType ?? ""}>
        <option value="">미설정</option><option value="NONE">불가</option><option value="PRORATED">일할 계산</option>
      </select></label>
    </div>
    <details><summary>월별 운영시간·휴무 설정</summary>
      {months.map(m => <Month key={m} month={m} slot={rule.monthlyOperatingHours.find(s => s.month === m)}/>)}
    </details>
  </>;
}

type Follow = { reservationId: string; body: string; summary?: string; effectiveAt?: string; changeKind?: string };
type Checked = { result: Review; body: Record<string, unknown> & { followUps: Follow[] }; key: string };

function validVersion(data: Version | undefined, profile: Profile, versionId: string): data is Version {
  return !!data && data.versionId === versionId && Number.isSafeInteger(data.lastChangeNo) &&
    typeof data.body === "string" && Number.isFinite(Date.parse(data.effectiveAt)) &&
    (profile.tenantId ? data.tenantId === profile.tenantId && validRule(data.rule)
      && validProducts(data.products) : data.tenantId == null);
}

function validResult(data: Review, profile: Profile) {
  return data?.documentType === (profile.tenantId ? "LOCAL" : "TERMS") && data.tenantId === profile.tenantId &&
    typeof data.isImmediate === "boolean" && Number.isSafeInteger(data.lastChangeNo) &&
    Array.isArray(data.results) && data.results.every(row => row && Object.hasOwn(outcomes, row.outcome) &&
      typeof row.needsConfirmation === "boolean" && Number.isFinite(Date.parse(row.effectiveAt)) &&
      validResultContent(row, data.documentType));
}

function Editor({ profile, group, target, close, refresh }: Props & {
  target: Target; close: () => void; refresh: () => void;
}) {
  const { action, base, version = base, products } = target;
  const command = products ? "product" : group;
  const { pending, error, run } = useMutation();
  const [drafts, setDrafts] = useState<Follow[]>([]);
  const [checked, setChecked] = useState<Checked>();
  const [saved, setSaved] = useState<Review>();
  const [termsToCheck, setTermsToCheck] = useState<Review>();
  const [immediate, setImmediate] = useState(!base || (!!products && action === "REGISTER" && !target.version));
  const cancel = action === "CANCEL";
  const editable = !checked || (!cancel && checked.result.isImmediate !== immediate) ||
    !canSave(checked.result, checked.body.followUps.map(row => row.reservationId));
  const append = group === "terms" && action === "ADD";
  const preserveTime = group === "policy" && action === "ADD";
  const optionalText = products && immediate;

  const active = followUpIds(checked?.result, checked?.body.followUps.map(row => row.reservationId) ?? []);

  async function review(form: FormData) {
    const fields = Object.fromEntries(form) as Record<string, string>;
    const follows = drafts.filter(row => active.has(row.reservationId)).map(row => {
      const body = fields["body" + row.reservationId];
      const summary = fields["summary" + row.reservationId];
      const time = fields["time" + row.reservationId];
      if (!body.trim()) throw new Error("후속 예약의 원문을 확인해 주세요.");
      return {
        reservationId: row.reservationId, body,
        summary: summary.trim() ? summary : undefined,
        ...(time && { effectiveAt: schedule(time) }),
        changeKind: fields["kind" + row.reservationId] || undefined,
      };
    });
    if (!cancel && !optionalText && (!fields.summary.trim() || !fields.body.trim()))
      throw new Error(append ? "변경 요약과 덧붙일 내용을 입력해 주세요." : "변경 요약과 원문을 입력해 주세요.");
    const body = {
      action, baseVersionId: base?.versionId ?? null, baseChangeNo: base?.lastChangeNo ?? null,
      ...(action !== "REGISTER" && { targetReservationId: version?.reservationId }),
      ...(!cancel && {
        ...(fields.summary?.trim() && { summary: fields.summary }),
        ...(fields.body?.trim() && { body: append ? version!.body + fields.body : fields.body }),
        ...(!immediate && {
          effectiveAt: schedule(fields.effectiveAt, action === "REGISTER" ? undefined : version?.effectiveAt),
          changeKind: fields.changeKind,
        }),
        ...(products ? { products: readProducts(form, version!.products!, immediate ? base!.products! : null) } :
          group === "policy" && version && ruleChange(fields, version, action === "REPLACE")),
      }), followUps: follows,
    };
    const { data, httpStatus } = await call<Review>(profile, command + "Review", { body });
    if (httpStatus !== 200 || !validResult(data, profile) || !Array.isArray(data.conflicts) ||
        data.conflicts.some(c => !c?.conflictType) || typeof data.isSavable !== "boolean" ||
        data.lastChangeNo !== (base?.lastChangeNo ?? 0))
      throw new Error("검토 응답을 확인할 수 없습니다. 최신 버전을 다시 조회해 주세요.");
    const known = new Set(drafts.map(row => row.reservationId));
    const required = data.results.filter(row => row.needsConfirmation && !known.has(row.reservationId ?? ""));
    const additions = await Promise.all(required.map(async row => {
      if (!row.reservationId) throw new Error("후속 예약 번호가 누락됐습니다.");
      let source = row;
      if (!source.body) {
        const versionId = row.previousVersionId ?? row.versionId;
        if (!versionId) throw new Error("후속 예약의 기준 버전이 누락됐습니다.");
        const detail = (await call<Version>(profile, group + "Detail", { params: { versionId } })).data;
        if (!validVersion(detail, profile, versionId) || detail.reservationId !== row.reservationId ||
            detail.lastChangeNo !== data.lastChangeNo) throw new Error("후속 예약을 다시 조회해 주세요.");
        source = { ...row, body: detail.body, summary: detail.summary };
      }
      if (!source.body) throw new Error("후속 예약의 원문을 확인할 수 없습니다.");
      return { reservationId: row.reservationId, body: source.body, summary: source.summary };
    }));
    setDrafts([...drafts, ...additions]);
    setChecked({ result: data, body, key: requestId() });
  }

  async function save(review: Checked) {
    let data = termsToCheck;
    if (!data) {
      const response = await call<Review>(profile, command + "Save", { body: review.body, key: review.key });
      data = response.data;
      if (response.httpStatus !== 200 || !validResult(data, profile) || !confirmedSave(data, review.result))
        throw new Error("저장 결과를 확인할 수 없습니다. 이미 반영됐을 수 있으니 창을 닫고 목록과 버전 상세에서 반영 여부를 확인해 주세요.");
    }
    if (group === "terms") {
      // The write was acknowledged. Retry only POL-07 if its readback fails.
      setTermsToCheck(data);
      const unconfirmed = "저장 결과를 확인할 수 없습니다. 약관 상세를 다시 확인해 주세요. 저장 요청은 다시 보내지 않습니다.";
      for (const row of data.results) {
        const versionId = row.versionId;
        if (!versionId) throw new Error(unconfirmed);
        const detail = await call<Version>(profile, "termsDetail", { params: { versionId } }).catch(() => null);
        const follow = review.body.followUps.find(f => f.reservationId === row.reservationId);
        const original = drafts.find(d => d.reservationId === row.reservationId);
        const expected = row.outcome === "CANCELLED" ? version : follow ?? review.body;
        if (!detail || detail.httpStatus !== 200 || !validVersion(detail.data, profile, versionId) ||
            !confirmedTermsText(row, detail.data, expected?.body, expected?.summary ?? original?.summary))
          throw new Error(unconfirmed);
      }
    }
    setSaved(data);
    refresh();
  }

  const result = saved ?? checked?.result;
  return <Dialog title={products ? "이용권 변경 · " + titles[action] : titles[action]} onClose={close} pending={pending}>
    <form className="grid gap-3" onSubmit={e => {
      e.preventDefault();
      if (saved) return;
      const form = new FormData(e.currentTarget);
      void run(() => checked && !editable ? save(checked) : review(form));
    }}>
      <fieldset disabled={pending || !editable} className="grid gap-3">
        {/* Re-evaluate the direct request alone when its inputs change. Keep
            the keyed draft controls mounted, outside this change handler. */}
        <div className="contents" onChange={() => { if (drafts.length) setChecked(undefined); }}>
        {cancel ? <p>예약한 {version?.summary} 버전을 취소합니다.{group === "policy" && " 같은 시각의 정책과 이용권 변경도 함께 취소됩니다."}</p> : <>
          {group === "policy" && action === "REGISTER" && <label>
            <span><input type="checkbox" checked={immediate} onChange={e => setImmediate(e.target.checked)}/>
              {products ? " 즉시 시행으로 검토" : " 운영 준비 중인 지자체에 즉시 시행"}</span>
          </label>}
          {products && <p className="muted">신규 상품 추가와 판매 중지는 즉시 시행할 수 있습니다. 판매 중지 시 선행 예약까지 반영한 시행 직전 가격을 입력해 주세요.</p>}
          {!immediate && <div className="fields">
            <label>시행 시각 (한국 시간)<input name="effectiveAt" type="datetime-local" required readOnly={preserveTime}
              defaultValue={action !== "REGISTER" && version ? localMinute(version.effectiveAt) : undefined}/></label>
            <label>변경 구분<select name="changeKind" defaultValue={version?.changeKind === "ADVERSE" ? "ADVERSE" : "GENERAL"}>
              <option value="GENERAL">일반</option><option value="ADVERSE">이용자에게 불리한 변경</option>
            </select></label>
          </div>}
          {products ? <ProductEditor products={version!.products!} protectedProducts={action === "REPLACE" ? base?.products : undefined}/>
            : version?.rule && <Rules rule={version.rule} editable/>}
          {append && <><h3>예약한 원문</h3><p className="whitespace-pre-wrap">{version?.body}</p></>}
          <label>변경 요약{optionalText && " (선택)"}<input name="summary" required={!optionalText}/></label>
          <label>{append ? "원문 끝에 덧붙일 내용" : "원문"}{optionalText && " (선택)"}
            <textarea rows={6} name="body" defaultValue={append || optionalText ? "" : version?.body} required={!optionalText}/>
          </label>
        </>}
        </div>
        {drafts.length > active.size && <p className="muted">{checked
          ? "현재 검토 대상에서 제외된 초안은 보내지 않습니다. 다시 대상이 되면 입력한 내용을 복원합니다."
          : "변경 검토를 눌러 후속 예약 대상을 다시 확인하세요. 입력한 초안은 유지됩니다."}</p>}
        {drafts.map(row => <fieldset key={row.reservationId} hidden={!active.has(row.reservationId)}
          disabled={!active.has(row.reservationId)}>
          <div className="grid gap-2">
          <h3>후속 예약 검토 · {date(checked?.result.results.find(r => r.reservationId === row.reservationId)?.effectiveAt)}</h3>
          <label>요약<input name={"summary" + row.reservationId} defaultValue={row.summary}/></label>
          <label>원문<textarea required name={"body" + row.reservationId} defaultValue={row.body}/></label>
          <label>시행 시각 조정 (선택)<input type="datetime-local" name={"time" + row.reservationId}
            defaultValue={row.effectiveAt ? localMinute(row.effectiveAt) : ""}/></label>
          <label>변경 구분 조정<select name={"kind" + row.reservationId} defaultValue={row.changeKind ?? ""}><option value="">유지</option>
            <option value="GENERAL">일반</option><option value="ADVERSE">불리한 변경</option></select></label>
          <label><span><input key={String(active.has(row.reservationId))} required type="checkbox"/> 후속 예약과 원문을 대조했습니다.</span></label>
          </div>
        </fieldset>)}
      </fieldset>
      {result && <>
        <h3>{saved ? "저장 결과" : "검토 결과"}</h3>
        {result.conflicts?.map((row,i) => <p key={i} role="alert">{reasons[row.conflictType] ?? row.conflictType}</p>)}
        {result.conflicts?.some(c => c.conflictType === "FOLLOW_UP_UNCONFIRMED") &&
          <p className="muted">표시된 후속 예약의 원문과 시행 시각을 대조한 뒤 다시 검토하세요. 대상에서 빠진 초안은 다음 검토에서 제외됩니다.</p>}
        {!cancel && result.isImmediate !== immediate && <p role="alert">{result.isImmediate
          ? "즉시 시행으로 바꾸어 검토해 주세요." : "시행 시각과 변경 구분을 지정해 검토해 주세요."}</p>}
        {result.results.map((row,i) => <section className="grid gap-2" key={i}>
          <p>{outcomes[row.outcome]} · {date(row.effectiveAt)}
            {row.noticeAction && " · 공지 " + (notices[row.noticeAction] ?? row.noticeAction)}
            {row.minEffectiveAt && " · 최초 가능 " + date(row.minEffectiveAt)}</p>
          {row.rule && <Rules rule={row.rule}/>}
          {row.products && <Products products={row.products}/>}
        </section>)}
      </>}
      {error && <p role="alert">{error}</p>}
      {saved ? <p role="status">저장 결과를 확인했습니다. 변경 순서 {saved.lastChangeNo}</p> :
        termsToCheck ? <button className="primary" disabled={pending}>약관 상세 다시 확인</button> :
        <div className="toolbar">
          <button className="primary" disabled={pending}>{editable ? "변경 검토" : "검토 내용 저장"}</button>
          {!editable && drafts.length > 0 && <button type="button" disabled={pending} onClick={() => setChecked(undefined)}>검토 내용 수정</button>}
          {(checked || drafts.length > 0) && <button type="button" disabled={pending} onClick={() => { setChecked(undefined); setDrafts([]); }}>검토 초기화</button>}
        </div>}
    </form>
  </Dialog>;
}

function Detail({ profile, group, versionId, close, edit, productsTab }: Props & {
  productsTab: boolean; versionId: string; close: () => void; edit?: (v: Version, a: Target["action"], products?: boolean) => void;
}) {
  const { data, feedback, refresh } = useRead<Version>(profile, group + "Detail", { params: { versionId } });
  return <Dialog title="버전 상세" onClose={close}>
    {feedback ?? (validVersion(data, profile, versionId) ? <>
      <Facts items={{ "시행 시각": date(data.effectiveAt), "상태": statuses[data.status], "변경 요약": data.summary,
        "등록자": data.registeredBy ?? "시스템", "변경 순서": data.changeNo, "마지막 변경 순서": data.lastChangeNo,
        ...(data.status === "CANCELLED" && { "취소 시각": date(data.cancelledAt), "취소 근거": data.cancelReason }) }} />
      <h3>{group === "terms" ? "약관 원문" : "운영 정책 원문"}</h3><p className="whitespace-pre-wrap break-words">{data.body}</p>
      {data.rule && <><h3>요금 및 운영 기준</h3><Rules rule={data.rule}/></>}
      {data.products && <><h3>이용권 상품</h3><Products products={data.products}/></>}
      {edit && data.status === "PLANNED" && data.reservationId && <>
        <div className="toolbar">
          {(["ADD","REPLACE","CANCEL"] as const).map(a => <button key={a} onClick={() => edit(data,a,productsTab)}>
            {productsTab && "이용권 · "}{titles[a]}
          </button>)}
        </div>
        {group === "policy" && <button onClick={() => edit(data,"REGISTER",productsTab)}>
          이 버전 이후 {productsTab ? "이용권" : "정책"} 예약
        </button>}
      </>}
    </> : <div className="toolbar"><p role="alert">상세 정보를 확인할 수 없습니다.</p>
      <button onClick={refresh}>다시 시도</button></div>)}
  </Dialog>;
}

function CurrentProducts({ profile, versionId, planned }: {
  profile: Profile; versionId: string; planned: () => void;
}) {
  const { data, feedback, refresh } = useRead<Version>(profile, "policyDetail", { params:{versionId} });
  if (feedback) return feedback;
  if (!validVersion(data, profile, versionId) || !data.isCurrent || !data.products)
    return <div className="toolbar"><p role="alert">현재 상품 구성을 확인할 수 없습니다.</p><button onClick={refresh}>다시 시도</button></div>;
  return <>
    <ProductTotals products={data.products} planned={planned}/>
    <p className="muted">시행 중인 버전 기준입니다. 판매 예정 상품은 각 예약의 전체 상품 구성에서 확인하세요.</p>
    <Products products={data.products}/>
  </>;
}

function ProductOverview({ profile, planned }: { profile: Profile; planned: () => void }) {
  const { data, feedback, refresh } = useRead<Version[]>(profile, "policyList", { query:{status:"ACTIVE",size:1} }, true);
  if (feedback) return feedback;
  if (!data?.[0]?.versionId) return <div className="toolbar">
    <p role="alert">시행 중인 운영 정책이 없습니다. 기본 정책 등록 상태를 확인해 주세요.</p>
    <button onClick={refresh}>다시 시도</button>
  </div>;
  return <CurrentProducts profile={profile} versionId={data[0].versionId} planned={planned}/>;
}

export function Policy({ profile }: { profile: Profile }) {
  const query = useSearchParams();
  const productsTab = !!profile.tenantId && query.get("view") === "products";
  function switchView(products: boolean) {
    if (products === productsTab) return;
    const url = new URL(window.location.href);
    if (products) url.searchParams.set("view", "products");
    else url.searchParams.delete("view");
    window.history.pushState(null, "", url);
  }
  return <>
    {profile.tenantId && <div className="toolbar" role="group" aria-label="정책 관리">
      <button aria-pressed={!productsTab} onClick={() => switchView(false)}>운영 정책</button>
      <button aria-pressed={productsTab} onClick={() => switchView(true)}>이용권 상품</button>
    </div>}
    <PolicyVersions key={profile.context + productsTab} profile={profile} productsTab={productsTab}/>
  </>;
}

function PolicyVersions({ profile, productsTab }: { profile: Profile; productsTab: boolean }) {
  const group = profile.tenantId ? "policy" : "terms";
  const filters = useRef<HTMLFormElement>(null);
  const status = useRef<HTMLSelectElement>(null);
  const [revision, setRevision] = useState(0);
  const list = usePages<Version>(profile, group + "List");
  const [selected, select] = useState("");
  const [target, setTarget] = useState<Target>();
  const { pending, error, run } = useMutation();
  const write = policyCommands[group + "Review"].roles.includes(profile.roleCode);

  function open(version?: Version, action: Target["action"] = "REGISTER", products = false) {
    select("");
    void run(async () => {
      const current = await call<Version[]>(profile, group + "List", { query: {status:"ACTIVE",size:1} });
      if (!Array.isArray(current.data) || (!current.data.length && (version || group === "policy")))
        throw new Error("현재 시행 중인 버전을 확인할 수 없습니다.");
      const activeId = current.data[0]?.versionId;
      const base = activeId ? (await call<Version>(profile, group + "Detail",
        { params: { versionId: activeId } })).data : undefined;
      if (current.data.length && (!validVersion(base, profile, activeId) || !base.isCurrent || base.status !== "ACTIVE" ||
          (version && version.lastChangeNo !== base.lastChangeNo)))
        throw new Error("버전이 변경됐습니다. 목록을 다시 조회해 주세요.");
      setTarget({ version, action, base, products });
    });
  }

  function planned() {
    if (filters.current && status.current) {
      status.current.value = "PLANNED";
      list.search(filters.current);
      status.current.focus();
    }
  }

  return <section className="panel">
    {productsTab && <>
      <div className="toolbar">
        <h2 className="mr-auto">이용권 상품</h2>
        {write && <button type="button" className="primary" disabled={pending} onClick={() => open(undefined, "REGISTER", true)}>이용권 변경</button>}
      </div>
      <ProductOverview key={revision} profile={profile} planned={planned}/>
      <h3>정책 버전별 상품 구성</h3>
    </>}
    <form ref={filters} className="toolbar" onSubmit={e => { e.preventDefault(); list.search(e.currentTarget); }}>
      <label>버전 상태<select name="status" ref={status}><option value="">전체</option>
        {Object.entries(statuses).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <button>조회</button>
      {write && !productsTab && <button className="primary ml-auto" type="button" disabled={pending || !list.data}
        onClick={() => open()}>새 버전 등록</button>}
    </form>
    {group === "policy" && <p className="muted">버전 상세에서 정책 원문, 요금과 이용권을 함께 확인할 수 있습니다. 예약 변경은 시행 예정 버전을 선택해 주세요.</p>}
    {group === "policy" && !productsTab && <p className="muted">이관 정책 비교와 확정은 연동 준비 중입니다.</p>}
    {pending && <p role="status">시행 중인 버전을 확인하고 있습니다.</p>}
    {error && <p role="alert">{error}</p>}
    {list.feedback ?? (list.data?.some(row => !row.versionId || !Object.hasOwn(statuses, row.status) ||
      typeof row.summary !== "string" || (row.tenantId ?? null) !== profile.tenantId)
      ? <p role="alert">버전 목록을 확인할 수 없습니다. 새로고침해 주세요.</p> : list.data?.length ? <div className="table-scroll"><table>
      <thead><tr><th>시행 시각</th><th>상태</th><th>구분</th><th>변경 요약</th><th>변경 순서</th></tr></thead>
      <tbody>{list.data.map(row => <tr key={row.versionId}>
        <td>{date(row.effectiveAt)}</td><td><span className="state-tag" data-state={row.status}>{statuses[row.status]}</span></td>
        <td>{row.changeKind === "ADVERSE" ? "불리한 변경" : row.changeKind === "GENERAL" ? "일반" : "최초"}</td>
        <td><button disabled={pending} onClick={() => select(row.versionId)}>{row.summary}</button></td>
        <td>{row.changeNo}</td>
      </tr>)}</tbody>
    </table></div> : <p>조건에 맞는 버전이 없습니다.</p>)}
    {list.controls}
    {selected && <Detail productsTab={productsTab} profile={profile} group={group} versionId={selected} close={() => select("")} edit={write ? open : undefined}/>}
    {target && <Editor key={target.action + (target.version?.versionId ?? target.base?.versionId ?? "")}
      profile={profile} group={group} target={target} close={() => setTarget(undefined)}
      refresh={() => { list.refresh(); setRevision(n => n + 1); }}/>}
  </section>;
}
