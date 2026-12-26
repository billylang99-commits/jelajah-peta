import {
  GisFeature,
  GisLayer,
  MeasureMetrics,
  MeasureMode,
  MeasurePoint,
} from '../types/maps';

export type GisFormatId =
  | 'geojson'
  | 'kml'
  | 'kmz'
  | 'shapefile'
  | 'gpx'
  | 'wkt'
  | 'gml'
  | 'topojson'
  | 'dxf'
  | 'csv';

export interface GisFormatMeta {
  id: GisFormatId;
  label: string;
  ext: string;
  hint: string;
  isBinary: boolean;
}

export const GIS_FORMATS: GisFormatMeta[] = [
  {
    id: 'geojson',
    label: 'GeoJSON',
    ext: '.geojson',
    hint: 'Web GIS, QGIS, Mapbox',
    isBinary: false,
  },
  {
    id: 'kml',
    label: 'KML',
    ext: '.kml',
    hint: 'Google Earth, QGIS',
    isBinary: false,
  },
  {
    id: 'kmz',
    label: 'KMZ',
    ext: '.kmz',
    hint: 'Google Earth terkompresi',
    isBinary: true,
  },
  {
    id: 'shapefile',
    label: 'Shapefile',
    ext: '.zip',
    hint: 'ArcGIS, QGIS (.shp/.dbf/.prj)',
    isBinary: true,
  },
  {
    id: 'gpx',
    label: 'GPX',
    ext: '.gpx',
    hint: 'GPS Handheld & Navigasi',
    isBinary: false,
  },
  {
    id: 'wkt',
    label: 'WKT',
    ext: '.wkt',
    hint: 'PostGIS, SQL Spasial',
    isBinary: false,
  },
  {
    id: 'gml',
    label: 'GML',
    ext: '.gml',
    hint: 'Standar OGC XML 3.2',
    isBinary: false,
  },
  {
    id: 'topojson',
    label: 'TopoJSON',
    ext: '.topojson',
    hint: 'Topologi vektor ringkas',
    isBinary: false,
  },
  {
    id: 'dxf',
    label: 'DXF',
    ext: '.dxf',
    hint: 'AutoCAD, Civil 3D',
    isBinary: false,
  },
  {
    id: 'csv',
    label: 'CSV',
    ext: '.csv',
    hint: 'Excel, QGIS Delimited Text',
    isBinary: false,
  },
];

export interface GisExportPayload {
  name: string;
  mode: MeasureMode;
  points: MeasurePoint[];
  metrics: MeasureMetrics;
  exportedAt?: Date;
}

export interface GeneratedGisFile {
  filename: string;
  mimeType: string;
  data: Uint8Array<ArrayBuffer>;
  textContent?: string;
}

const WGS84_PRJ_WKT =
  'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';

const textEncoder = new TextEncoder();

function encodeUtf8(str: string): Uint8Array<ArrayBuffer> {
  const encoded = textEncoder.encode(str);
  const buffer = new ArrayBuffer(encoded.byteLength);
  const out = new Uint8Array(buffer);
  out.set(encoded);
  return out;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCsvField(val: string | number): string {
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function sanitizeBaseFilename(name: string, fallback: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\-_\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || fallback;
}

export function buildDefaultLayerName(mode: MeasureMode, date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return mode === 'area' ? `ukur-luas-${stamp}` : `ukur-jarak-${stamp}`;
}

function isAreaGeometry(mode: MeasureMode, points: MeasurePoint[]): boolean {
  return mode === 'area' && points.length >= 3;
}

/**
 * Signed area test for ring winding order in (x=lng, y=lat).
 * Returns > 0 for clockwise, < 0 for counter-clockwise.
 */
function signedRingOrientation(ring: Array<[number, number]>): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    sum += (x2 - x1) * (y2 + y1);
  }
  return sum;
}

function buildClosedRingLngLat(
  points: MeasurePoint[],
  winding: 'ccw' | 'cw'
): Array<[number, number]> {
  const ring: Array<[number, number]> = points.map((p) => [p.lng, p.lat]);
  if (ring.length > 0) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push([first[0], first[1]]);
    }
  }
  const orient = signedRingOrientation(ring);
  if (winding === 'ccw' && orient > 0) {
    ring.reverse();
  } else if (winding === 'cw' && orient < 0) {
    ring.reverse();
  }
  return ring;
}

function roundCoord(n: number): number {
  return Number(n.toFixed(7));
}

// ============================================================================
// Pure TypeScript Standard ZIP Builder (PKZIP Store, CRC32)
// ============================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntryInput {
  filename: string;
  data: Uint8Array;
}

