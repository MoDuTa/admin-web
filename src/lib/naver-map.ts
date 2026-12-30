import type { mapIndex, MapPoint } from "./map-grid";

// Only the v3 interfaces needed by the renderer. No global SDK on the server.
type Coordinate = { lat(): number; lng(): number };
type Pixel = { x: number; y: number };
type Size = { width: number; height: number };
type Icon = { content: HTMLButtonElement; anchor: Pixel; size: Size };
type RoadMap = {
  getProjection(): { fromCoordToOffset(point: Coordinate): Pixel };
  getBounds(): { getSW(): Coordinate; getNE(): Coordinate };
  fitBounds(points: Coordinate[], padding: { top: number; bottom: number; left: number; right: number }): void;
  setCenter(point: Coordinate): void;
  getZoom(): number;
  setZoom(level: number): void;
  setSize(size: Size): void;
  destroy(): void;
};
type Marker = { setMap(map: null): void; setPosition(point: Coordinate): void; };
type Maps = {
  Map: new (host: HTMLElement, options: { center: Coordinate; zoom: number; maxZoom: number }) => RoadMap;
  Marker: new (options: { map: RoadMap; position: Coordinate; icon: Icon }) => Marker;
  LatLng: new (lat: number, lng: number) => Coordinate;
  Size: new (width: number, height: number) => Size;
  Point: new (x: number, y: number) => Pixel;
  Event: {
    addListener(target: RoadMap | Marker, name: string, handler: () => void): object;
    removeListener(listener: object): void;
  };
};
export type MapView = {
  index: ReturnType<typeof mapIndex>;
  selected?: MapPoint;
  focus: { id: string } | null;
  select: (id: string) => void;
  loading: boolean;
  search: object;
  label: (id: string) => string;
};
type Entry = { marker: Marker; listener: object; members: MapPoint[]; button: HTMLButtonElement };
const maxZoom = 21;

// Use the same action for pointer and keyboard, even when several sites
// occupy one coordinate and zooming cannot separate them.
export function canExpand(points: MapPoint[], zoom: number) {
  const first = points[0];
  return zoom < maxZoom && points.some(p => p.latitude !== first.latitude || p.longitude !== first.longitude);
}

function updateSymbol(button: HTMLButtonElement, points: MapPoint[], view: MapView, zoom: number) {
  const { id, tone, count } = points[0];
  const active = points.some(p => p.id === view.selected?.id);
  const group = points.length > 1;
  const action = canExpand(points, zoom) ? "확대" : "다음 지점 선택";
  const name = group ? "인접 대여소 " + points.length + "곳 · " + action : view.label(id);
  const text = group ? points.length + "곳" : tone === "inactive" ? "Ⅱ" : String(count ?? "?");
  if (button.textContent !== text) button.textContent = text;
  button.dataset.tone = group ? "cluster" : tone;
  button.dataset.active = String(active);
  button.setAttribute("aria-label", name);
  button.setAttribute("aria-pressed", String(active));
}

