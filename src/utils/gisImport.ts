import {
  GisBounds,
  GisFeature,
  GisGeometry,
  GisLayer,
  LAYER_COLOR_PALETTE,
  LatLngPoint,
} from '../types/maps';

export interface ParsedLayerDraft {
  name: string;
  sourceFormat: string;
  fileName: string;
  features: GisFeature[];
  bounds: GisBounds | null;
}

export const ACCEPTED_GIS_EXTENSIONS =
  '.geojson,.json,.kml,.kmz,.shp,.zip,.gpx,.wkt,.gml,.xml,.topojson,.dxf,.csv,.tsv,.txt';

const utf8Decoder = new TextDecoder('utf-8');

let featureCounter = 0;
function nextFeatureId(): string {
  featureCounter += 1;
  return `gf-${Date.now().toString(36)}-${featureCounter}`;
}

function isValidCoord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function stripFileExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '') || fileName;
}

function normalizeProps(
  raw: Record<string, unknown> | null | undefined
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    if (v === null || v === undefined) {
      out[k] = null;
    } else if (
      typeof v === 'string' ||
      typeof v === 'number' ||
      typeof v === 'boolean'
    ) {
      out[k] = v;
    } else {
      try {
        out[k] = JSON.stringify(v);
      } catch {
        out[k] = String(v);
      }
    }
  }
  return out;
}

function pickFeatureName(
  props: Record<string, string | number | boolean | null>,
  fallback: string
): string {
  const candidates = ['name', 'Name', 'NAME', 'nama', 'NAMA', 'nama_titik', 'title', 'label', 'id'];
  for (const key of candidates) {
    const val = props[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (typeof val === 'number') return String(val);
  }
  return fallback;
}

export function computeFeaturesBounds(features: GisFeature[]): GisBounds | null {
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;

  const extend = (pt: LatLngPoint) => {
    if (!isValidCoord(pt.lat, pt.lng)) return;
    if (pt.lat < south) south = pt.lat;
    if (pt.lat > north) north = pt.lat;
    if (pt.lng < west) west = pt.lng;
    if (pt.lng > east) east = pt.lng;
  };

  for (const feat of features) {
    if (feat.geometry.type === 'Point') {
      extend(feat.geometry.coordinate);
    } else if (feat.geometry.type === 'LineString') {
      feat.geometry.path.forEach(extend);
    } else if (feat.geometry.type === 'Polygon') {
      feat.geometry.rings.forEach((ring) => ring.forEach(extend));
    }
  }

  if (!Number.isFinite(south)) return null;
  return { south, west, north, east };
}

export function createGisLayerFromDraft(
  draft: ParsedLayerDraft,
  colorIndex: number
): GisLayer {
  const color = LAYER_COLOR_PALETTE[colorIndex % LAYER_COLOR_PALETTE.length];
  return {
    id: `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: draft.name,
    sourceFormat: draft.sourceFormat,
    fileName: draft.fileName,
    color,
    opacity: 0.85,
    visible: true,
    features: draft.features,
    bounds: draft.bounds ?? computeFeaturesBounds(draft.features),
    importedAt: new Date().toISOString(),
  };
}

// ============================================================================
// Pure TypeScript ZIP Extractor (Store + Deflate via native DecompressionStream)
// ============================================================================

interface ExtractedZipEntry {
  filename: string;
  data: Uint8Array;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser tidak mendukung dekompresi ZIP Deflate.');
  }
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const stream = new Blob([copy])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

async function extractZipEntries(buffer: ArrayBuffer): Promise<ExtractedZipEntry[]> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Locate End of Central Directory (0x06054b50) scanning backward
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Berkas ZIP tidak valid atau rusak.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const entries: ExtractedZipEntry[] = [];

  let offset = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (offset + 46 > bytes.length) break;
    if (view.getUint32(offset, true) !== 0x02014b50) break;

    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);

    const filename = utf8Decoder.decode(
      bytes.subarray(offset + 46, offset + 46 + nameLen)
    );
    offset += 46 + nameLen + extraLen + commentLen;

    // Skip directories and macOS metadata folders
    if (filename.endsWith('/') || filename.startsWith('__MACOSX/')) continue;

    if (localHeaderOffset + 30 > bytes.length) continue;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    let data: Uint8Array;
    if (method === 0) {
      data = rawSlice.slice();
    } else if (method === 8) {
      data = await inflateRawBytes(rawSlice);
    } else {
      continue;
    }

    entries.push({ filename, data });
  }

  return entries;
}

// ============================================================================
// 1. GeoJSON Parser
// ============================================================================

function geoJsonGeometryToFeatures(
  geom: unknown,
  props: Record<string, string | number | boolean | null>,
  baseLabel: string,
  out: GisFeature[]
): void {
  if (!geom || typeof geom !== 'object') return;
  const g = geom as { type?: string; coordinates?: unknown; geometries?: unknown[] };
  const name = pickFeatureName(props, baseLabel);

  const toPt = (coord: unknown): LatLngPoint | null => {
    if (!Array.isArray(coord) || coord.length < 2) return null;
    const lng = Number(coord[0]);
    const lat = Number(coord[1]);
    return isValidCoord(lat, lng) ? { lat, lng } : null;
  };

  switch (g.type) {
    case 'Point': {
      const pt = toPt(g.coordinates);
      if (pt) {
        out.push({ id: nextFeatureId(), name, geometry: { type: 'Point', coordinate: pt }, properties: props });
      }
      break;
    }
    case 'MultiPoint': {
      if (Array.isArray(g.coordinates)) {
        g.coordinates.forEach((c, idx) => {
          const pt = toPt(c);
          if (pt) {
            out.push({
              id: nextFeatureId(),
              name: `${name} #${idx + 1}`,
              geometry: { type: 'Point', coordinate: pt },
              properties: props,
            });
          }
        });
      }
      break;
    }
    case 'LineString': {
      if (Array.isArray(g.coordinates)) {
        const path = g.coordinates.map(toPt).filter((p): p is LatLngPoint => p !== null);
        if (path.length >= 2) {
          out.push({ id: nextFeatureId(), name, geometry: { type: 'LineString', path }, properties: props });
        }
      }
      break;
    }
    case 'MultiLineString': {
      if (Array.isArray(g.coordinates)) {
        g.coordinates.forEach((line, idx) => {
          if (!Array.isArray(line)) return;
          const path = line.map(toPt).filter((p): p is LatLngPoint => p !== null);
          if (path.length >= 2) {
            out.push({
              id: nextFeatureId(),
              name: `${name} #${idx + 1}`,
              geometry: { type: 'LineString', path },
              properties: props,
            });
          }
        });
      }
      break;
    }
    case 'Polygon': {
      if (Array.isArray(g.coordinates)) {
        const rings = g.coordinates
          .map((ring) =>
            Array.isArray(ring)
              ? ring.map(toPt).filter((p): p is LatLngPoint => p !== null)
              : []
          )
          .filter((r) => r.length >= 3);
        if (rings.length > 0) {
          out.push({ id: nextFeatureId(), name, geometry: { type: 'Polygon', rings }, properties: props });
        }
      }
      break;
    }
    case 'MultiPolygon': {
      if (Array.isArray(g.coordinates)) {
        g.coordinates.forEach((poly, idx) => {
          if (!Array.isArray(poly)) return;
          const rings = poly
            .map((ring) =>
              Array.isArray(ring)
                ? ring.map(toPt).filter((p): p is LatLngPoint => p !== null)
                : []
            )
            .filter((r) => r.length >= 3);
          if (rings.length > 0) {
            out.push({
              id: nextFeatureId(),
              name: `${name} #${idx + 1}`,
              geometry: { type: 'Polygon', rings },
              properties: props,
            });
          }
        });
      }
      break;
    }
    case 'GeometryCollection': {
      if (Array.isArray(g.geometries)) {
        g.geometries.forEach((sub, idx) =>
          geoJsonGeometryToFeatures(sub, props, `${name} #${idx + 1}`, out)
        );
      }
      break;
    }
  }
}

