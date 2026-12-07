import { node } from './dom.mjs';
import { leafletCoordinates, isLonLat } from './journey-coordinates.mjs';

export function pointStyle(point, optionCount) {
  if (optionCount === 1) return { className: 'route-shared', label: point.kind === 'stay' ? '住宿' : point.kind === 'terminal' ? '抵离点' : '景点' };
  if (point.options.length > 1) return { className: 'route-shared', label: point.kind === 'stay' ? '共同住宿' : point.kind === 'terminal' ? '共同抵离点' : '共享景点' };
  return { className: 'route-option-' + point.options[0], label: point.kind === 'stay' ? '住宿差异' : point.kind === 'terminal' ? '抵离差异' : '不同景点' };
}

export function lodgingCity(place) {
  if (typeof place.city === 'string' && place.city) return place.city;
  return /^(?:山东省?\s*)?青岛/u.test(place.address || '') || /青岛/u.test(place.name) ? '青岛' : '';
}

export function pointRequest({ id, place, kind }) {
  return {
    id, name: place.name, kind,
    ...(place.address && { address: place.address.replace(/\s*显示地图\s*$/u, '') }),
    ...(place.id?.startsWith('amap-') && { poiId: place.id.slice(5) }),
    ...(kind === 'stay' && { knownCity: lodgingCity(place) }),
  };
}

export function journeyPin(point, optionCount) {
  return node('span', {
    className: 'journey-pin journey-pin-' + point.kind + ' ' + pointStyle(point, optionCount).className,
    textContent: point.kind === 'stay' ? '住' : point.kind === 'terminal' ? '站' : point.number,
  });
}

function markerContent(point, model, positions, onSelect) {
  const content = journeyPin(point, model.sequences.length);
  const anchor = node('span', { className: 'journey-marker-anchor', 'data-anchor': point.visitId }, [
    node('i', { className: 'journey-marker-leader', 'aria-hidden': 'true' }),
    node('i', { className: 'journey-marker-dot', 'aria-hidden': 'true' }), content,
  ]);
  const position = positions.get(point.id);
  const samePlace = model.points.filter((item) => positions.get(item.id)?.join(',') === position.join(','));
  if (samePlace.length === 1) return anchor;
  const panel = node('div', { className: 'coincident-visits', hidden: true }, samePlace.map((item) => node('button', {
    type: 'button', className: 'coincident-visit', 'data-shared-visit': item.visitId,
    textContent: [item.number, item.place.name].filter(Boolean).join(' '),
    onclick: (event) => { event.stopPropagation(); onSelect(item.id); },
  })));
  content.append(panel);
  return anchor;
}

function arrangeMarkerLabels(markers, project) {
  const groups = [];
  for (const marker of markers) {
    const { x, y } = project(marker.position);
    const entry = { marker, x, y };
    const group = groups.find((items) => items.some((item) => Math.hypot(item.x - x, item.y - y) < 42));
    if (group) group.push(entry);
    else groups.push([entry]);
  }
  for (const group of groups) {
    const centerX = group.reduce((sum, { x }) => sum + x, 0) / group.length;
    const centerY = group.reduce((sum, { y }) => sum + y, 0) / group.length;
    const columns = Math.min(4, group.length);
    group.forEach(({ marker, x, y }, index) => {
      const dx = centerX - x + (index % columns - (columns - 1) / 2) * 38;
      const dy = group.length === 1 ? 0 : centerY - y - 28 - Math.floor(index / columns) * 38;
      marker.content.style.setProperty('--pin-x', dx + 'px');
      marker.content.style.setProperty('--pin-y', dy + 'px');
      marker.content.style.setProperty('--pin-leader', Math.hypot(dx, dy) + 'px');
      marker.content.style.setProperty('--pin-angle', Math.atan2(dy, dx) + 'rad');
      marker.content.classList.toggle('has-leader', group.length > 1);
    });
  }
}

let sdkPromise;
function loadMap({ key, serviceHost }) {
  if (globalThis.AMap?.Map) return Promise.resolve(globalThis.AMap);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const proxy = new URL(serviceHost);
    if (!(proxy.protocol === 'https:' || proxy.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(proxy.hostname)) ||
        proxy.username || proxy.password || proxy.hash || proxy.search) throw new Error('无效的地图安全代理地址');
    globalThis._AMapSecurityConfig = { serviceHost: proxy.href.replace(/\/$/u, '') };
    const script = node('script', { async: true, src: 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(key) });
    const timeout = setTimeout(() => fail(), 12000);
    function fail() {
      clearTimeout(timeout);
      script.remove();
      reject(new Error('地图底图加载失败'));
    }
    script.onload = () => {
      clearTimeout(timeout);
      if (globalThis.AMap?.Map) resolve(globalThis.AMap);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  }).catch((error) => {
    sdkPromise = null;
    throw error;
  });
  return sdkPromise;
}