function createZipArchive(entries: ZipEntryInput[], date = new Date()): Uint8Array<ArrayBuffer> {
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, date.getFullYear()) - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);

  const prepared = entries.map((entry) => {
    const nameBytes = encodeUtf8(entry.filename);
    const crc = computeCrc32(entry.data);
    return {
      nameBytes,
      data: entry.data,
      crc,
      localHeaderOffset: 0,
    };
  });

  let localTotal = 0;
  let cdTotal = 0;
  for (const item of prepared) {
    item.localHeaderOffset = localTotal;
    localTotal += 30 + item.nameBytes.length + item.data.length;
    cdTotal += 46 + item.nameBytes.length;
  }

  const totalSize = localTotal + cdTotal + 22;
  const buffer = new ArrayBuffer(totalSize);
  const out = new Uint8Array(buffer);
  const view = new DataView(buffer);

  let offset = 0;

  // Local File Headers + Payloads
  for (const item of prepared) {
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(offset + 8, 0, true); // Store (no compression)
    view.setUint16(offset + 10, dosTime, true);
    view.setUint16(offset + 12, dosDate, true);
    view.setUint32(offset + 14, item.crc, true);
    view.setUint32(offset + 18, item.data.length, true);
    view.setUint32(offset + 22, item.data.length, true);
    view.setUint16(offset + 26, item.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true);
    offset += 30;

    out.set(item.nameBytes, offset);
    offset += item.nameBytes.length;

    out.set(item.data, offset);
    offset += item.data.length;
  }

  const cdOffset = offset;

  // Central Directory Headers
  for (const item of prepared) {
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 20, true);
    view.setUint16(offset + 8, 0x0800, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, dosTime, true);
    view.setUint16(offset + 14, dosDate, true);
    view.setUint32(offset + 16, item.crc, true);
    view.setUint32(offset + 20, item.data.length, true);
    view.setUint32(offset + 24, item.data.length, true);
    view.setUint16(offset + 28, item.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true);
    view.setUint16(offset + 32, 0, true);
    view.setUint16(offset + 34, 0, true);
    view.setUint16(offset + 36, 0, true);
    view.setUint32(offset + 38, 0, true);
    view.setUint32(offset + 42, item.localHeaderOffset, true);
    offset += 46;

    out.set(item.nameBytes, offset);
    offset += item.nameBytes.length;
  }

  // End of Central Directory Record
  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, cdTotal, true);
  view.setUint32(offset + 16, cdOffset, true);
  view.setUint16(offset + 20, 0, true);

  return out;
}

// ============================================================================
// 1. GeoJSON (RFC 7946)
// ============================================================================

function buildGeoJsonText(payload: GisExportPayload): string {
  const { name, mode, points, metrics } = payload;
  const iso = (payload.exportedAt ?? new Date()).toISOString();
  const areaMode = isAreaGeometry(mode, points);

  const primaryGeometry =
    points.length === 1
      ? {
          type: 'Point',
          coordinates: [roundCoord(points[0].lng), roundCoord(points[0].lat)],
        }
      : areaMode
        ? {
            type: 'Polygon',
            coordinates: [
              buildClosedRingLngLat(points, 'ccw').map(([lng, lat]) => [
                roundCoord(lng),
                roundCoord(lat),
              ]),
            ],
          }
        : {
            type: 'LineString',
            coordinates: points.map((p) => [roundCoord(p.lng), roundCoord(p.lat)]),
          };

  const primaryFeature = {
    type: 'Feature',
    properties: {
      name,
      mode,
      crs: 'EPSG:4326',
      pointCount: points.length,
      totalDistanceMeters: Number(metrics.totalDistanceMeters.toFixed(2)),
      perimeterMeters: Number(metrics.perimeterMeters.toFixed(2)),
      areaSquareMeters: areaMode ? Number(metrics.areaSquareMeters.toFixed(2)) : 0,
      areaHectares: areaMode ? Number((metrics.areaSquareMeters / 10000).toFixed(4)) : 0,
      createdAt: iso,
    },
    geometry: primaryGeometry,
  };

  let cumulativeMeters = 0;
  const vertexFeatures = points.map((pt, idx) => {
    const segMeters = metrics.segmentDistancesMeters[idx] ?? 0;
    const feature = {
      type: 'Feature',
      properties: {
        name: `Titik ${idx + 1}`,
        vertexIndex: idx + 1,
        latitude: roundCoord(pt.lat),
        longitude: roundCoord(pt.lng),
        segmentToNextMeters: Number(segMeters.toFixed(2)),
        cumulativeDistanceMeters: Number(cumulativeMeters.toFixed(2)),
      },
      geometry: {
        type: 'Point',
        coordinates: [roundCoord(pt.lng), roundCoord(pt.lat)],
      },
    };
    cumulativeMeters += segMeters;
    return feature;
  });

  const collection = {
    type: 'FeatureCollection',
    name,
    features: points.length > 1 ? [primaryFeature, ...vertexFeatures] : [primaryFeature],
  };

  return JSON.stringify(collection, null, 2);
}

// ============================================================================
// 2. KML (OGC KML 2.2) & 3. KMZ (ZIP with doc.kml)
// ============================================================================