function parseGeoJsonObject(
  data: unknown,
  fileName: string,
  formatLabel = 'GeoJSON'
): ParsedLayerDraft {
  const features: GisFeature[] = [];
  const obj = data as Record<string, unknown>;

  if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    obj.features.forEach((f, idx) => {
      const feat = f as Record<string, unknown>;
      const props = normalizeProps(feat.properties as Record<string, unknown>);
      geoJsonGeometryToFeatures(feat.geometry, props, `Fitur ${idx + 1}`, features);
    });
  } else if (obj.type === 'Feature') {
    const props = normalizeProps(obj.properties as Record<string, unknown>);
    geoJsonGeometryToFeatures(obj.geometry, props, stripFileExtension(fileName), features);
  } else if (typeof obj.type === 'string') {
    geoJsonGeometryToFeatures(obj, {}, stripFileExtension(fileName), features);
  }

  const layerName =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim()
      : stripFileExtension(fileName);

  return {
    name: layerName,
    sourceFormat: formatLabel,
    fileName,
    features,
    bounds: computeFeaturesBounds(features),
  };
}

// ============================================================================
// 2. TopoJSON Parser
// ============================================================================

function parseTopoJsonObject(data: unknown, fileName: string): ParsedLayerDraft {
  const topo = data as {
    type?: string;
    transform?: { scale: [number, number]; translate: [number, number] };
    arcs?: Array<Array<[number, number]>>;
    objects?: Record<string, unknown>;
  };

  if (topo.type !== 'Topology' || !topo.objects) {
    throw new Error('Struktur TopoJSON tidak valid.');
  }

  const transform = topo.transform;
  const decodePoint = (coord: [number, number]): [number, number] => {
    if (!transform) return [coord[0], coord[1]];
    return [
      coord[0] * transform.scale[0] + transform.translate[0],
      coord[1] * transform.scale[1] + transform.translate[1],
    ];
  };

  const decodedArcs: Array<Array<[number, number]>> = (topo.arcs ?? []).map((arc) => {
    if (!transform) return arc.map((c) => [c[0], c[1]]);
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [
        x * transform.scale[0] + transform.translate[0],
        y * transform.scale[1] + transform.translate[1],
      ];
    });
  });

  const stitchArcs = (arcIndices: number[]): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    for (const rawIdx of arcIndices) {
      const reversed = rawIdx < 0;
      const idx = reversed ? ~rawIdx : rawIdx;
      const arc = decodedArcs[idx];
      if (!arc) continue;
      const pts = reversed ? [...arc].reverse() : arc;
      for (let i = 0; i < pts.length; i++) {
        if (i === 0 && out.length > 0) continue;
        out.push(pts[i]);
      }
    }
    return out;
  };

  const features: GisFeature[] = [];

  const convertObject = (obj: unknown, fallbackName: string) => {
    if (!obj || typeof obj !== 'object') return;
    const g = obj as {
      type?: string;
      properties?: Record<string, unknown>;
      coordinates?: unknown;
      arcs?: unknown;
      geometries?: unknown[];
    };
    const props = normalizeProps(g.properties);

    switch (g.type) {
      case 'Point': {
        if (Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
          const [lng, lat] = decodePoint([Number(g.coordinates[0]), Number(g.coordinates[1])]);
          geoJsonGeometryToFeatures({ type: 'Point', coordinates: [lng, lat] }, props, fallbackName, features);
        }
        break;
      }
      case 'MultiPoint': {
        if (Array.isArray(g.coordinates)) {
          const coords = g.coordinates
            .filter((c): c is [number, number] => Array.isArray(c) && c.length >= 2)
            .map((c) => decodePoint([Number(c[0]), Number(c[1])]));
          geoJsonGeometryToFeatures({ type: 'MultiPoint', coordinates: coords }, props, fallbackName, features);
        }
        break;
      }
      case 'LineString': {
        if (Array.isArray(g.arcs)) {
          const coords = stitchArcs(g.arcs as number[]);
          geoJsonGeometryToFeatures({ type: 'LineString', coordinates: coords }, props, fallbackName, features);
        }
        break;
      }
      case 'MultiLineString': {
        if (Array.isArray(g.arcs)) {
          const lines = (g.arcs as number[][]).map(stitchArcs);
          geoJsonGeometryToFeatures({ type: 'MultiLineString', coordinates: lines }, props, fallbackName, features);
        }
        break;
      }
      case 'Polygon': {
        if (Array.isArray(g.arcs)) {
          const rings = (g.arcs as number[][]).map(stitchArcs);
          geoJsonGeometryToFeatures({ type: 'Polygon', coordinates: rings }, props, fallbackName, features);
        }
        break;
      }
      case 'MultiPolygon': {
        if (Array.isArray(g.arcs)) {
          const polys = (g.arcs as number[][][]).map((poly) => poly.map(stitchArcs));
          geoJsonGeometryToFeatures({ type: 'MultiPolygon', coordinates: polys }, props, fallbackName, features);
        }
        break;
      }
      case 'GeometryCollection': {
        if (Array.isArray(g.geometries)) {
          g.geometries.forEach((sub, idx) =>
            convertObject(sub, `${fallbackName} #${idx + 1}`)
          );
        }
        break;
      }
    }
  };

  for (const [objName, objVal] of Object.entries(topo.objects)) {
    convertObject(objVal, objName);
  }

  return {
    name: stripFileExtension(fileName),
    sourceFormat: 'TopoJSON',
    fileName,
    features,
    bounds: computeFeaturesBounds(features),
  };
}

// ============================================================================
// 3. KML Parser (XML)
// ============================================================================

function parseKmlCoordString(text: string): LatLngPoint[] {
  const pts: LatLngPoint[] = [];
  const tokens = text.trim().split(/\s+/);
  for (const tok of tokens) {
    const parts = tok.split(',');
    if (parts.length < 2) continue;
    const lng = Number(parts[0]);
    const lat = Number(parts[1]);
    if (isValidCoord(lat, lng)) {
      pts.push({ lat, lng });
    }
  }
  return pts;
}