export async function showJourneyMap(host, model, result, onSelect) {
  if (result.provider === 'osm') return showOpenMap(host, model, result, onSelect);
  const AMap = await loadMap(result.sdk);
  if (!host.isConnected) return null;
  const positions = new Map(result.points.filter(({ status, crs, coordinates }) =>
    status === 'verified' && crs === 'GCJ-02' && isLonLat(coordinates)).map((point) => [point.id, point.coordinates]));
  const map = new AMap.Map(host, { viewMode: '2D', zoom: 12, center: [...positions.values()][0], resizeEnable: true, scrollWheel: false });
  const markers = new Map();
  const paths = [];
  try {
    for (const point of model.points) {
      const position = positions.get(point.id);
      if (!position) continue;
      const content = markerContent(point, model, positions, onSelect);
      const marker = new AMap.Marker({ position, title: point.place.name, content,
        anchor: 'center', zIndex: 120 });
      marker.on('click', () => onSelect(point.id));
      markers.set(point.id, { marker, content, position, options: point.options });
    }
    const rendered = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('地图底图加载超时')), 12000);
      map.on('complete', () => { clearTimeout(timer); resolve(); });
    });
    const overlays = Array.from(markers.values(), ({ marker }) => marker);
    map.add(overlays);
    await rendered;
    if (!host.isConnected) { map.destroy(); return null; }
    if (overlays.length > 1) map.setFitView(overlays, true, [36, 36, 36, 36], 16);
    const relabel = () => arrangeMarkerLabels([...markers.values()].filter(({ visible }) => visible !== false),
      (position) => map.lngLatToContainer(new AMap.LngLat(...position)));
    map.on('zoomend', relabel);
    relabel();
    return {
      destroy: () => map.destroy(),
      focus(id, pan = true) {
        for (const [key, { content, marker }] of markers) {
          content.querySelector('.journey-pin').classList.toggle('is-focused', key === id);
          const panel = content.querySelector('.coincident-visits');
          if (panel) panel.hidden = key !== id;
          marker.setzIndex(key === id ? 180 : 120);
        }
        if (pan && positions.has(id)) map.panTo(positions.get(id));
      },
      setPaths(lines, option) {
        map.remove(paths.splice(0).map(({ line }) => line));
        const sources = new Map(lines.map(({ key, sections }) => [key, sections]));
        for (const route of model.routes) {
          for (const section of sources.get(route.key) || []) {
            const line = new AMap.Polyline({ path: section, strokeColor: route.optionIndex ? '#9b4e33' : '#28617a',
              strokeWeight: route.optionIndex ? 3 : 6, strokeOpacity: .9, strokeStyle: route.optionIndex ? 'dashed' : 'solid' });
            paths.push({ option: route.optionIndex, line });
            map.add(line);
            if (option != null && route.optionIndex !== option) line.hide();
          }
        }
      },
      filter(option) {
        for (const entry of markers.values()) {
          entry.visible = option == null || entry.options.includes(option);
          if (entry.visible) entry.marker.show();
          else entry.marker.hide();
        }
        for (const { line, option: pathOption } of paths) {
          if (option == null || option === pathOption) line.show();
          else line.hide();
        }
        const visible = [...markers.values()].filter(({ options }) => option == null || options.includes(option));
        if (visible.length) map.setFitView(visible.map(({ marker }) => marker), true, [52, 52, 52, 52], 16);
        relabel();
      },
    };
  } catch (error) {
    map.destroy();
    throw error;
  }
}

let leafletPromise;
function loadLeaflet() {
  if (!leafletPromise) {
    leafletPromise = new Promise((resolve, reject) => {
      const style = node('link', { rel: 'stylesheet', href: new URL('./vendor/leaflet/leaflet.css', import.meta.url).href });
      const script = node('script', { src: new URL('./vendor/leaflet/leaflet.js', import.meta.url).href });
      const failed = () => reject(new Error('地图组件未能加载'));
      const loaded = (asset) => new Promise((done) => { asset.onload = done; asset.onerror = failed; });
      Promise.all([loaded(style), loaded(script)]).then(() => resolve(globalThis.L));
      document.head.append(style, script);
    }).catch((error) => { leafletPromise = null; throw error; });
  }
  return leafletPromise;
}

