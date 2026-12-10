type InventorySeries = { capacity: number; samples: number[]; description: string };

/** Station-specific demonstration observations/predictions (06–15 KST). */
const stations: Record<string, InventorySeries> = {
  "성수역 2번 출구": { capacity: 24, samples: [15, 17, 20, 22, 24, 20, 16, 14, 15, 18], description: "10시 포화 예상 후 대여로 재고가 감소합니다." },
  "뚝섬역 5번 출구": { capacity: 20, samples: [8, 7, 5, 3, 2, 4, 6, 8, 9, 10], description: "10시 재고 부족이 예상됩니다. 오전 재배치 보충을 확인하세요." },
  "서울숲 동문": { capacity: 20, samples: [7, 6, 4, 3, 2, 4, 5, 8, 10, 12], description: "10시 예상 재고는 2대입니다. 보충 후 오후 회복을 확인하세요." },
  "왕십리역 광장": { capacity: 24, samples: [14, 17, 20, 22, 23, 21, 19, 17, 16, 18], description: "10시 예상 재고 23대로 포화에 주의하세요." },
  "금호역 1번 출구": { capacity: 16, samples: [7, 8, 7, 6, 8, 9, 8, 7, 8, 9], description: "선택한 시간대에는 재고가 안정적으로 유지됩니다." },
};

export function inventorySeries(station: string): InventorySeries {
  if (Object.hasOwn(stations, station)) return stations[station];
  const all = Object.values(stations);
  return {
    capacity: all.reduce((sum, item) => sum + item.capacity, 0),
    samples: all[0].samples.map((_, index) => all.reduce((sum, item) => sum + item.samples[index], 0)),
    description: "목업에 포함된 5개 대여소의 시간대별 합계입니다.",
  };
}