function getDirectOrDescendantText(el: Element, localName: string): string {
  const nodes = el.getElementsByTagNameNS('*', localName);
  if (nodes.length > 0) {
    return nodes[0].textContent?.trim() ?? '';
  }
  return '';
}

function parseKmlText(xmlText: string, fileName: string, formatLabel = 'KML'): ParsedLayerDraft {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const placemarks = Array.from(doc.getElementsByTagNameNS('*', 'Placemark'));
  const features: GisFeature[] = [];

  placemarks.forEach((pm, idx) => {
    const name = getDirectOrDescendantText(pm, 'name') || `Placemark ${idx + 1}`;
    const desc = getDirectOrDescendantText(pm, 'description');
    const props: Record<string, string | number | boolean | null> = { name };
    if (desc) props.description = desc;

    const dataNodes = Array.from(pm.getElementsByTagNameNS('*', 'Data'));
    for (const d of dataNodes) {
      const k = d.getAttribute('name');
      const v = getDirectOrDescendantText(d, 'value');
      if (k) props[k] = v;
    }
    const simpleDataNodes = Array.from(pm.getElementsByTagNameNS('*', 'SimpleData'));
    for (const sd of simpleDataNodes) {
      const k = sd.getAttribute('name');
      if (k) props[k] = sd.textContent?.trim() ?? '';
    }

    // Polygons
    const polygons = Array.from(pm.getElementsByTagNameNS('*', 'Polygon'));
    for (const poly of polygons) {
      const rings: LatLngPoint[][] = [];
      const outer = poly.getElementsByTagNameNS('*', 'outerBoundaryIs')[0];
      if (outer) {
        const coords = parseKmlCoordString(getDirectOrDescendantText(outer, 'coordinates'));
        if (coords.length >= 3) rings.push(coords);
      }
      const inners = Array.from(poly.getElementsByTagNameNS('*', 'innerBoundaryIs'));
      for (const inner of inners) {
        const coords = parseKmlCoordString(getDirectOrDescendantText(inner, 'coordinates'));
        if (coords.length >= 3) rings.push(coords);
      }
      if (rings.length > 0) {
        features.push({
          id: nextFeatureId(),
          name,
          geometry: { type: 'Polygon', rings },
          properties: { ...props },
        });
      }
    }

    // LineStrings
    const lines = Array.from(pm.getElementsByTagNameNS('*', 'LineString'));
    for (const line of lines) {
      const path = parseKmlCoordString(getDirectOrDescendantText(line, 'coordinates'));
      if (path.length >= 2) {
        features.push({
          id: nextFeatureId(),
          name,
          geometry: { type: 'LineString', path },
          properties: { ...props },
        });
      }
    }

    // Points
    const points = Array.from(pm.getElementsByTagNameNS('*', 'Point'));
    for (const ptEl of points) {
      const coords = parseKmlCoordString(getDirectOrDescendantText(ptEl, 'coordinates'));
      if (coords.length >= 1) {
        features.push({
          id: nextFeatureId(),
          name,
          geometry: { type: 'Point', coordinate: coords[0] },
          properties: { ...props },
        });
      }
    }
  });

  const docNameEl = doc.getElementsByTagNameNS('*', 'Document')[0];
  const docName = docNameEl
    ? Array.from(docNameEl.children)
        .find((c) => c.localName === 'name')
        ?.textContent?.trim()
    : '';

  return {
    name: docName || stripFileExtension(fileName),
    sourceFormat: formatLabel,
    fileName,
    features,
    bounds: computeFeaturesBounds(features),
  };
}

// ============================================================================
// 4. GPX Parser (XML)
// ============================================================================

function parseGpxText(xmlText: string, fileName: string): ParsedLayerDraft {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const features: GisFeature[] = [];

  // Waypoints
  const wpts = Array.from(doc.getElementsByTagNameNS('*', 'wpt'));
  wpts.forEach((wpt, idx) => {
    const lat = Number(wpt.getAttribute('lat'));
    const lng = Number(wpt.getAttribute('lon'));
    if (!isValidCoord(lat, lng)) return;
    const name = getDirectOrDescendantText(wpt, 'name') || `Waypoint ${idx + 1}`;
    const desc = getDirectOrDescendantText(wpt, 'desc');
    const ele = getDirectOrDescendantText(wpt, 'ele');
    const props: Record<string, string | number | boolean | null> = { name, type: 'waypoint' };
    if (desc) props.description = desc;
    if (ele) props.elevation = Number(ele);
    features.push({
      id: nextFeatureId(),
      name,
      geometry: { type: 'Point', coordinate: { lat, lng } },
      properties: props,
    });
  });

  // Tracks
  const trks = Array.from(doc.getElementsByTagNameNS('*', 'trk'));
  trks.forEach((trk, idx) => {
    const name = getDirectOrDescendantText(trk, 'name') || `Track ${idx + 1}`;
    const segs = Array.from(trk.getElementsByTagNameNS('*', 'trkseg'));
    segs.forEach((seg, sIdx) => {
      const pts: LatLngPoint[] = [];
      const trkpts = Array.from(seg.getElementsByTagNameNS('*', 'trkpt'));
      for (const p of trkpts) {
        const lat = Number(p.getAttribute('lat'));
        const lng = Number(p.getAttribute('lon'));
        if (isValidCoord(lat, lng)) pts.push({ lat, lng });
      }
      if (pts.length >= 2) {
        features.push({
          id: nextFeatureId(),
          name: segs.length > 1 ? `${name} #${sIdx + 1}` : name,
          geometry: { type: 'LineString', path: pts },
          properties: { name, type: 'track', points: pts.length },
        });
      }
    });
  });

  // Routes
  const rtes = Array.from(doc.getElementsByTagNameNS('*', 'rte'));
  rtes.forEach((rte, idx) => {
    const name = getDirectOrDescendantText(rte, 'name') || `Route ${idx + 1}`;
    const pts: LatLngPoint[] = [];
    const rtepts = Array.from(rte.getElementsByTagNameNS('*', 'rtept'));
    for (const p of rtepts) {
      const lat = Number(p.getAttribute('lat'));
      const lng = Number(p.getAttribute('lon'));
      if (isValidCoord(lat, lng)) pts.push({ lat, lng });
    }
    if (pts.length >= 2) {
      features.push({
        id: nextFeatureId(),
        name,
        geometry: { type: 'LineString', path: pts },
        properties: { name, type: 'route', points: pts.length },
      });
    }
  });

  const metaEl = doc.getElementsByTagNameNS('*', 'metadata')[0];
  const metaName = metaEl ? getDirectOrDescendantText(metaEl, 'name') : '';

  return {
    name: metaName || stripFileExtension(fileName),
    sourceFormat: 'GPX',
    fileName,
    features,
    bounds: computeFeaturesBounds(features),
  };
}

// ============================================================================
// 5. GML Parser (OGC GML 2 / 3.2)
// ============================================================================