async function showOpenMap(host, model, result, onSelect) {
  const leaflet = await loadLeaflet();
  if (!host.isConnected) return null;
  const map = leaflet.map(host, { scrollWheelZoom: false, maxZoom: 19 });
  const latLng = (coordinates) => leafletCoordinates(coordinates, result.crs);
  const positions = new Map(result.points.filter(({ status, coordinates, crs }) =>
    status === 'verified' && crs === result.crs && isLonLat(coordinates))
    .map(({ id, coordinates }) => [id, latLng(coordinates)]));
  const markers = new Map();
  const paths = [];
  const hideable = (layer, show) => { if (show) layer.addTo(map); else layer.remove(); };
  try {
    for (const point of model.points) {
      const position = positions.get(point.id);
      if (!position) continue;
      const content = markerContent(point, model, positions, onSelect);
      const icon = leaflet.divIcon({ className: 'journey-map-marker', html: content, iconSize: [32, 32], iconAnchor: [16, 16] });
      const marker = leaflet.marker(position, { icon, title: point.place.name }).addTo(map);
      marker.on('click', () => onSelect(point.id));
      markers.set(point.id, { marker, content, position, options: point.options });
    }
    if (positions.size > 1) map.fitBounds([...positions.values()], { padding: [55, 55], maxZoom: 15 });
    else map.setView([...positions.values()][0] || latLng(result.center), positions.size ? 13 : 11);
    const relabel = () => arrangeMarkerLabels([...markers.values()].filter(({ marker }) => map.hasLayer(marker)),
      (position) => map.latLngToLayerPoint(position));
    map.on('zoomend', relabel);
    relabel();
    const base = leaflet.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
      maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin',
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · ' +
        '<a href="https://openstreetmap.de/germanstyle/">FOSSGIS 底图</a>',
    });
    await new Promise((resolve, reject) => {
      let success = 0;
      const ready = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        if (success) ready();
        else reject(new Error('开放地图底图加载超时'));
      }, 16000);
      base.on('tileload', () => {
        if (++success === 3) ready();
      });
      base.once('load', () => {
        if (success) ready();
        else { clearTimeout(timer); reject(new Error('开放地图底图暂不可用')); }
      });
      base.addTo(map);
    });
    if (!host.isConnected) { map.remove(); return null; }
    return {
      destroy: () => map.remove(),
      focus(id, pan = true) {
        for (const [key, { marker, content }] of markers) {
          content.querySelector('.journey-pin').classList.toggle('is-focused', id === key);
          const panel = content.querySelector('.coincident-visits');
          if (panel) panel.hidden = id !== key;
          marker.setZIndexOffset(id === key ? 500 : 0);
        }
        if (pan && positions.has(id)) map.panInside(positions.get(id), { padding: [44, 44] });
      },
      setPaths(lines, option) {
        paths.splice(0).forEach(({ line }) => line.remove());
        const sources = new Map(lines.map(({ key, sections }) => [key, sections]));
        for (const route of model.routes) {
          for (const section of sources.get(route.key) || []) {
            const line = leaflet.polyline(section.map(latLng), {
              color: route.optionIndex ? '#9b4e33' : '#28617a', weight: route.optionIndex ? 4 : 6,
              dashArray: route.optionIndex ? '8 6' : null, bubblingMouseEvents: false,
            });
            paths.push({ option: route.optionIndex, line });
            hideable(line, option == null || route.optionIndex === option);
          }
        }
      },
      filter(option) {
        for (const { marker, options } of markers.values()) hideable(marker, option == null || options.includes(option));
        for (const { line, option: pathOption } of paths) hideable(line, option == null || option === pathOption);
        const visible = [...markers.entries()].filter(([, { options }]) => option == null || options.includes(option))
          .map(([id]) => positions.get(id));
        if (visible.length > 1) map.fitBounds(visible, { padding: [55, 55], maxZoom: 15 });
        else if (visible.length) map.setView(visible[0], 13);
        relabel();
      },
    };
  } catch (error) {
    map.remove();
    throw error;
  }
}
