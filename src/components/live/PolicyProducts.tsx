"use client";

import { useRef, useState } from "react";
import type { Product } from "@/lib/admin/policy";

export function ProductTotals({ products, planned }: { products: Product[]; planned: () => void }) {
  const selling = products.filter(p => p.saleStatus === "SELLING").length;
  return <dl className="page-totals">
    <div><dt>등록 상품</dt><dd>{products.length}개</dd></div>
    <div><dt>판매 중</dt><dd>{selling}개</dd></div>
    <div><dt>판매 예정</dt><dd><button type="button" onClick={planned}>예약별 확인</button></dd></div>
    <div><dt>판매 중지</dt><dd>{products.length - selling}개</dd></div>
  </dl>;
}

export function Products({ products }: { products: Product[] }) {
  return products.length ? <div className="table-scroll"><table>
    <thead><tr><th>상품 이름</th><th>상품 코드</th><th>종류</th><th>가격</th><th>1회 이용 시간</th><th>유효기간</th><th>상태</th></tr></thead>
    <tbody>{products.map(p => <tr key={p.productCode}>
      <td>{p.productName}</td><td>{p.productCode}</td><td>{p.productType}</td>
      <td>{p.price.toLocaleString("ko-KR")}원</td><td>{p.rideMinutes}분</td><td>{p.validityDays}일</td>
      <td><span className="state-tag" data-state={p.saleStatus}>{p.saleStatus === "SELLING" ? "판매 중" : "판매 중지"}</span></td>
    </tr>)}</tbody>
  </table></div> : <p>등록된 이용권이 없습니다.</p>;
}

export function ProductEditor({ products, protectedProducts }: { products: Product[]; protectedProducts?: Product[] }) {
  const [rows, setRows] = useState<{ id: number; value?: Product }[]>(() => products.map((value, id) => ({id, value})));
  const sequence = useRef(products.length);
  return <>
    <p className="muted">판매할 이용권은 환불 기준이 필요합니다. 기존 상품은 판매 중지로 전환해 주세요. 유효기간은 첫 유효 대여부터 계산합니다.</p>
    {rows.map(({id, value}, index) => <fieldset className="grid gap-3 rounded-lg border p-3" key={id}>
      <legend>이용권 {index + 1}</legend>
      <div className="fields">
        <label>상품 코드<input name="productCode" required maxLength={40} readOnly={!!value} defaultValue={value?.productCode}/></label>
        <label>상품 이름<input name="productName" required maxLength={100} defaultValue={value?.productName}/></label>
        <label>상품 종류<input name="productType" required maxLength={64} pattern="[A-Z][A-Z0-9_]*"
          placeholder="대문자 업무 코드" title="영문 대문자로 시작하는 대문자, 숫자, 밑줄 조합" defaultValue={value?.productType}/></label>
        <label>가격(원)<input name="price" type="number" required min={0} max={2147483647} defaultValue={value?.price}/></label>
        <label>1회 이용 시간(분)<input name="rideMinutes" type="number" required min={1} max={2147483647} defaultValue={value?.rideMinutes}/></label>
        <label>유효기간(일)<input name="validityDays" type="number" required min={1} max={2147483647} defaultValue={value?.validityDays}/></label>
        <label>판매 상태<select name="saleStatus" defaultValue={value?.saleStatus}>
          <option value="SELLING">판매 중</option><option value="STOPPED">판매 중지</option>
        </select></label>
      </div>
      {(!value || (protectedProducts && !protectedProducts.some(p => p.productCode === value.productCode))) && <button type="button" onClick={() => setRows(rows.filter(row => row.id !== id))}>
        {value ? "예약한 신규 상품 철회" : "추가 취소"}
      </button>}
    </fieldset>)}
    <button type="button" onClick={() => setRows([...rows, { id:sequence.current++ }])}>상품 추가</button>
  </>;
}