function buildKmlText(payload: GisExportPayload): string {
  const { name, mode, points, metrics } = payload;
  const areaMode = isAreaGeometry(mode, points);
  const safeName = escapeXml(name);
  const areaHa = (metrics.areaSquareMeters / 10000).toFixed(4);

  const coordTuple = (p: MeasurePoint) => `${roundCoord(p.lng)},${roundCoord(p.lat)},0`;

  let primaryGeomXml = '';
  if (points.length === 1) {
    primaryGeomXml = `<Point><coordinates>${coordTuple(points[0])}</coordinates></Point>`;
  } else if (areaMode) {
    const closedCoords = [...points, points[0]].map(coordTuple).join(' ');
    primaryGeomXml = [
      '      <Polygon>',
      '        <tessellate>1</tessellate>',
      '        <outerBoundaryIs>',
      '          <LinearRing>',
      `            <coordinates>${closedCoords}</coordinates>`,
      '          </LinearRing>',
      '        </outerBoundaryIs>',
      '      </Polygon>',
    ].join('\n');
  } else {
    const lineCoords = points.map(coordTuple).join(' ');
    primaryGeomXml = [
      '      <LineString>',
      '        <tessellate>1</tessellate>',
      `        <coordinates>${lineCoords}</coordinates>`,
      '      </LineString>',
    ].join('\n');
  }

  const vertexPlacemarks = points
    .map((pt, idx) => {
      const seg = metrics.segmentDistancesMeters[idx];
      const desc =
        typeof seg === 'number' && seg > 0
          ? `Koordinat: ${pt.lat.toFixed(6)}, ${pt.lng.toFixed(6)} | Segmen berikutnya: ${seg.toFixed(2)} m`
          : `Koordinat: ${pt.lat.toFixed(6)}, ${pt.lng.toFixed(6)}`;
      return [
        '      <Placemark>',
        `        <name>Titik ${idx + 1}</name>`,
        `        <description>${escapeXml(desc)}</description>`,
        `        <Point><coordinates>${coordTuple(pt)}</coordinates></Point>`,
        '      </Placemark>',
      ].join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '  <Document>',
    `    <name>${safeName}</name>`,
    '    <Style id="measureStyle">',
    '      <LineStyle>',
    '        <color>ff6e760f</color>',
    '        <width>3</width>',
    '      </LineStyle>',
    '      <PolyStyle>',
    '        <color>4da6b814</color>',
    '      </PolyStyle>',
    '    </Style>',
    '    <Placemark>',
    `      <name>${safeName}</name>`,
    '      <styleUrl>#measureStyle</styleUrl>',
    '      <ExtendedData>',
    `        <Data name="mode"><value>${escapeXml(mode)}</value></Data>`,
    `        <Data name="pointCount"><value>${points.length}</value></Data>`,
    `        <Data name="totalDistanceMeters"><value>${metrics.totalDistanceMeters.toFixed(2)}</value></Data>`,
    `        <Data name="perimeterMeters"><value>${metrics.perimeterMeters.toFixed(2)}</value></Data>`,
    `        <Data name="areaSquareMeters"><value>${areaMode ? metrics.areaSquareMeters.toFixed(2) : '0.00'}</value></Data>`,
    `        <Data name="areaHectares"><value>${areaMode ? areaHa : '0.0000'}</value></Data>`,
    '      </ExtendedData>',
    primaryGeomXml,
    '    </Placemark>',
    '    <Folder>',
    '      <name>Titik Koordinat</name>',
    vertexPlacemarks,
    '    </Folder>',
    '  </Document>',
    '</kml>',
  ].join('\n');
}

// ============================================================================
// 4. ESRI Shapefile (.shp, .shx, .dbf, .prj, .cpg)
// ============================================================================

interface ShapefileBundleFiles {
  shp: Uint8Array<ArrayBuffer>;
  shx: Uint8Array<ArrayBuffer>;
  dbf: Uint8Array<ArrayBuffer>;
  prj: Uint8Array<ArrayBuffer>;
  cpg: Uint8Array<ArrayBuffer>;
}

function writeAsciiPadded(
  target: Uint8Array,
  offset: number,
  length: number,
  text: string,
  align: 'left' | 'right'
): void {
  // Strip non-ASCII for strict dBASE III compatibility
  const ascii = text.replace(/[^\x20-\x7e]/g, ' ').slice(0, length);
  const padded = align === 'right' ? ascii.padStart(length, ' ') : ascii.padEnd(length, ' ');
  for (let i = 0; i < length; i++) {
    target[offset + i] = padded.charCodeAt(i);
  }
}

function buildShapefileParts(payload: GisExportPayload): ShapefileBundleFiles {
  const { name, mode, points, metrics } = payload;
  const now = payload.exportedAt ?? new Date();
  const areaMode = isAreaGeometry(mode, points);

  const shapeType = points.length === 1 ? 1 : areaMode ? 5 : 3;
  const coords: Array<[number, number]> =
    shapeType === 5
      ? buildClosedRingLngLat(points, 'cw')
      : points.map((p) => [p.lng, p.lat]);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of coords) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  // Record content length in bytes
  const contentBytes =
    shapeType === 1
      ? 20 // 4 (type) + 8 (x) + 8 (y)
      : 48 + coords.length * 16; // 4 (type) + 32 (bbox) + 4 (numParts) + 4 (numPoints) + 4 (parts[0]) + 16*N

  const shpTotalBytes = 100 + 8 + contentBytes;
  const shpBuf = new ArrayBuffer(shpTotalBytes);
  const shpView = new DataView(shpBuf);

  // Main .shp header (100 bytes)
  shpView.setInt32(0, 9994, false); // Big-endian file code
  shpView.setInt32(24, shpTotalBytes / 2, false); // Big-endian file length in 16-bit words
  shpView.setInt32(28, 1000, true); // Version
  shpView.setInt32(32, shapeType, true); // Shape Type
  shpView.setFloat64(36, minX, true);
  shpView.setFloat64(44, minY, true);
  shpView.setFloat64(52, maxX, true);
  shpView.setFloat64(60, maxY, true);
  // Zmin, Zmax, Mmin, Mmax default to 0.0

  // Record 1 header (8 bytes, big-endian)
  shpView.setInt32(100, 1, false);
  shpView.setInt32(104, contentBytes / 2, false);

  // Record 1 body
  if (shapeType === 1) {
    shpView.setInt32(108, 1, true);
    shpView.setFloat64(112, coords[0][0], true);
    shpView.setFloat64(120, coords[0][1], true);
  } else {
    shpView.setInt32(108, shapeType, true);
    shpView.setFloat64(112, minX, true);
    shpView.setFloat64(120, minY, true);
    shpView.setFloat64(128, maxX, true);
    shpView.setFloat64(136, maxY, true);
    shpView.setInt32(144, 1, true); // NumParts = 1
    shpView.setInt32(148, coords.length, true); // NumPoints
    shpView.setInt32(152, 0, true); // Parts[0] = 0
    let pOff = 156;
    for (const [x, y] of coords) {
      shpView.setFloat64(pOff, x, true);
      shpView.setFloat64(pOff + 8, y, true);
      pOff += 16;
    }
  }

  // .shx Index File (100-byte header + 8-byte record)
  const shxBuf = new ArrayBuffer(108);
  const shxBytes = new Uint8Array(shxBuf);
  shxBytes.set(new Uint8Array(shpBuf, 0, 100), 0);
  const shxView = new DataView(shxBuf);
  shxView.setInt32(24, 54, false); // 108 / 2 = 54 words
  shxView.setInt32(100, 50, false); // Record 1 offset = 100 / 2 = 50 words
  shxView.setInt32(104, contentBytes / 2, false);

  // .dbf dBASE III Attribute Table
  const fields: Array<{
    name: string;
    type: 'C' | 'N';
    length: number;
    decimals: number;
    value: string;
  }> = [
    { name: 'NAME', type: 'C', length: 64, decimals: 0, value: name },
    { name: 'MODE', type: 'C', length: 16, decimals: 0, value: mode },
    { name: 'POINTS', type: 'N', length: 10, decimals: 0, value: String(points.length) },
    {
      name: 'DIST_M',
      type: 'N',
      length: 16,
      decimals: 2,
      value: metrics.totalDistanceMeters.toFixed(2),
    },
    {
      name: 'PERIM_M',
      type: 'N',
      length: 16,
      decimals: 2,
      value: metrics.perimeterMeters.toFixed(2),
    },
    {
      name: 'AREA_M2',
      type: 'N',
      length: 18,
      decimals: 2,
      value: areaMode ? metrics.areaSquareMeters.toFixed(2) : '0.00',
    },
    {
      name: 'AREA_HA',
      type: 'N',
      length: 14,
      decimals: 4,
      value: areaMode ? (metrics.areaSquareMeters / 10000).toFixed(4) : '0.0000',
    },
  ];

  const headerLength = 32 + fields.length * 32 + 1;
  const recordLength = 1 + fields.reduce((acc, f) => acc + f.length, 0);
  const dbfBuf = new ArrayBuffer(headerLength + recordLength + 1);
  const dbfBytes = new Uint8Array(dbfBuf);
  const dbfView = new DataView(dbfBuf);

  dbfBytes[0] = 0x03; // dBASE III without memo
  dbfBytes[1] = Math.max(0, now.getFullYear() - 1900) & 0xff;
  dbfBytes[2] = now.getMonth() + 1;
  dbfBytes[3] = now.getDate();
  dbfView.setUint32(4, 1, true); // 1 record
  dbfView.setUint16(8, headerLength, true);
  dbfView.setUint16(10, recordLength, true);

  let fOff = 32;
  for (const field of fields) {
    for (let i = 0; i < Math.min(10, field.name.length); i++) {
      dbfBytes[fOff + i] = field.name.charCodeAt(i);
    }
    dbfBytes[fOff + 11] = field.type.charCodeAt(0);
    dbfBytes[fOff + 16] = field.length;
    dbfBytes[fOff + 17] = field.decimals;
    fOff += 32;
  }
  dbfBytes[fOff] = 0x0d; // Header terminator

  let rOff = headerLength;
  dbfBytes[rOff] = 0x20; // Active (non-deleted) record flag
  rOff += 1;
  for (const field of fields) {
    writeAsciiPadded(
      dbfBytes,
      rOff,
      field.length,
      field.value,
      field.type === 'N' ? 'right' : 'left'
    );
    rOff += field.length;
  }
  dbfBytes[rOff] = 0x1a; // EOF marker

  return {
    shp: new Uint8Array(shpBuf),
    shx: shxBytes,
    dbf: dbfBytes,
    prj: encodeUtf8(WGS84_PRJ_WKT),
    cpg: encodeUtf8('UTF-8'),
  };
}

