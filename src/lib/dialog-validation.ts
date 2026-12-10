/** Normalize once, then pass these exact values to every mock save path. */
export function positiveInteger(input: string, label: string) {
  const match = input.trim().match(/^(\d{1,3}(?:,\d{3})+|\d+)\s*(?:대|원|일|분|P)?$/i);
  const value = match ? Number(match[1].replaceAll(",", "")) : NaN;
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${label}은(는) 0보다 큰 정수로 입력해 주세요.`);
  return String(value);
}

export function normalizeDialogValues(values: Record<string, string>) {
  const normalized = { ...values };
  for (const [label, value] of Object.entries(values)) {
    if (label === "단계별 지급량" || label === "대여 시간 / 초과 단위") {
      const parts = value.split("/");
      const count = label === "단계별 지급량" ? 3 : 2;
      if (parts.length !== count) throw new Error(`${label}을(를) /로 구분해 ${count}개 입력해 주세요.`);
      normalized[label] = parts.map(part => positiveInteger(part, label)).join(" / ");
    } else if (/수량|용량|판매가|배정 예산|이용 기간|개인별 일일 한도/.test(label)) {
      normalized[label] = positiveInteger(value, label);
    }
  }
  return normalized;
}
