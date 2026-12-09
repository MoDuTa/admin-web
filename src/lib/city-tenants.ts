import { screens, type Row } from "./admin-design";

export const cityRegister = screens.find(screen => screen.name === "테넌트 목록·등록")!
  .panels.find(panel => panel.columns?.some(column => column.text === "테넌트 코드"))!;
const cityNames = (cityRegister.rows ?? []).map(row => row.cells[0].text);
const province = /^(경기도|강원특별자치도|충청북도|충청남도|전북특별자치도|전라남도|경상북도|경상남도|제주특별자치도)\s*/;

export function cityName(input: string) {
  const name = input.trim().replace(province, "").trim();
  // 광주시(경기도)와 광주광역시는 서로 다른 도시다.
  if (name === "광주") return "";
  if (name === "광주시") return name;
  for (const city of cityNames) {
    const short = city.replace(/(특별자치시|특별시|광역시|특례시|시)$/, "");
    if (name === city || name === short || name === short + "시") return city;
  }
  if (/\S+(?:구|군|읍|면|동)\s/.test(name)) return "";
  return /^[가-힣][가-힣 ]+시$/.test(name) ? name : "";
}

export function registeredCityName(input: string, rows: Row[]) {
  const name = cityName(input);
  if (!name) throw new Error("도시 단위로 입력해 주세요. 예: 서울특별시, 대구광역시, 전주시");
  if (rows.some(row => cityName(row.cells[0].text) === name)) {
    throw new Error(name + " · 이미 등록된 도시입니다.");
  }
  return name;
}