// ============================================================================
// 5. GPX (GPS Exchange Format 1.1)
// ============================================================================

function buildGpxText(payload: GisExportPayload): string {
  const { name, mode, points, metrics } = payload;
  const iso = (payload.exportedAt ?? new Date()).toISOString();
  const areaMode = isAreaGeometry(mode, points);
  const safeName = escapeXml(name);

  const waypoints = points
    .map(
      (pt, idx) =>
        `  <wpt lat="${roundCoord(pt.lat)}" lon="${roundCoord(pt.lng)}">\n    <name>Titik ${idx + 1}</name>\n  </wpt>`
    )
    .join('\n');

  const trackPointsSource = areaMode ? [...points, points[0]] : points;
  const trkpts = trackPointsSource
    .map((pt) => `      <trkpt lat="${roundCoord(pt.lat)}" lon="${roundCoord(pt.lng)}" />`)
    .join('\n');

  const summaryDesc = areaMode
    ? `Ukur Luas | Luas: ${metrics.areaSquareMeters.toFixed(2)} m2 (${(metrics.areaSquareMeters / 10000).toFixed(4)} ha) | Keliling: ${metrics.perimeterMeters.toFixed(2)} m`
    : `Ukur Jarak | Total Jarak: ${metrics.totalDistanceMeters.toFixed(2)} m`;

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Jelajah Peta" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${safeName}</name>`,
    `    <desc>${escapeXml(summaryDesc)}</desc>`,
    `    <time>${iso}</time>`,
    '  </metadata>',
    waypoints,
    points.length >= 2
      ? [
          '  <trk>',
          `    <name>${safeName}</name>`,
          '    <trkseg>',
          trkpts,
          '    </trkseg>',
          '  </trk>',
        ].join('\n')
      : '',
    '</gpx>',
  ]
    .filter(Boolean)
    .join('\n');
}