export function createRoadMap(host: HTMLElement, initial: MapView, ready: () => void, fail: () => void) {
  const maps = (window as Window & { naver?: { maps: Maps } }).naver!.maps;
  const coordinate = (p: MapPoint) => new maps.LatLng(p.latitude, p.longitude);
  const { north, south, east, west } = initial.index.extent;
  const map = new maps.Map(host, {
    center: new maps.LatLng((north + south) / 2, (east + west) / 2), zoom: 13, maxZoom,
  });
  const markers = new Map<string, Entry>();
  const listeners: object[] = [];
  let view = initial;
  let frame = 0;
  let closed = false;
  let fitOnResize = true;
  const icon = (content: HTMLButtonElement) => ({ content, anchor: new maps.Point(20, 20), size: new maps.Size(40, 40) });

  function move(point: MapPoint, zoom: number) {
    fitOnResize = false;
    map.setCenter(coordinate(point));
    map.setZoom(Math.min(maxZoom, zoom));
  }

  function click(id: string) {
    const members = markers.get(id)?.members;
    if (!members || closed) return;
    const first = members[0];
    if (canExpand(members, map.getZoom())) {
      move(first, map.getZoom() + 2);
      return;
    }
    // Identical coordinates cannot be separated by zooming.
    const current = members.findIndex(p => p.id === view.selected?.id);
    view.select(members[(current + 1) % members.length].id);
  }

  function remove(entry: Entry) {
    entry.button.onkeydown = null;
    maps.Event.removeListener(entry.listener);
    entry.marker.setMap(null);
  }

  function draw() {
    const bounds = map.getBounds();
    const sw = bounds.getSW(), ne = bounds.getNE();
    const projection = map.getProjection();
    const groups = view.index.visible({ south: sw.lat(), west: sw.lng(), north: ne.lat(), east: ne.lng() },
      p => projection.fromCoordToOffset(coordinate(p)));
    const keep = new Set<string>();
    const zoom = map.getZoom();
    for (const members of groups) {
      const point = members[0];
      const id = point.id;
      keep.add(id);
      const entry = markers.get(id);
      if (!entry) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "map-symbol";
        updateSymbol(button, members, view, zoom);
        const activate = () => guard(() => click(id));
        button.onkeydown = event => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.stopPropagation();
          event.preventDefault();
          if (!event.repeat) activate();
        };
        const marker = new maps.Marker({ map, position: coordinate(point), icon: icon(button) });
        const listener = maps.Event.addListener(marker, "click", activate);
        markers.set(id, { marker, listener, members, button });
      } else {
        const prior = entry.members[0];
        if (prior.latitude !== point.latitude || prior.longitude !== point.longitude) entry.marker.setPosition(coordinate(point));
        updateSymbol(entry.button, members, view, zoom);
        entry.members = members;
      }
    }
    for (const [id, entry] of markers) {
      if (keep.has(id)) continue;
      remove(entry);
      markers.delete(id);
    }
  }

  function guard(action: () => void) {
    if (closed) return;
    try { action(); } catch { fail(); }
  }
  function schedule() {
    if (closed || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; guard(draw); });
  }
  function fit() {
    const { south, north, west, east } = view.index.extent;
    if (south === north && west === east) {
      map.setCenter(new maps.LatLng(south, west));
      map.setZoom(16);
    } else {
      map.fitBounds([new maps.LatLng(south, west), new maps.LatLng(north, east)],
        { top: 44, bottom: 58, left: 44, right: 58 });
      if (map.getZoom() > 17) map.setZoom(17);
    }
    fitOnResize = true;
  }
  function locate() {
    if (view.selected) move(view.selected, Math.max(16, map.getZoom()));
  }
  // setSize may set inline dimensions on the SDK host. Observe its CSS-sized
  // parent so borders and responsive layout do not cause a resize feedback loop.
  const container = host.parentElement!;
  const observer = new ResizeObserver(() => guard(() => {
    if (!container.clientWidth || !container.clientHeight) return;
    map.setSize(new maps.Size(container.clientWidth, container.clientHeight));
    if (fitOnResize) fit();
    schedule();
  }));
  const manual = () => { fitOnResize = false; };
  function dispose() {
    closed = true;
    observer.disconnect();
    host.removeEventListener("wheel", manual);
    host.removeEventListener("touchstart", manual);
    cancelAnimationFrame(frame);
    for (const listener of listeners) maps.Event.removeListener(listener);
    markers.forEach(remove);
    markers.clear();
    map.destroy();
  }
  try {
    listeners.push(maps.Event.addListener(map, "idle", schedule));
    listeners.push(maps.Event.addListener(map, "dragstart", manual));
    host.addEventListener("wheel", manual, { passive: true });
    host.addEventListener("touchstart", manual, { passive: true });
    listeners.push(maps.Event.addListener(map, "tilesloaded", ready));
    observer.observe(container);
    if (view.focus && view.selected) locate();
    else fit();
    schedule();
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    dispose,
    reset: () => guard(fit),
    locate: () => guard(locate),
    zoom: (step: number) => guard(() => {
      fitOnResize = false;
      map.setZoom(map.getZoom() + step);
    }),
    update(next: MapView) {
      guard(() => {
        const previous = view;
        view = next;
        if (next.focus && next.focus !== previous.focus && next.selected?.id === next.focus.id) locate();
        else if (next.search !== previous.search || (fitOnResize && previous.loading && !next.loading)) fit();
        schedule();
      });
    },
  };
}
