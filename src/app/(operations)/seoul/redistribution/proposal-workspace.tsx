"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Route, ScanLine, Search, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionDialog } from "@/components/operations/action-dialog";
import { OperationTabs } from "@/components/operations/operation-tabs";
import { dialogFor, type DialogModel } from "@/lib/admin-design";
import { findVehicle, vehicleLabel, type Vehicle } from "@/lib/fleet";
import { proposalPage } from "@/lib/redistribution-store";
import { useAssignments } from "./assignments";
import { drivers, proposals, type Assignment, type Proposal } from "./proposals";
import styles from "./redistribution.module.css";

const pageSize = 5;
const allStatuses = "전체 배정 상태";
const pending = "배정 대기";
const assigned = "배정 완료";

function Status({ complete }: { complete: boolean }) {
  return <span className={complete ? styles.assigned : styles.pending}>{complete ? assigned : pending}</span>;
}

function SelectField({ label, value, options, placeholder, disabled, onChange }: {
  label: string;
  value: string;
  options: (string | { value: string; label: string })[];
  placeholder?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <span className={styles.selectWrap}>
      <select aria-label={label} value={value} onChange={event => onChange(event.target.value)} disabled={disabled} required={Boolean(placeholder)}>
        {placeholder && <option value="" disabled>{placeholder}</option>}
        {options.map(option => typeof option === "string" ? <option key={option}>{option}</option> : <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <ChevronDown size={13} aria-hidden />
    </span>
  );
}

function ProposalDetails({ proposal, assignment, vehicles, disabled, onAssign, onEdit }: {
  proposal: Proposal;
  assignment?: Assignment;
  vehicles: Vehicle[];
  disabled: boolean;
  onAssign: (expected: Proposal, selection: Assignment) => Promise<void>;
  onEdit: (values: Record<string, string>, expected: Proposal) => Promise<void>;
}) {
  const [driver, setDriver] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [modal, setModal] = useState<DialogModel | null>(null);
  const [dialogProposal, setDialogProposal] = useState<Proposal | null>(null);

  return (
    <Card className={styles.detail} aria-labelledby="proposal-detail-title">
      <header className={styles.detailHeading}>
        <div><h2 id="proposal-detail-title">제안 상세</h2><p>{proposal.reference}</p></div>
        <span aria-live="polite"><Status complete={Boolean(assignment)} /></span>
      </header>
      <ol className={styles.route} aria-label="상차 및 하차 경로">
        <li>
          <span>상차</span><div><strong>{proposal.origin}</strong>
            <small>{proposal.quantity}대 상차{proposal.id === "seongsu" && " · 재고 22대"}</small>
          </div>
        </li>
        <li aria-label={proposal.stops.map(stop => `${stop.station} ${stop.quantity}대 하차`).join(", ")}>
          <span>하차</span><div>
            <strong>{proposal.stops.map(stop => stop.station).join(" · ")}</strong>
            <small>{proposal.stops.map(stop => `${stop.quantity}대`).join(" / ")} 하차</small>
          </div>
        </li>
      </ol>
      <div className={styles.quantity}><span>{proposal.taskType} · 완료 목표</span><strong>{proposal.target} · 중복 배정 없음</strong></div>
      <div className={styles.assignmentForm}>
        <div className={styles.fieldPair}>
          <label>기사<SelectField label="기사" value={assignment?.driver ?? driver} options={drivers} placeholder="기사 선택" disabled={disabled || Boolean(assignment)} onChange={setDriver} /></label>
          <label>차량<SelectField label="차량" value={assignment?.vehicleId ?? vehicle} options={vehicles.map(vehicle => ({ value: vehicle.id, label: vehicleLabel(vehicle) }))} placeholder="차량 선택" disabled={disabled || Boolean(assignment)} onChange={setVehicle} /></label>
        </div>
        <div className={styles.actions}>
          <Button type="button" className={styles.edit} variant="outline" disabled={disabled || Boolean(assignment)} onClick={() => {
            const model = dialogFor("제안 수정");
            setDialogProposal(structuredClone(proposal));
            if (model) setModal({ ...model, fields: model.fields.map(field => ({ ...field,
              value: field.label === "출발 대여소" ? proposal.origin : field.label === "도착 대여소" ? proposal.stops[0].station : field.value,
            })) });
          }}>제안 수정</Button>
          <Button type="button" className={styles.primaryButton} disabled={disabled || Boolean(assignment)} onClick={() => {
            setDialogProposal(structuredClone(proposal));
            setModal(dialogFor("기사·차량 배정") ?? null);
          }}>
            <Truck aria-hidden />{assignment ? assigned : "기사·차량 배정"}
          </Button>
        </div>
      </div>
      {modal && dialogProposal && <ActionDialog model={modal} initialValues={modal.title === "제안 수정" ? { "출발 대여소": dialogProposal.origin, "도착 대여소": dialogProposal.stops[0].station, "이동 수량": String(dialogProposal.quantity) } : { "배정 기사": driver || drivers[0], "배정 차량": (findVehicle(vehicle, vehicles) ?? vehicles[0]).id, "상차 / 하차": `${dialogProposal.origin} ${dialogProposal.quantity}대 → ${dialogProposal.stops.map(stop => `${stop.station} ${stop.quantity}대`).join(" · ")}` }} onClose={() => setModal(null)} onConfirm={async values => {
        if (modal.title === "제안 수정") {
          await onEdit(values, dialogProposal);
        }
        else {
          const selectedVehicle = findVehicle(values["배정 차량"], vehicles);
          if (!selectedVehicle) throw new Error("등록된 차량을 선택해 주세요.");
          await onAssign(dialogProposal, { driver: values["배정 기사"], vehicle: selectedVehicle.name, vehicleId: selectedVehicle.id });
        }
      }}/>}
    </Card>
  );
}

export function ProposalWorkspace({ initialProposal }: { initialProposal?: string }) {
  const { proposals: proposalList, assignments, fleet, ready, error, recovering, retry, assign, create, edit } = useAssignments();
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(initialProposal ?? proposals[0].id);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(allStatuses);
  const [page, setPage] = useState(0);
  const openedProposal = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!ready || !initialProposal || openedProposal.current === initialProposal) return;
    openedProposal.current = initialProposal;
    setSelectedId(initialProposal);
    setPage(proposalPage(proposalList, initialProposal, pageSize));
    setQuery("");
    setFilter(allStatuses);
  }, [initialProposal, proposalList, ready]);
  const searched = useMemo(() => proposalList.filter(proposal =>
    [proposal.origin, ...proposal.stops.map(stop => stop.station)].some(station => station.includes(query.trim())),
  ), [proposalList, query]);
  const filtered = useMemo(() => searched.filter(proposal =>
    filter === allStatuses || filter === (assignments[proposal.id] ? assigned : pending),
  ), [searched, filter, assignments]);
  useEffect(() => {
    const index = filtered.findIndex(proposal => proposal.id === selectedId);
    if (index >= 0) setPage(Math.floor(index / pageSize));
  }, [filtered, selectedId]);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
  const start = currentPage * pageSize;
  const visible = filtered.slice(start, start + pageSize);
  const selected = filtered.find(proposal => proposal.id === selectedId) ?? visible[0];
  const stats = [
    { title: "배정 대기 제안", value: proposalList.filter(proposal => !assignments[proposal.id]).length, icon: Route },
    { title: "진행 중 작업", value: 12, icon: Truck },
    { title: "미처리 신고", value: 5, icon: CircleAlert },
    { title: "대여·반납 예외", value: 2, icon: ScanLine },
  ];

  function select(id: string) {
    setSelectedId(id);
    const url = new URL(window.location.href);
    url.searchParams.set("proposal", id);
    window.history.replaceState(window.history.state, "", url);
  }

  function changePage(nextPage: number) {
    setPage(nextPage);
    setSelectedId(filtered[nextPage * pageSize]?.id ?? "");
  }

  async function submitAssignment(expected: Proposal, selection: Assignment) {
    const proposalId = expected.id;
    await assign(expected, selection);
    if (filter === pending) {
      setPage(proposalPage(searched, proposalId, pageSize));
      setFilter(allStatuses);
    }
    select(proposalId);
  }

  async function editProposal(values: Record<string, string>, expected: Proposal) {
    await edit(expected.id, { origin: values["출발 대여소"], destination: values["도착 대여소"], quantity: values["이동 수량"] }, expected);
  }

  async function createProposal(values: Record<string, string>) {
    const [origin, destination] = values["출발 / 도착"].split(/→|\//).map(value => value.trim());
    if (!origin || !destination) throw new Error("출발 / 도착 대여소를 모두 입력해 주세요.");
    const newProposal = await create({ origin, destination, quantity: values["작업 수량"], taskType: values["작업 유형"] });
    setSelectedId(newProposal.id); setPage(0); setQuery(""); setFilter(allStatuses);
  }

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <div><h1>재배치 제안</h1><p>부족 예상 시각, 다중 하차지와 중복 배정을 확인하고 기사·차량을 선택합니다.</p></div>
        <Button className={styles.primaryButton} disabled={!ready} onClick={() => setCreateOpen(true)}>작업 직접 생성</Button>
      </div>
      <OperationTabs className={styles.tabs}/>
      {error && <div className={styles.storageError} role="alert"><p>{error}</p><Button variant="outline" disabled={recovering} onClick={() => void retry()}>{recovering ? "다시 조회 중…" : "다시 시도"}</Button></div>}
      <div className={styles.stats}>
        {stats.map(({ title, value, icon: Icon }) => (
          <Card key={title} className={styles.stat}>
            <p>{title}</p><div><strong>{value}</strong><small>건</small></div>
            <span className={styles.statIcon}><Icon size={19} strokeWidth={1.7} /></span>
          </Card>
        ))}
      </div>
      <div className={styles.panels}>
        <Card className={styles.list} aria-labelledby="proposal-list-title">
          <h2 id="proposal-list-title">재배치 제안</h2>
          <div className={styles.filters}>
            <label className={styles.search}><Search size={16} aria-hidden /><Input aria-label="대여소명 검색" type="search" placeholder="대여소명 검색" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} /></label>
            <SelectField label="배정 상태" value={filter} options={[allStatuses, pending, assigned]} onChange={value => { setFilter(value); setPage(0); }} />
          </div>
          <Table className={styles.table}>
            <TableHeader><TableRow>{["이동 구간", "이동 수량", "완료 목표", "배정 상태"].map(label => <TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader>
            <TableBody>
              {visible.map(proposal => (
                <TableRow key={proposal.id} className={selected?.id === proposal.id ? styles.selected : undefined} onClick={() => select(proposal.id)}>
                  <TableCell><button type="button" aria-pressed={selected?.id === proposal.id} onClick={event => { event.stopPropagation(); select(proposal.id); }}>
                    {proposal.id === "seongsu" && proposal.origin === "성수역 2번 출구" && proposal.stops[0].station === "뚝섬역 5번 출구" ? "성수역 → 뚝섬역·서울숲" : `${proposal.origin}  →  ${proposal.stops.map(stop => stop.station).join(" · ")}`}
                  </button></TableCell>
                  <TableCell>{proposal.quantity}대</TableCell><TableCell>{proposal.target}</TableCell>
                  <TableCell><Status complete={Boolean(assignments[proposal.id])} /></TableCell>
                </TableRow>
              ))}
              {visible.length === 0 && <TableRow><TableCell className={styles.empty} colSpan={4}>일치하는 제안이 없습니다.</TableCell></TableRow>}
            </TableBody>
          </Table>
          <div className={styles.pager}>
            <span>{filtered.length ? `전체 ${filtered.length}건 중 ${start + 1}–${start + visible.length}건` : "전체 0건"}</span>
            <div>
              <button aria-label="이전 페이지" disabled={currentPage === 0} onClick={() => changePage(currentPage - 1)}><ChevronLeft size={14} /></button>
              <strong>{currentPage + 1}</strong>
              <button aria-label="다음 페이지" disabled={start + pageSize >= filtered.length} onClick={() => changePage(currentPage + 1)}><ChevronRight size={14} /></button>
            </div>
          </div>
        </Card>
        {selected ? <ProposalDetails key={selected.id} proposal={selected} assignment={assignments[selected.id]} vehicles={fleet} disabled={!ready} onAssign={submitAssignment} onEdit={editProposal} /> :
          <Card className={styles.detail}><h2>제안 상세</h2><p className={styles.empty}>선택할 제안이 없습니다.</p></Card>}
      </div>
      {createOpen && <ActionDialog model={dialogFor("작업 직접 생성")!} onClose={() => setCreateOpen(false)} onConfirm={createProposal}/>}
    </div>
  );
}