function parseGmlCoordsFromPosList(
  text: string,
  latFirst: boolean,
  dim = 2
): LatLngPoint[] {
  const nums = text
    .trim()
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n));
  const pts: LatLngPoint[] = [];
  for (let i = 0; i + 1 < nums.length; i += dim) {
    const a = nums[i];
    const b = nums[i + 1];
    let lat = latFirst ? a : b;
    let lng = latFirst ? b : a;
    if (!isValidCoord(lat, lng) && isValidCoord(b, a)) {
      lat = b;
      lng = a;
    }
    if (isValidCoord(lat, lng)) {
      pts.push({ lat, lng });
    }
  }
  return pts;
}

function isGmlLatFirst(el: Element): boolean {
  let cur: Element | null = el;
  while (cur) {
    const srs = cur.getAttribute('srsName') || '';
    if (srs) {
      if (srs.includes('CRS84') || srs.includes('84')) return false;
      if (srs.includes('EPSG::4326') || srs.includes('epsg:4326') || srs.includes('4326')) {
        return true;
      }
    }
    cur = cur.parentElement;
  }
  return false;
}

function extractGmlRingCoords(container: Element, latFirst: boolean): LatLngPoint[] {
  const posList = container.getElementsByTagNameNS('*', 'posList')[0];
  if (posList) {
    const dim = Number(posList.getAttribute('srsDimension')) || 2;
    return parseGmlCoordsFromPosList(posList.textContent ?? '', latFirst, dim);
  }
  const coordsEl = container.getElementsByTagNameNS('*', 'coordinates')[0];
  if (coordsEl) {
    return parseKmlCoordString(coordsEl.textContent ?? '');
  }
  const posEls = Array.from(container.getElementsByTagNameNS('*', 'pos'));
  if (posEls.length > 0) {
    return posEls.flatMap((el) =>
      parseGmlCoordsFromPosList(el.textContent ?? '', latFirst, 2)
    );
  }
  return [];
}

function parseGmlText(xmlText: string, fileName: string): ParsedLayerDraft {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const features: GisFeature[] = [];

  const polygons = Array.from(doc.getElementsByTagNameNS('*', 'Polygon'));
  polygons.forEach((poly, idx) => {
    const latFirst = isGmlLatFirst(poly);
    const rings: LatLngPoint[][] = [];
    const ext =
      poly.getElementsByTagNameNS('*', 'exterior')[0] ??
      poly.getElementsByTagNameNS('*', 'outerBoundaryIs')[0];
    if (ext) {
      const r = extractGmlRingCoords(ext, latFirst);
      if (r.length >= 3) rings.push(r);
    }
    const interiors = [
      ...Array.from(poly.getElementsByTagNameNS('*', 'interior')),
      ...Array.from(poly.getElementsByTagNameNS('*', 'innerBoundaryIs')),
    ];
    for (const inner of interiors) {
      const r = extractGmlRingCoords(inner, latFirst);
      if (r.length >= 3) rings.push(r);
    }
    if (rings.length > 0) {
      features.push({
        id: nextFeatureId(),
        name: `Poligon GML ${idx + 1}`,
        geometry: { type: 'Polygon', rings },
        properties: { source: 'GML', geometryType: 'Polygon' },
      });
    }
  });

  const lines = Array.from(doc.getElementsByTagNameNS('*', 'LineString'));
  lines.forEach((line, idx) => {
    const latFirst = isGmlLatFirst(line);
    const path = extractGmlRingCoords(line, latFirst);
    if (path.length >= 2) {
      features.push({
        id: nextFeatureId(),
        name: `Garis GML ${idx + 1}`,
        geometry: { type: 'LineString', path },
        properties: { source: 'GML', geometryType: 'LineString' },
      });
    }
  });

  const points = Array.from(doc.getElementsByTagNameNS('*', 'Point'));
  points.forEach((ptEl, idx) => {
    const latFirst = isGmlLatFirst(ptEl);
    const pts = extractGmlRingCoords(ptEl, latFirst);
    if (pts.length >= 1) {
      features.push({
        id: nextFeatureId(),
        name: `Titik GML ${idx + 1}`,
        geometry: { type: 'Point', coordinate: pts[0] },
        properties: { source: 'GML', geometryType: 'Point' },
      });
    }
  });

  const nameEl = doc.getElementsByTagNameNS('*', 'name')[0];
  return {
    name: nameEl?.textContent?.trim() || stripFileExtension(fileName),
    sourceFormat: 'GML',
    fileName,
    features,
    bounds: computeFeaturesBounds(features),
  };
}

// ============================================================================
// 6. WKT / EWKT Parser
// ============================================================================

function parseWktCoordinateSeq(seq: string): LatLngPoint[] {
  const pts: LatLngPoint[] = [];
  const pairs = seq.split(',');
  for (const pair of pairs) {
    const nums = pair
      .trim()
      .replace(/[()]/g, '')
      .split(/\s+/)
      .map(Number);
    if (nums.length >= 2 && isValidCoord(nums[1], nums[0])) {
      pts.push({ lat: nums[1], lng: nums[0] });
    }
  }
  return pts;
}

function splitTopLevelParens(content: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (ch === '(') {
      if (depth === 0) start = i + 1;
      depth++;
    } else if (ch === ')') {
      depth--;
      if (depth === 0 && start !== -1) {
        parts.push(content.slice(start, i));
        start = -1;
      }
    }
  }
  return parts;
}

function parseSingleWkt(
  rawWkt: string,
  baseName: string,
  out: GisFeature[],
  extraProps: Record<string, string | number | boolean | null> = {}
): void {
  const cleaned = rawWkt.trim().replace(/^SRID=\d+;/i, '').trim();
  if (!cleaned) return;

  const match = cleaned.match(
    /^(POINT|MULTIPOINT|LINESTRING|MULTILINESTRING|POLYGON|MULTIPOLYGON|GEOMETRYCOLLECTION)\s*(?:ZM|Z|M)?\s*\(([\s\S]*)\)$/i
  );
  if (!match) return;

  const type = match[1].toUpperCase();
  const inner = match[2].trim();

  if (type === 'POINT') {
    const pts = parseWktCoordinateSeq(inner);
    if (pts.length > 0) {
      out.push({
        id: nextFeatureId(),
        name: baseName,
        geometry: { type: 'Point', coordinate: pts[0] },
        properties: { ...extraProps, wktType: 'POINT' },
      });
    }
  } else if (type === 'MULTIPOINT') {
    const pts = parseWktCoordinateSeq(inner);
    pts.forEach((pt, idx) => {
      out.push({
        id: nextFeatureId(),
        name: `${baseName} #${idx + 1}`,
        geometry: { type: 'Point', coordinate: pt },
        properties: { ...extraProps, wktType: 'MULTIPOINT' },
      });
    });
  } else if (type === 'LINESTRING') {
    const path = parseWktCoordinateSeq(inner);
    if (path.length >= 2) {
      out.push({
        id: nextFeatureId(),
        name: baseName,
        geometry: { type: 'LineString', path },
        properties: { ...extraProps, wktType: 'LINESTRING' },
      });
    }
  } else if (type === 'MULTILINESTRING') {
    const groups = splitTopLevelParens(inner);
    groups.forEach((grp, idx) => {
      const path = parseWktCoordinateSeq(grp);
      if (path.length >= 2) {
        out.push({
          id: nextFeatureId(),
          name: `${baseName} #${idx + 1}`,
          geometry: { type: 'LineString', path },
          properties: { ...extraProps, wktType: 'MULTILINESTRING' },
        });
      }
    });
  } else if (type === 'POLYGON') {
    const ringStrs = splitTopLevelParens(inner);
    const rings = ringStrs
      .map(parseWktCoordinateSeq)
      .filter((r) => r.length >= 3);
    if (rings.length > 0) {
      out.push({
        id: nextFeatureId(),
        name: baseName,
        geometry: { type: 'Polygon', rings },
        properties: { ...extraProps, wktType: 'POLYGON' },
      });
    }
  } else if (type === 'MULTIPOLYGON') {
    const polyStrs = splitTopLevelParens(inner);
    polyStrs.forEach((polyStr, idx) => {
      const rings = splitTopLevelParens(polyStr)
        .map(parseWktCoordinateSeq)
        .filter((r) => r.length >= 3);
      if (rings.length > 0) {
        out.push({
          id: nextFeatureId(),
          name: `${baseName} #${idx + 1}`,
          geometry: { type: 'Polygon', rings },
          properties: { ...extraProps, wktType: 'MULTIPOLYGON' },
        });
      }
    });
  } else if (type === 'GEOMETRYCOLLECTION') {
    // Split top-level geometries inside GEOMETRYCOLLECTION
    const items: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < inner.length; i++) {
      if (inner[i] === '(') depth++;
      else if (inner[i] === ')') depth--;
      else if (inner[i] === ',' && depth === 0) {
        items.push(inner.slice(start, i));
        start = i + 1;
      }
    }
    items.push(inner.slice(start));
    items.forEach((sub, idx) =>
      parseSingleWkt(sub, `${baseName} #${idx + 1}`, out, extraProps)
    );
  }
}

