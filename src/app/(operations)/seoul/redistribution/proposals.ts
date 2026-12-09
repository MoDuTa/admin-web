import { fleet } from "@/lib/fleet";

export type Assignment = { driver: string; vehicle: string; vehicleId?: string };

export type Proposal = {
  id: string;
  reference: string;
  origin: string;
  quantity: number;
  stops: { station: string; quantity: number }[];
  target: string;
  taskType: string;
  assignment?: Assignment;
};

export const drivers = ["윤서진", "서준호", "홍도윤", "이수빈"];
// Keep the existing seed assignments stable; live choices use readFleet().
export const vehicles = fleet.slice(0, 3).map(vehicle => vehicle.name);

const rows: [string, string, string, number, string, boolean][] = [
  ["seongsu", "성수역 2번 출구", "뚝섬역 5번 출구", 6, "09:30", false],
  ["wangsimni", "왕십리역 광장", "서울숲 동문", 4, "10:00", false],
  ["haengdang", "행당역 3번 출구", "성수도서관", 3, "10:15", true],
  ["majang", "마장역 2번 출구", "용답체육공원", 5, "10:30", false],
  ["oksu", "옥수역 광장", "금남시장 입구", 4, "11:00", true],
  ["geumho", "금호역 1번 출구", "응봉역 광장", 3, "11:15", false],
  ["eungbong", "응봉역 광장", "마장역 2번 출구", 2, "11:30", true],
  ["sageun", "사근동 주민센터", "한양대 정문", 4, "11:45", false],
  ["hanyang", "한양대 정문", "행당역 3번 출구", 2, "12:00", true],
  ["yongdap", "용답체육공원", "사근동 주민센터", 3, "12:15", false],
  ["dapseomni", "답십리역 5번 출구", "마장동 주민센터", 4, "12:30", true],
  ["forest", "서울숲 동문", "뚝섬역 5번 출구", 2, "12:45", false],
  ["singeumho", "신금호역 3번 출구", "금남시장 입구", 4, "13:00", true],
  ["sangwangsimni", "상왕십리역 광장", "성동구청", 3, "13:15", true],
  ["gucheong", "성동구청", "왕십리역 광장", 2, "13:30", false],
  ["seongsulibrary", "성수도서관", "성수역 2번 출구", 3, "14:00", true],
];

export const proposals: Proposal[] = rows.map(([id, origin, destination, quantity, target, assigned], index) => ({
  id,
  reference: `RBL-20261203-${String(14 + index).padStart(3, "0")}`,
  origin,
  quantity,
  target,
  taskType: "대여소 재배치",
  stops: id === "seongsu"
    ? [{ station: destination, quantity: 4 }, { station: "서울숲 동문", quantity: 2 }]
    : [{ station: destination, quantity }],
  assignment: assigned ? { driver: drivers[index % drivers.length], vehicle: vehicles[index % vehicles.length] } : undefined,
}));