// ============================================================================
// 6. WKT (OGC Well-Known Text)
// ============================================================================

function buildWktText(payload: GisExportPayload): string {
  const { mode, points } = payload;
  const areaMode = isAreaGeometry(mode, points);
  const pair = (lng: number, lat: number) => `${roundCoord(lng)} ${roundCoord(lat)}`;

  if (points.length === 1) {
    return `POINT (${pair(points[0].lng, points[0].lat)})`;
  }
  if (areaMode) {
    const ring = buildClosedRingLngLat(points, 'ccw')
      .map(([lng, lat]) => pair(lng, lat))
      .join(', ');
    return `POLYGON ((${ring}))`;
  }
  const line = points.map((p) => pair(p.lng, p.lat)).join(', ');
  return `LINESTRING (${line})`;
}

// ============================================================================
// 7. GML (OGC Geography Markup Language 3.2)
// ============================================================================

function buildGmlText(payload: GisExportPayload): string {
  const { name, mode, points, metrics } = payload;
  const areaMode = isAreaGeometry(mode, points);
  const safeName = escapeXml(name);
  // EPSG:4326 in GML 3.2 uses lat lon axis order
  const posList = (pts: MeasurePoint[]) =>
    pts.map((p) => `${roundCoord(p.lat)} ${roundCoord(p.lng)}`).join(' ');

  let geomXml = '';
  if (points.length === 1) {
    geomXml = [
      '      <gml:Point gml:id="geom-1" srsName="urn:ogc:def:crs:EPSG::4326">',
      `        <gml:pos>${roundCoord(points[0].lat)} ${roundCoord(points[0].lng)}</gml:pos>`,
      '      </gml:Point>',
    ].join('\n');
  } else if (areaMode) {
    geomXml = [
      '      <gml:Polygon gml:id="geom-1" srsName="urn:ogc:def:crs:EPSG::4326">',
      '        <gml:exterior>',
      '          <gml:LinearRing>',
      `            <gml:posList srsDimension="2">${posList([...points, points[0]])}</gml:posList>`,
      '          </gml:LinearRing>',
      '        </gml:exterior>',
      '      </gml:Polygon>',
    ].join('\n');
  } else {
    geomXml = [
      '      <gml:LineString gml:id="geom-1" srsName="urn:ogc:def:crs:EPSG::4326">',
      `        <gml:posList srsDimension="2">${posList(points)}</gml:posList>`,
      '      </gml:LineString>',
    ].join('\n');
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gml:FeatureCollection gml:id="fc-1" xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:app="urn:jelajah-peta:measurement">',
    `  <gml:name>${safeName}</gml:name>`,
    '  <gml:featureMember>',
    '    <app:MeasurementFeature gml:id="feat-1">',
    `      <app:name>${safeName}</app:name>`,
    `      <app:mode>${escapeXml(mode)}</app:mode>`,
    `      <app:pointCount>${points.length}</app:pointCount>`,
    `      <app:totalDistanceMeters>${metrics.totalDistanceMeters.toFixed(2)}</app:totalDistanceMeters>`,
    `      <app:perimeterMeters>${metrics.perimeterMeters.toFixed(2)}</app:perimeterMeters>`,
    `      <app:areaSquareMeters>${areaMode ? metrics.areaSquareMeters.toFixed(2) : '0.00'}</app:areaSquareMeters>`,
    '      <app:geometry>',
    geomXml,
    '      </app:geometry>',
    '    </app:MeasurementFeature>',
    '  </gml:featureMember>',
    '</gml:FeatureCollection>',
  ].join('\n');
}

