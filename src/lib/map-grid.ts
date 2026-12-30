export type MapPoint = {
  id: string;
  latitude: number;
  longitude: number;
  tone: "stock" | "empty" | "unknown" | "inactive";
  count: number | null;
};
export type Extent = { south: number; north: number; west: number; east: number };
type Offset = { x: number; y: number };
type Cell = Offset & { order: number; members: MapPoint[] };

// Leave a gap around the largest (44 px) marker including its selection ring.
const spacing = 52;

// Build once per result set. Only the visible latitude band needs a longitude
// check on pan, and only visible points need the SDK's current projection.
export function mapIndex(points: MapPoint[]) {
  if (!points.length) throw new Error("지도에 표시할 좌표가 없습니다.");
  const sorted = points.slice().sort((a, b) => a.latitude - b.latitude);
  let west = Infinity, east = -Infinity;
  for (const point of sorted) {
    west = Math.min(west, point.longitude);
    east = Math.max(east, point.longitude);
  }
  const extent = { south: sorted[0].latitude, north: sorted[sorted.length - 1].latitude, west, east };

  function visible(bounds: Extent, project: (point: MapPoint) => Offset) {
    let start = 0, end = sorted.length;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      if (sorted[middle].latitude < bounds.south) start = middle + 1;
      else end = middle;
    }

    const grid = new Map<number, Map<number, Cell>>();
    const groups: MapPoint[][] = [];
    for (let i = start; i < sorted.length && sorted[i].latitude <= bounds.north; i++) {
      const point = sorted[i];
      if (point.longitude < bounds.west || point.longitude > bounds.east) continue;
      const { x, y } = project(point);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const row = Math.floor(y / spacing), col = Math.floor(x / spacing);
      // A marker may overlap across cell boundaries. Choose the earliest
      // representative even when a small pan moves it into another cell.
      let match: Cell | undefined;
      for (let r = row - 1; r <= row + 1; r++) {
        const line = grid.get(r);
        if (!line) continue;
        for (let c = col - 1; c <= col + 1; c++) {
          const cell = line.get(c);
          if (cell && (!match || cell.order < match.order) &&
            Math.abs(cell.x - x) < spacing && Math.abs(cell.y - y) < spacing) match = cell;
        }
      }
      if (match) match.members.push(point);
      else {
        const members = [point];
        const line = grid.get(row) ?? new Map<number, Cell>();
        line.set(col, { x, y, members, order: groups.length });
        grid.set(row, line);
        groups.push(members);
      }
    }
    return groups;
  }

  return { extent, visible };
}