function parseWktText(text: string, fileName: string): ParsedLayerDraft {
  const features: GisFeature[] = [];
  const baseName = stripFileExtension(fileName);
  const trimmed = text.trim();

  // First try parsing as a single multi-line WKT
  parseSingleWkt(trimmed, baseName, features);

  // If not a single WKT, try line-by-line
  if (features.length === 0) {
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    lines.forEach((line, idx) => {
      parseSingleWkt(line, `${baseName} #${idx + 1}`, features);
    });
  }

  return {
    name: baseName,
    sourceFormat: 'WKT',
    fileName,
    features,
    bounds: computeFeaturesBounds(features),
  };
}

// ============================================================================
// 7. ESRI Shapefile Binary Parser (.shp + optional .dbf)
// ============================================================================

function parseDbfRecords(
  dbfBytes: Uint8Array
): Array<Record<string, string | number | boolean | null>> {
  if (dbfBytes.byteLength < 33) return [];
  const view = new DataView(dbfBytes.buffer, dbfBytes.byteOffset, dbfBytes.byteLength);
  const recordCount = view.getUint32(4, true);
  const headerLen = view.getUint16(8, true);
  const recordLen = view.getUint16(10, true);

  const fields: Array<{ name: string; type: string; length: number }> = [];
  let fOff = 32;
  while (fOff + 32 <= headerLen && dbfBytes[fOff] !== 0x0d) {
    let rawName = '';
    for (let i = 0; i < 11; i++) {
      const code = dbfBytes[fOff + i];
      if (code === 0) break;
      rawName += String.fromCharCode(code);
    }
    const type = String.fromCharCode(dbfBytes[fOff + 11]);
    const length = dbfBytes[fOff + 16];
    fields.push({ name: rawName.trim(), type, length });
    fOff += 32;
  }

  const records: Array<Record<string, string | number | boolean | null>> = [];
  let rOff = headerLen;
  for (let i = 0; i < recordCount; i++) {
    if (rOff + recordLen > dbfBytes.byteLength) break;
    const deleted = dbfBytes[rOff] === 0x2a;
    let fieldPos = rOff + 1;
    const rec: Record<string, string | number | boolean | null> = {};
    for (const field of fields) {
      const slice = dbfBytes.subarray(fieldPos, fieldPos + field.length);
      const rawStr = utf8Decoder.decode(slice).trim();
      if (field.type === 'N' || field.type === 'F') {
        const num = Number(rawStr);
        rec[field.name] = rawStr === '' || Number.isNaN(num) ? null : num;
      } else if (field.type === 'L') {
        rec[field.name] = rawStr === 'T' || rawStr === 't' || rawStr === 'Y' || rawStr === 'y';
      } else {
        rec[field.name] = rawStr;
      }
      fieldPos += field.length;
    }
    if (!deleted) {
      records.push(rec);
    }
    rOff += recordLen;
  }
  return records;
}

function parseShapefileBinary(
  shpBytes: Uint8Array,
  dbfBytes: Uint8Array | null,
  fileName: string
): ParsedLayerDraft {
  if (shpBytes.byteLength < 100) {
    throw new Error('Berkas .shp terlalu kecil atau tidak valid.');
  }
  const view = new DataView(shpBytes.buffer, shpBytes.byteOffset, shpBytes.byteLength);
  const fileCode = view.getInt32(0, false);
  if (fileCode !== 9994) {
    throw new Error('Header ESRI Shapefile tidak valid (kode file bukan 9994).');
  }

  const dbfRecords = dbfBytes ? parseDbfRecords(dbfBytes) : [];
  const features: GisFeature[] = [];
  const baseName = stripFileExtension(fileName);

  let offset = 100;
  let recIdx = 0;

  while (offset + 8 <= shpBytes.byteLength) {
    const contentWords = view.getInt32(offset + 4, false);
    const contentBytes = contentWords * 2;
    offset += 8;
    if (contentBytes <= 0 || offset + contentBytes > shpBytes.byteLength) break;

    const shapeType = view.getInt32(offset, true);
    const props = dbfRecords[recIdx] ?? { record: recIdx + 1 };
    const featName = pickFeatureName(props, `${baseName} #${recIdx + 1}`);

    // Point / PointZ / PointM
    if (shapeType === 1 || shapeType === 11 || shapeType === 21) {
      const lng = view.getFloat64(offset + 4, true);
      const lat = view.getFloat64(offset + 12, true);
      if (isValidCoord(lat, lng)) {
        features.push({
          id: nextFeatureId(),
          name: featName,
          geometry: { type: 'Point', coordinate: { lat, lng } },
          properties: props,
        });
      }
    }
    // MultiPoint / MultiPointZ / MultiPointM
    else if (shapeType === 8 || shapeType === 18 || shapeType === 28) {
      const numPts = view.getInt32(offset + 36, true);
      let pOff = offset + 40;
      for (let i = 0; i < numPts; i++) {
        const lng = view.getFloat64(pOff, true);
        const lat = view.getFloat64(pOff + 8, true);
        if (isValidCoord(lat, lng)) {
          features.push({
            id: nextFeatureId(),
            name: `${featName} #${i + 1}`,
            geometry: { type: 'Point', coordinate: { lat, lng } },
            properties: props,
          });
        }
        pOff += 16;
      }
    }
    // PolyLine (3/13/23) or Polygon (5/15/25)
    else if (
      shapeType === 3 ||
      shapeType === 13 ||
      shapeType === 23 ||
      shapeType === 5 ||
      shapeType === 15 ||
      shapeType === 25
    ) {
      const isPolygon = shapeType === 5 || shapeType === 15 || shapeType === 25;
      const numParts = view.getInt32(offset + 36, true);
      const numPoints = view.getInt32(offset + 40, true);
      const parts: number[] = [];
      for (let i = 0; i < numParts; i++) {
        parts.push(view.getInt32(offset + 44 + i * 4, true));
      }
      const pointsStart = offset + 44 + numParts * 4;
      const allPts: LatLngPoint[] = [];
      for (let i = 0; i < numPoints; i++) {
        const lng = view.getFloat64(pointsStart + i * 16, true);
        const lat = view.getFloat64(pointsStart + i * 16 + 8, true);
        allPts.push({ lat, lng });
      }

      const partSlices: LatLngPoint[][] = [];
      for (let p = 0; p < numParts; p++) {
        const start = parts[p];
        const end = p + 1 < numParts ? parts[p + 1] : numPoints;
        const slice = allPts
          .slice(start, end)
          .filter((pt) => isValidCoord(pt.lat, pt.lng));
        if (slice.length > 0) partSlices.push(slice);
      }

      if (isPolygon) {
        const validRings = partSlices.filter((r) => r.length >= 3);
        if (validRings.length > 0) {
          features.push({
            id: nextFeatureId(),
            name: featName,
            geometry: { type: 'Polygon', rings: validRings },
            properties: props,
          });
        }
      } else {
        partSlices.forEach((path, pIdx) => {
          if (path.length >= 2) {
            features.push({
              id: nextFeatureId(),
              name: partSlices.length > 1 ? `${featName} #${pIdx + 1}` : featName,
              geometry: { type: 'LineString', path },
              properties: props,
            });
          }
        });
      }
    }

    offset += contentBytes;
    recIdx += 1;
  }

  return {
    name: baseName,
    sourceFormat: 'Shapefile',
    fileName,
    features,
    bounds: computeFeaturesBounds(features),
  };
}