// ============================================================================
// 8. TopoJSON (v1)
// ============================================================================

function buildTopoJsonText(payload: GisExportPayload): string {
  const { name, mode, points, metrics } = payload;
  const areaMode = isAreaGeometry(mode, points);

  const props = {
    name,
    mode,
    pointCount: points.length,
    totalDistanceMeters: Number(metrics.totalDistanceMeters.toFixed(2)),
    perimeterMeters: Number(metrics.perimeterMeters.toFixed(2)),
    areaSquareMeters: areaMode ? Number(metrics.areaSquareMeters.toFixed(2)) : 0,
    areaHectares: areaMode ? Number((metrics.areaSquareMeters / 10000).toFixed(4)) : 0,
  };

  if (points.length === 1) {
    return JSON.stringify(
      {
        type: 'Topology',
        objects: {
          measurement: {
            type: 'Point',
            coordinates: [roundCoord(points[0].lng), roundCoord(points[0].lat)],
            properties: props,
          },
        },
        arcs: [],
      },
      null,
      2
    );
  }

  const primaryArc: Array<[number, number]> = areaMode
    ? buildClosedRingLngLat(points, 'ccw').map(([lng, lat]) => [
        roundCoord(lng),
        roundCoord(lat),
      ])
    : points.map((p) => [roundCoord(p.lng), roundCoord(p.lat)]);

  const geometries = [
    areaMode
      ? {
          type: 'Polygon',
          arcs: [[0]],
          properties: props,
        }
      : {
          type: 'LineString',
          arcs: [0],
          properties: props,
        },
    ...points.map((pt, idx) => ({
      type: 'Point',
      coordinates: [roundCoord(pt.lng), roundCoord(pt.lat)],
      properties: {
        name: `Titik ${idx + 1}`,
        vertexIndex: idx + 1,
      },
    })),
  ];

  return JSON.stringify(
    {
      type: 'Topology',
      objects: {
        measurement: {
          type: 'GeometryCollection',
          geometries,
        },
      },
      arcs: [primaryArc],
    },
    null,
    2
  );
}

// ============================================================================
// 9. AutoCAD DXF (ASCII AC1009 / R12, WGS84 X=Lng, Y=Lat)
// ============================================================================

function buildDxfText(payload: GisExportPayload): string {
  const { mode, points } = payload;
  const areaMode = isAreaGeometry(mode, points);

  const lines: string[] = [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$ACADVER',
    '1',
    'AC1009',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
  ];

  // Primary POLYLINE entity (2D polyline, closed flag = 1 for area polygon)
  if (points.length >= 2) {
    lines.push(
      '0',
      'POLYLINE',
      '8',
      'UKUR_GEOMETRI',
      '66',
      '1',
      '10',
      '0.0',
      '20',
      '0.0',
      '30',
      '0.0',
      '70',
      areaMode ? '1' : '0'
    );

    for (const pt of points) {
      lines.push(
        '0',
        'VERTEX',
        '8',
        'UKUR_GEOMETRI',
        '10',
        String(roundCoord(pt.lng)),
        '20',
        String(roundCoord(pt.lat)),
        '30',
        '0.0'
      );
    }

    lines.push('0', 'SEQEND', '8', 'UKUR_GEOMETRI');
  }

  // Individual vertex POINT entities
  for (const pt of points) {
    lines.push(
      '0',
      'POINT',
      '8',
      'UKUR_TITIK',
      '10',
      String(roundCoord(pt.lng)),
      '20',
      String(roundCoord(pt.lat)),
      '30',
      '0.0'
    );
  }

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\r\n') + '\r\n';
}

// ============================================================================
// 10. CSV Koordinat (UTF-8 with BOM for Excel, QGIS, ArcGIS)
// ============================================================================

function buildCsvText(payload: GisExportPayload): string {
  const { name, mode, points, metrics } = payload;
  const areaMode = isAreaGeometry(mode, points);
  const header = [
    'index',
    'nama_layer',
    'nama_titik',
    'latitude',
    'longitude',
    'wkt_point',
    'jarak_segmen_m',
    'jarak_kumulatif_m',
    'mode',
    'total_jarak_m',
    'keliling_m',
    'luas_m2',
    'luas_ha',
  ].join(',');

  let cumulative = 0;
  const rows = points.map((pt, idx) => {
    const seg = metrics.segmentDistancesMeters[idx] ?? 0;
    const row = [
      idx + 1,
      escapeCsvField(name),
      escapeCsvField(`Titik ${idx + 1}`),
      roundCoord(pt.lat),
      roundCoord(pt.lng),
      escapeCsvField(`POINT (${roundCoord(pt.lng)} ${roundCoord(pt.lat)})`),
      seg.toFixed(2),
      cumulative.toFixed(2),
      mode,
      metrics.totalDistanceMeters.toFixed(2),
      metrics.perimeterMeters.toFixed(2),
      areaMode ? metrics.areaSquareMeters.toFixed(2) : '0.00',
      areaMode ? (metrics.areaSquareMeters / 10000).toFixed(4) : '0.0000',
    ].join(',');
    cumulative += seg;
    return row;
  });

  // Prefix UTF-8 BOM for clean Excel / QGIS UTF-8 detection
  return '\uFEFF' + [header, ...rows].join('\r\n') + '\r\n';
}

