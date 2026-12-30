// Chrome fixture only. Exercise the map lifecycle without requesting real tiles.
function install() {
  const stats = window.mapTest = { map: null, markers: 0, listeners: 0, created: 0,
    loads: (window.mapTest?.loads ?? 0) + 1 };
  const listeners = new Set();
  const Event = {
    addListener(target, name, handler) {
      const entry = { target, name, handler };
      listeners.add(entry);
      stats.listeners = listeners.size;
      return entry;
    },
    removeListener(entry) {
      for (const item of [entry].flat()) listeners.delete(item);
      stats.listeners = listeners.size;
    },
    trigger(target, name, event) {
      for (const entry of [...listeners]) {
        if (entry.target === target && entry.name === name) entry.handler(event);
      }
    },
  };

  class Point {
    constructor(x, y) { this.x = x; this.y = y; }
  }
  class Size {
    constructor(width, height) { this.width = width; this.height = height; }
  }
  class LatLng {
    constructor(lat, lng) { this.y = lat; this.x = lng; }
    lat() { return this.y; }
    lng() { return this.x; }
  }
  class LatLngBounds {
    constructor(sw, ne) { this.sw = sw; this.ne = ne; }
    getSW() { return this.sw; }
    getNE() { return this.ne; }
  }

  // Local linear projection. The same scale drives fitting, clipping and marker positions.
  class MockMap {
    constructor(host, { center, zoom }) {
      stats.map = this;
      this.markers = new Set();
      this.host = host;
      this.size = new Size(host.clientWidth, host.clientHeight);
      this.updateByCoord(center, zoom);
    }
    getCenter() { return this.center; }
    getZoom() { return this.zoom; }
    getSize() { return this.size; }
    setSize(size) {
      this.size = size;
      Object.assign(this.host.style, {width:size.width+"px", height:size.height+"px"});
      this.draw();
    }
    setCenter(center) { this.updateByCoord(center, this.zoom); }
    setZoom(zoom) { this.updateByCoord(this.center, zoom); }
    morph(center, zoom) { this.updateByCoord(center, zoom); }
    updateByCoord(center, zoom = this.zoom) {
      this.center = center;
      this.zoom = Math.min(21, Math.max(1, zoom));
      this.scale = 256 * 2 ** this.zoom / 360;
      this.draw();
    }
    fitBounds(bounds, { top = 0, right = 0, bottom = 0, left = 0 } = {}) {
      const [sw, ne] = Array.isArray(bounds) ? bounds : [bounds.getSW(), bounds.getNE()];
      const x = (this.size.width - left - right) / Math.max(Math.abs(ne.x - sw.x), 1e-6);
      const y = (this.size.height - top - bottom) / Math.max(Math.abs(ne.y - sw.y), 1e-6);
      this.updateByCoord(new LatLng((sw.y + ne.y) / 2, (sw.x + ne.x) / 2),
        Math.floor(Math.log2(Math.min(x, y) * 360 / 256)));
    }
    getBounds() {
      const { x, y } = this.center;
      const dx = this.size.width / (2 * this.scale), dy = this.size.height / (2 * this.scale);
      return new LatLngBounds(new LatLng(y - dy, x - dx), new LatLng(y + dy, x + dx));
    }
    getProjection() {
      return { fromCoordToOffset: p => new Point(this.size.width / 2 + (p.x - this.center.x) * this.scale,
        this.size.height / 2 + (this.center.y - p.y) * this.scale) };
    }
    draw() {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        for (const marker of this.markers) marker.draw();
        Event.trigger(this, "idle");
        Event.trigger(this, "tilesloaded");
      }, 0);
    }
    destroy() {
      clearTimeout(this.timer);
      if (stats.map === this) stats.map = null;
      // Leave counters untouched: the application must release its own listeners and markers.
    }
  }

  class Marker {
    constructor({ map, position, icon, zIndex = 0 }) {
      stats.created++;
      this.element = document.createElement("div");
      this.element.style.position = "absolute";
      this.element.addEventListener("click", event => Event.trigger(this, "click", event));
      this.position = position;
      this.setZIndex(zIndex);
      this.setIcon(icon);
      this.setMap(map);
    }
    setMap(map) {
      if (this.map) {
        this.map.markers.delete(this);
        this.element.remove();
        stats.markers--;
      }
      this.map = map;
      if (map) {
        stats.markers++;
        map.markers.add(this);
        map.host.append(this.element);
        this.draw();
      }
    }
    setIcon(icon) {
      this.anchor = icon.anchor;
      if (typeof icon.content === "string") this.element.innerHTML = icon.content;
      else this.element.replaceChildren(icon.content);
      this.draw();
    }
    setPosition(position) { this.position = position; this.draw(); }
    setZIndex(index) { this.element.style.zIndex = String(index); }
    draw() {
      if (!this.map) return;
      const { x, y } = this.map.getProjection().fromCoordToOffset(this.position);
      this.element.style.left = x - (this.anchor?.x ?? 0) + "px";
      this.element.style.top = y - (this.anchor?.y ?? 0) + "px";
    }
  }
  window.naver = { maps: { Map: MockMap, Marker, LatLng, LatLngBounds, Point, Size, Event } };
  const callback = new URL(document.currentScript.src).searchParams.get("callback");
  if (callback) window[callback]();
}

module.exports = async function mockNaver(context) {
  await context.route("**/internal/map-config", route => route.fulfill({ json: { clientId: "test" } }));
  await context.route("https://oapi.map.naver.com/openapi/v3/maps.js*", route =>
    route.fulfill({ contentType: "application/javascript", body: "(" + install.toString() + ")();" }));
};