// ============================================================================
// 8. AutoCAD DXF Parser (ASCII)
// ============================================================================

function parseDxfText(text: string, fileName: string): ParsedLayerDraft {
  const rawLines = text.split(/\r?\n/);
  const pairs: Array<{ code: number; value: string }> = [];
  for (let i = 0; i + 1 < rawLines.length; i += 2) {
    const code = Number(rawLines[i].trim());
    const value = rawLines[i + 1].trim();
    if (Number.isFinite(code)) {
      pairs.push({ code, value });
    }
  }

  const features: GisFeature[] = [];
  let inEntities = false;

  for (let i = 0; i < pairs.length; i++) {
    const { code, value } = pairs[i];
    if (code === 0 && value === 'SECTION') {
      if (pairs[i + 1]?.code === 2 && pairs[i + 1]?.value === 'ENTITIES') {
        inEntities = true;
        i++;
        continue;
      }
    }
    if (code === 0 && value === 'ENDSEC' && inEntities) {
      inEntities = false;
      continue;
    }
    if (!inEntities || code !== 0) continue;

    if (value === 'POINT') {
      let layer = '0';
      let x = NaN;
      let y = NaN;
      while (i + 1 < pairs.length && pairs[i + 1].code !== 0) {
        i++;
        if (pairs[i].code === 8) layer = pairs[i].value;
        else if (pairs[i].code === 10) x = Number(pairs[i].value);
        else if (pairs[i].code === 20) y = Number(pairs[i].value);
      }
      if (isValidCoord(y, x)) {
        features.push({
          id: nextFeatureId(),
          name: `Titik DXF (${layer})`,
          geometry: { type: 'Point', coordinate: { lat: y, lng: x } },
          properties: { dxfLayer: layer, entity: 'POINT' },
        });
      }
    } else if (value === 'LINE') {
      let layer = '0';
      let x1 = NaN,
        y1 = NaN,
        x2 = NaN,
        y2 = NaN;
      while (i + 1 < pairs.length && pairs[i + 1].code !== 0) {
        i++;
        if (pairs[i].code === 8) layer = pairs[i].value;
        else if (pairs[i].code === 10) x1 = Number(pairs[i].value);
        else if (pairs[i].code === 20) y1 = Number(pairs[i].value);
        else if (pairs[i].code === 11) x2 = Number(pairs[i].value);
        else if (pairs[i].code === 21) y2 = Number(pairs[i].value);
      }
      if (isValidCoord(y1, x1) && isValidCoord(y2, x2)) {
        features.push({
          id: nextFeatureId(),
          name: `Garis DXF (${layer})`,
          geometry: {
            type: 'LineString',
            path: [
              { lat: y1, lng: x1 },
              { lat: y2, lng: x2 },
            ],
          },
          properties: { dxfLayer: layer, entity: 'LINE' },
        });
      }
    } else if (value === 'LWPOLYLINE') {
      let layer = '0';
      let flags = 0;
      const pts: LatLngPoint[] = [];
      let pendingX: number | null = null;
      while (i + 1 < pairs.length && pairs[i + 1].code !== 0) {
        i++;
        if (pairs[i].code === 8) layer = pairs[i].value;
        else if (pairs[i].code === 70) flags = Number(pairs[i].value) || 0;
        else if (pairs[i].code === 10) pendingX = Number(pairs[i].value);
        else if (pairs[i].code === 20 && pendingX !== null) {
          const y = Number(pairs[i].value);
          if (isValidCoord(y, pendingX)) pts.push({ lat: y, lng: pendingX });
          pendingX = null;
        }
      }
      const isClosed = (flags & 1) === 1;
      if (isClosed && pts.length >= 3) {
        features.push({
          id: nextFeatureId(),
          name: `Poligon DXF (${layer})`,
          geometry: { type: 'Polygon', rings: [pts] },
          properties: { dxfLayer: layer, entity: 'LWPOLYLINE' },
        });
      } else if (pts.length >= 2) {
        features.push({
          id: nextFeatureId(),
          name: `Polyline DXF (${layer})`,
          geometry: { type: 'LineString', path: pts },
          properties: { dxfLayer: layer, entity: 'LWPOLYLINE' },
        });
      }
    } else if (value === 'POLYLINE') {
      let layer = '0';
      let flags = 0;
      const pts: LatLngPoint[] = [];
      while (i + 1 < pairs.length && pairs[i + 1].code !== 0) {
        i++;
        if (pairs[i].code === 8) layer = pairs[i].value;
        else if (pairs[i].code === 70) flags = Number(pairs[i].value) || 0;
      }
      while (i + 1 < pairs.length) {
        if (pairs[i + 1].code === 0 && pairs[i + 1].value === 'VERTEX') {
          i++;
          let vx = NaN;
          let vy = NaN;
          while (i + 1 < pairs.length && pairs[i + 1].code !== 0) {
            i++;
            if (pairs[i].code === 10) vx = Number(pairs[i].value);
            else if (pairs[i].code === 20) vy = Number(pairs[i].value);
          }
          if (isValidCoord(vy, vx)) pts.push({ lat: vy, lng: vx });
        } else if (pairs[i + 1].code === 0 && pairs[i + 1].value === 'SEQEND') {
          i++;
          break;
        } else {
          break;
        }
      }
      const isClosed = (flags & 1) === 1;
      if (isClosed && pts.length >= 3) {
        features.push({
          id: nextFeatureId(),
          name: `Poligon DXF (${layer})`,
          geometry: { type: 'Polygon', rings: [pts] },
          properties: { dxfLayer: layer, entity: 'POLYLINE' },
        });
      } else if (pts.length >= 2) {
        features.push({
          id: nextFeatureId(),
          name: `Polyline DXF (${layer})`,
          geometry: { type: 'LineString', path: pts },
          properties: { dxfLayer: layer, entity: 'POLYLINE' },
        });
      }
    }
  }

  return {
    name: stripFileExtension(fileName),
    sourceFormat: 'DXF',
    fileName,
    features,
    bounds: computeFeaturesBounds(features),
  };
}