// ============================================================================
// Public Generators & Download Helpers
// ============================================================================

export function generateGisFile(
  format: GisFormatId,
  payload: GisExportPayload
): GeneratedGisFile {
  const now = payload.exportedAt ?? new Date();
  const baseName = sanitizeBaseFilename(
    payload.name,
    buildDefaultLayerName(payload.mode, now)
  );
  const normalizedPayload: GisExportPayload = {
    ...payload,
    name: payload.name.trim() || baseName,
    exportedAt: now,
  };

  switch (format) {
    case 'geojson': {
      const text = buildGeoJsonText(normalizedPayload);
      return {
        filename: `${baseName}.geojson`,
        mimeType: 'application/geo+json;charset=utf-8',
        data: encodeUtf8(text),
        textContent: text,
      };
    }
    case 'kml': {
      const text = buildKmlText(normalizedPayload);
      return {
        filename: `${baseName}.kml`,
        mimeType: 'application/vnd.google-earth.kml+xml;charset=utf-8',
        data: encodeUtf8(text),
        textContent: text,
      };
    }
    case 'kmz': {
      const kmlBytes = encodeUtf8(buildKmlText(normalizedPayload));
      const zipData = createZipArchive([{ filename: 'doc.kml', data: kmlBytes }], now);
      return {
        filename: `${baseName}.kmz`,
        mimeType: 'application/vnd.google-earth.kmz',
        data: zipData,
      };
    }
    case 'shapefile': {
      const parts = buildShapefileParts(normalizedPayload);
      const zipData = createZipArchive(
        [
          { filename: `${baseName}.shp`, data: parts.shp },
          { filename: `${baseName}.shx`, data: parts.shx },
          { filename: `${baseName}.dbf`, data: parts.dbf },
          { filename: `${baseName}.prj`, data: parts.prj },
          { filename: `${baseName}.cpg`, data: parts.cpg },
        ],
        now
      );
      return {
        filename: `${baseName}-shapefile.zip`,
        mimeType: 'application/zip',
        data: zipData,
      };
    }
    case 'gpx': {
      const text = buildGpxText(normalizedPayload);
      return {
        filename: `${baseName}.gpx`,
        mimeType: 'application/gpx+xml;charset=utf-8',
        data: encodeUtf8(text),
        textContent: text,
      };
    }
    case 'wkt': {
      const text = buildWktText(normalizedPayload);
      return {
        filename: `${baseName}.wkt`,
        mimeType: 'text/plain;charset=utf-8',
        data: encodeUtf8(text),
        textContent: text,
      };
    }
    case 'gml': {
      const text = buildGmlText(normalizedPayload);
      return {
        filename: `${baseName}.gml`,
        mimeType: 'application/gml+xml;charset=utf-8',
        data: encodeUtf8(text),
        textContent: text,
      };
    }
    case 'topojson': {
      const text = buildTopoJsonText(normalizedPayload);
      return {
        filename: `${baseName}.topojson`,
        mimeType: 'application/json;charset=utf-8',
        data: encodeUtf8(text),
        textContent: text,
      };
    }
    case 'dxf': {
      const text = buildDxfText(normalizedPayload);
      return {
        filename: `${baseName}.dxf`,
        mimeType: 'application/dxf;charset=utf-8',
        data: encodeUtf8(text),
        textContent: text,
      };
    }
    case 'csv': {
      const text = buildCsvText(normalizedPayload);
      return {
        filename: `${baseName}.csv`,
        mimeType: 'text/csv;charset=utf-8',
        data: encodeUtf8(text),
        textContent: text,
      };
    }
  }
}

export function generateAllGisBundle(payload: GisExportPayload): GeneratedGisFile {
  const now = payload.exportedAt ?? new Date();
  const baseName = sanitizeBaseFilename(
    payload.name,
    buildDefaultLayerName(payload.mode, now)
  );
  const normalizedPayload: GisExportPayload = {
    ...payload,
    name: payload.name.trim() || baseName,
    exportedAt: now,
  };

  const shpParts = buildShapefileParts(normalizedPayload);
  const entries: ZipEntryInput[] = [
    { filename: `${baseName}.geojson`, data: generateGisFile('geojson', normalizedPayload).data },
    { filename: `${baseName}.kml`, data: generateGisFile('kml', normalizedPayload).data },
    { filename: `${baseName}.kmz`, data: generateGisFile('kmz', normalizedPayload).data },
    { filename: `${baseName}.gpx`, data: generateGisFile('gpx', normalizedPayload).data },
    { filename: `${baseName}.wkt`, data: generateGisFile('wkt', normalizedPayload).data },
    { filename: `${baseName}.gml`, data: generateGisFile('gml', normalizedPayload).data },
    { filename: `${baseName}.topojson`, data: generateGisFile('topojson', normalizedPayload).data },
    { filename: `${baseName}.dxf`, data: generateGisFile('dxf', normalizedPayload).data },
    { filename: `${baseName}.csv`, data: generateGisFile('csv', normalizedPayload).data },
    { filename: `shapefile/${baseName}.shp`, data: shpParts.shp },
    { filename: `shapefile/${baseName}.shx`, data: shpParts.shx },
    { filename: `shapefile/${baseName}.dbf`, data: shpParts.dbf },
    { filename: `shapefile/${baseName}.prj`, data: shpParts.prj },
    { filename: `shapefile/${baseName}.cpg`, data: shpParts.cpg },
  ];

  return {
    filename: `${baseName}-semua-format-gis.zip`,
    mimeType: 'application/zip',
    data: createZipArchive(entries, now),
  };
}