// ============================================================================
// 9. CSV / TSV Coordinate & WKT Parser
// ============================================================================

function parseCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

function parseCsvText(text: string, fileName: string): ParsedLayerDraft {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/)[0] ?? '';
  const delimiter =
    firstLine.includes('\t')
      ? '\t'
      : firstLine.split(';').length > firstLine.split(',').length
        ? ';'
        : ',';

  const rows = parseCsvRows(text, delimiter);
  if (rows.length < 2) {
    throw new Error('Berkas CSV kosong atau tidak memiliki baris data.');
  }

  const headers = rows[0].map((h) => h.trim());
  const lowerHeaders = headers.map((h) => h.toLowerCase());

  const findCol = (names: string[]) =>
    lowerHeaders.findIndex((h) => names.includes(h));

  const latCol = findCol(['lat', 'latitude', 'y', 'lintang', 'y_coord']);
  const lngCol = findCol(['lng', 'lon', 'long', 'longitude', 'x', 'bujur', 'x_coord']);
  const wktCol = findCol(['wkt', 'geometry', 'geom', 'the_geom', 'wkt_geom', 'wkt_point']);
  const modeCol = findCol(['mode']);

  const features: GisFeature[] = [];
  const sequentialPts: LatLngPoint[] = [];
  let detectedMode: string | null = null;

  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    const props: Record<string, string | number | boolean | null> = {};
    headers.forEach((h, cIdx) => {
      const val = cells[cIdx] ?? '';
      const num = Number(val);
      props[h] = val !== '' && !Number.isNaN(num) && /^-?\d+(\.\d+)?$/.test(val) ? num : val;
    });

    if (modeCol >= 0 && cells[modeCol]) {
      detectedMode = cells[modeCol].toLowerCase();
    }

    const rowName = pickFeatureName(props, `Titik ${r}`);

    if (latCol >= 0 && lngCol >= 0) {
      const lat = Number(cells[latCol]);
      const lng = Number(cells[lngCol]);
      if (isValidCoord(lat, lng)) {
        const pt = { lat, lng };
        sequentialPts.push(pt);
        features.push({
          id: nextFeatureId(),
          name: rowName,
          geometry: { type: 'Point', coordinate: pt },
          properties: props,
        });
        continue;
      }
    }

    if (wktCol >= 0 && cells[wktCol]) {
      parseSingleWkt(cells[wktCol], rowName, features, props);
    }
  }

  // If CSV came from a measurement export (mode=area or distance), prepend the reconstructed polygon/line
  if (detectedMode === 'area' && sequentialPts.length >= 3) {
    features.unshift({
      id: nextFeatureId(),
      name: stripFileExtension(fileName),
      geometry: { type: 'Polygon', rings: [sequentialPts] },
      properties: { mode: 'area', pointCount: sequentialPts.length },
    });
  } else if (detectedMode === 'distance' && sequentialPts.length >= 2) {
    features.unshift({
      id: nextFeatureId(),
      name: stripFileExtension(fileName),
      geometry: { type: 'LineString', path: sequentialPts },
      properties: { mode: 'distance', pointCount: sequentialPts.length },
    });
  }

  return {
    name: stripFileExtension(fileName),
    sourceFormat: 'CSV',
    fileName,
    features,
    bounds: computeFeaturesBounds(features),
  };
}

// ============================================================================
// Master File Importer (auto-detects all GIS formats + ZIP bundles)
// ============================================================================

export async function importGisFile(file: File): Promise<ParsedLayerDraft[]> {
  const lower = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();

  // 1. KMZ Archive
  if (lower.endsWith('.kmz')) {
    const entries = await extractZipEntries(buffer);
    const kmlEntries = entries.filter((e) => e.filename.toLowerCase().endsWith('.kml'));
    if (kmlEntries.length === 0) {
      throw new Error(`Tidak ditemukan berkas .kml di dalam ${file.name}.`);
    }
    const drafts: ParsedLayerDraft[] = [];
    for (const kml of kmlEntries) {
      const draft = parseKmlText(utf8Decoder.decode(kml.data), file.name, 'KMZ');
      if (draft.features.length > 0) drafts.push(draft);
    }
    return drafts;
  }

  // 2. ZIP Archive (Shapefile .zip or multi-GIS bundle)
  if (lower.endsWith('.zip')) {
    const entries = await extractZipEntries(buffer);
    const shpEntries = entries.filter((e) => e.filename.toLowerCase().endsWith('.shp'));
    const drafts: ParsedLayerDraft[] = [];

    if (shpEntries.length > 0) {
      for (const shp of shpEntries) {
        const baseLower = shp.filename.toLowerCase().replace(/\.shp$/, '');
        const matchingDbf = entries.find(
          (e) => e.filename.toLowerCase() === `${baseLower}.dbf`
        );
        const leafName = shp.filename.split('/').pop() || file.name;
        const draft = parseShapefileBinary(
          shp.data,
          matchingDbf?.data ?? null,
          leafName
        );
        if (draft.features.length > 0) drafts.push(draft);
      }
      if (drafts.length > 0) return drafts;
    }

    // Fallback: inspect other GIS files inside the ZIP (e.g. GeoJSON, KML, GPX, WKT, GML, DXF, CSV)
    const priorityExts = ['.geojson', '.kml', '.gpx', '.topojson', '.gml', '.wkt', '.dxf', '.csv'];
    for (const ext of priorityExts) {
      const matched = entries.find((e) => e.filename.toLowerCase().endsWith(ext));
      if (matched) {
        const leafName = matched.filename.split('/').pop() || file.name;
        const copy = new Uint8Array(matched.data.byteLength);
        copy.set(matched.data);
        const syntheticFile = new File([copy], leafName);
        return importGisFile(syntheticFile);
      }
    }

    throw new Error(
      `Tidak ditemukan berkas GIS yang dikenali (.shp, .geojson, .kml, dll.) di dalam ${file.name}.`
    );
  }

  // 3. Standalone binary ESRI .shp
  if (lower.endsWith('.shp')) {
    const draft = parseShapefileBinary(new Uint8Array(buffer), null, file.name);
    return draft.features.length > 0 ? [draft] : [];
  }

  // Text-based GIS formats
  const text = utf8Decoder.decode(buffer);

  if (lower.endsWith('.topojson')) {
    return [parseTopoJsonObject(JSON.parse(text), file.name)];
  }

  if (lower.endsWith('.geojson') || lower.endsWith('.json')) {
    const parsed = JSON.parse(text) as { type?: string };
    if (parsed.type === 'Topology') {
      return [parseTopoJsonObject(parsed, file.name)];
    }
    return [parseGeoJsonObject(parsed, file.name)];
  }

  if (lower.endsWith('.kml')) {
    return [parseKmlText(text, file.name, 'KML')];
  }

  if (lower.endsWith('.gpx')) {
    return [parseGpxText(text, file.name)];
  }

  if (lower.endsWith('.gml')) {
    return [parseGmlText(text, file.name)];
  }

  if (lower.endsWith('.xml')) {
    if (text.includes('<kml')) return [parseKmlText(text, file.name, 'KML')];
    if (text.includes('<gpx')) return [parseGpxText(text, file.name)];
    return [parseGmlText(text, file.name)];
  }

  if (lower.endsWith('.wkt') || lower.endsWith('.txt')) {
    return [parseWktText(text, file.name)];
  }

  if (lower.endsWith('.dxf')) {
    return [parseDxfText(text, file.name)];
  }

  if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
    return [parseCsvText(text, file.name)];
  }

  // Content-based fallback sniffing
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as { type?: string };
    if (parsed.type === 'Topology') {
      return [parseTopoJsonObject(parsed, file.name)];
    }
    return [parseGeoJsonObject(parsed, file.name)];
  }
  if (trimmed.startsWith('<')) {
    if (trimmed.includes('<kml')) return [parseKmlText(trimmed, file.name, 'KML')];
    if (trimmed.includes('<gpx')) return [parseGpxText(trimmed, file.name)];
    return [parseGmlText(trimmed, file.name)];
  }
  if (/^(SRID=\d+;)?\s*(MULTI)?(POINT|LINESTRING|POLYGON|GEOMETRYCOLLECTION)/i.test(trimmed)) {
    return [parseWktText(trimmed, file.name)];
  }

  throw new Error(`Format berkas "${file.name}" tidak dikenali sebagai format GIS.`);
}