export function triggerFileDownload(file: GeneratedGisFile): void {
  const blob = new Blob([file.data], { type: file.mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function featureToWktString(feature: GisFeature): string {
  const pair = (lng: number, lat: number) => `${roundCoord(lng)} ${roundCoord(lat)}`;
  if (feature.geometry.type === 'Point') {
    return `POINT (${pair(feature.geometry.coordinate.lng, feature.geometry.coordinate.lat)})`;
  }
  if (feature.geometry.type === 'LineString') {
    const seq = feature.geometry.path.map((p) => pair(p.lng, p.lat)).join(', ');
    return `LINESTRING (${seq})`;
  }
  const rings = feature.geometry.rings
    .map((ring) => {
      const closed = [...ring];
      if (closed.length > 0) {
        const first = closed[0];
        const last = closed[closed.length - 1];
        if (first.lat !== last.lat || first.lng !== last.lng) {
          closed.push(first);
        }
      }
      return `(${closed.map((p) => pair(p.lng, p.lat)).join(', ')})`;
    })
    .join(', ');
  return `POLYGON (${rings})`;
}

export function exportLayerToGeoJsonFile(layer: GisLayer): GeneratedGisFile {
  const baseName = sanitizeBaseFilename(layer.name, 'layer-gis');
  const features = layer.features.map((feat) => {
    let geometry: Record<string, unknown>;
    if (feat.geometry.type === 'Point') {
      geometry = {
        type: 'Point',
        coordinates: [
          roundCoord(feat.geometry.coordinate.lng),
          roundCoord(feat.geometry.coordinate.lat),
        ],
      };
    } else if (feat.geometry.type === 'LineString') {
      geometry = {
        type: 'LineString',
        coordinates: feat.geometry.path.map((p) => [
          roundCoord(p.lng),
          roundCoord(p.lat),
        ]),
      };
    } else {
      geometry = {
        type: 'Polygon',
        coordinates: feat.geometry.rings.map((ring) => {
          const closed = [...ring];
          if (closed.length > 0) {
            const first = closed[0];
            const last = closed[closed.length - 1];
            if (first.lat !== last.lat || first.lng !== last.lng) {
              closed.push(first);
            }
          }
          return closed.map((p) => [roundCoord(p.lng), roundCoord(p.lat)]);
        }),
      };
    }

    return {
      type: 'Feature',
      properties: {
        name: feat.name,
        ...feat.properties,
      },
      geometry,
    };
  });

  const text = JSON.stringify(
    {
      type: 'FeatureCollection',
      name: layer.name,
      features,
    },
    null,
    2
  );

  return {
    filename: `${baseName}.geojson`,
    mimeType: 'application/geo+json;charset=utf-8',
    data: encodeUtf8(text),
    textContent: text,
  };
}

export function exportLayerAttributesToCsvFile(
  layer: GisLayer,
  subsetFeatures?: GisFeature[]
): GeneratedGisFile {
  const baseName = sanitizeBaseFilename(layer.name, 'tabel-atribut');
  const targetFeatures = subsetFeatures ?? layer.features;

  const columnSet = new Set<string>();
  for (const feat of targetFeatures) {
    Object.keys(feat.properties).forEach((k) => columnSet.add(k));
  }
  const attrCols = Array.from(columnSet);

  const headers = ['no', 'nama_fitur', 'geometri', ...attrCols, 'wkt'];
  const rows = targetFeatures.map((feat, idx) => {
    const geomLabel =
      feat.geometry.type === 'Polygon'
        ? 'Polygon'
        : feat.geometry.type === 'LineString'
          ? 'LineString'
          : 'Point';
    const values = [
      idx + 1,
      escapeCsvField(feat.name),
      geomLabel,
      ...attrCols.map((col) => {
        const val = feat.properties[col];
        return val === null || val === undefined ? '' : escapeCsvField(String(val));
      }),
      escapeCsvField(featureToWktString(feat)),
    ];
    return values.join(',');
  });

  const text = '\uFEFF' + [headers.join(','), ...rows].join('\r\n') + '\r\n';
  return {
    filename: `${baseName}-atribut.csv`,
    mimeType: 'text/csv;charset=utf-8',
    data: encodeUtf8(text),
    textContent: text,
  };
}