export function buildSampleGisLayer(center: LatLngPoint, colorIndex: number): GisLayer {
  const dLat = 0.0055;
  const dLng = 0.0068;
  const polygonRing: LatLngPoint[] = [
    { lat: center.lat + dLat * 0.6, lng: center.lng - dLng * 0.7 },
    { lat: center.lat + dLat * 0.65, lng: center.lng + dLng * 0.45 },
    { lat: center.lat - dLat * 0.35, lng: center.lng + dLng * 0.65 },
    { lat: center.lat - dLat * 0.55, lng: center.lng - dLng * 0.45 },
    { lat: center.lat + dLat * 0.6, lng: center.lng - dLng * 0.7 },
  ];
  const corridor: LatLngPoint[] = [
    { lat: center.lat - dLat * 0.85, lng: center.lng - dLng * 0.9 },
    { lat: center.lat - dLat * 0.1, lng: center.lng - dLng * 0.1 },
    { lat: center.lat + dLat * 0.85, lng: center.lng + dLng * 0.9 },
  ];

  const features: GisFeature[] = [
    {
      id: nextFeatureId(),
      name: 'Zona Kawasan Contoh',
      geometry: { type: 'Polygon', rings: [polygonRing] },
      properties: {
        kategori: 'Kawasan Terpadu',
        status: 'Aktif',
        crs: 'EPSG:4326',
      },
    },
    {
      id: nextFeatureId(),
      name: 'Koridor Akses Utama',
      geometry: { type: 'LineString', path: corridor },
      properties: {
        kategori: 'Jalur Survey',
        panjang_estimasi: '2,1 km',
      },
    },
    {
      id: nextFeatureId(),
      name: 'Titik Patok Pusat',
      geometry: { type: 'Point', coordinate: { lat: center.lat, lng: center.lng } },
      properties: {
        kode: 'BM-01',
        latitude: Number(center.lat.toFixed(6)),
        longitude: Number(center.lng.toFixed(6)),
      },
    },
  ];

  return createGisLayerFromDraft(
    {
      name: 'Contoh Layer GIS',
      sourceFormat: 'GeoJSON',
      fileName: 'contoh-layer.geojson',
      features,
      bounds: computeFeaturesBounds(features),
    },
    colorIndex
  );
}

export function extractPrimaryPointsForMeasure(
  layer: GisLayer
): { mode: 'distance' | 'area'; points: LatLngPoint[] } | null {
  const poly = layer.features.find((f) => f.geometry.type === 'Polygon');
  if (poly && poly.geometry.type === 'Polygon') {
    const outer = [...poly.geometry.rings[0]];
    if (outer.length > 3) {
      const first = outer[0];
      const last = outer[outer.length - 1];
      if (Math.abs(first.lat - last.lat) < 1e-7 && Math.abs(first.lng - last.lng) < 1e-7) {
        outer.pop();
      }
    }
    return { mode: 'area', points: outer };
  }

  const line = layer.features.find((f) => f.geometry.type === 'LineString');
  if (line && line.geometry.type === 'LineString') {
    return { mode: 'distance', points: line.geometry.path };
  }

  const pts = layer.features
    .filter((f): f is GisFeature & { geometry: { type: 'Point'; coordinate: LatLngPoint } } => f.geometry.type === 'Point')
    .map((f) => f.geometry.coordinate);
  if (pts.length >= 2) {
    return { mode: 'distance', points: pts };
  }

  return null;
}

export function summarizeLayerGeometries(layer: GisLayer): string {
  let pts = 0;
  let lines = 0;
  let polys = 0;
  for (const f of layer.features) {
    if (f.geometry.type === 'Point') pts++;
    else if (f.geometry.type === 'LineString') lines++;
    else if (f.geometry.type === 'Polygon') polys++;
  }
  const parts: string[] = [];
  if (polys > 0) parts.push(`${polys} poligon`);
  if (lines > 0) parts.push(`${lines} garis`);
  if (pts > 0) parts.push(`${pts} titik`);
  return parts.join(', ') || 'Kosong';
}

export function computeBoundsCenterAndRange(bounds: GisBounds): {
  center: LatLngPoint;
  range: number;
} {
  const center: LatLngPoint = {
    lat: (bounds.south + bounds.north) / 2,
    lng: (bounds.west + bounds.east) / 2,
  };
  const dLatMeters = Math.abs(bounds.north - bounds.south) * 111_320;
  const dLngMeters =
    Math.abs(bounds.east - bounds.west) *
    111_320 *
    Math.cos((center.lat * Math.PI) / 180);
  const span = Math.hypot(dLatMeters, dLngMeters);
  const range = Math.max(450, Math.min(40000, Math.round(span * 1.9)));
  return { center, range };
}

export type GisGeometrySummary = GisGeometry['type'];
