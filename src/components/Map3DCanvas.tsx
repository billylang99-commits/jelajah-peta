import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pin, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  GestureHandling,
  Map3D,
  Map3DCameraChangedEvent,
  Map3DClickEvent,
  Map3DRef,
  MapMode,
  Marker3D,
  Polygon3D,
  Polyline3D,
  Popover,
} from '@vis.gl/react-google-maps/3d';
import {
  Compass,
  Minus,
  Navigation,
  Orbit,
  Plus,
  RotateCcw,
  RotateCw,
  Square,
  Star,
} from 'lucide-react';
import {
  GisLayer,
  LatLngPoint,
  Map3DStyleMode,
  MapDimension,
  MeasureMetrics,
  MeasureMode,
  MeasurePoint,
  PlaceSummary,
  RouteEndpoint,
  RouteStepItem,
  RouteSummaryData,
  RouteTravelMode,
  formatDistance,
  formatDuration,
  notifyQuotaExceededIfRelevant,
} from '../types/maps';
import { computeBoundsCenterAndRange } from '../utils/gisImport';
import { CameraTarget } from './MapCanvas';
import { LayerFocusTarget } from './GisLayers2D';

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

interface Camera3DState {
  lat: number;
  lng: number;
  altitude: number;
  range: number;
  tilt: number;
  heading: number;
}

const EMPTY_METRICS: MeasureMetrics = {
  totalDistanceMeters: 0,
  perimeterMeters: 0,
  areaSquareMeters: 0,
  segmentDistancesMeters: [],
};

function checkWebGL2Support(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2'));
  } catch {
    return false;
  }
}

function serializeEndpoint(ep: RouteEndpoint | null): string {
  if (!ep) return '';
  return `${ep.location.lat.toFixed(6)},${ep.location.lng.toFixed(6)}`;
}

function toLatLngPoint(
  pt:
    | google.maps.LatLng
    | google.maps.LatLngLiteral
    | google.maps.LatLngAltitude
    | google.maps.LatLngAltitudeLiteral
    | null
    | undefined
): LatLngPoint | null {
  if (!pt) return null;
  const raw = pt as { lat?: number | (() => number); lng?: number | (() => number) };
  const lat = typeof raw.lat === 'function' ? raw.lat() : raw.lat;
  const lng = typeof raw.lng === 'function' ? raw.lng() : raw.lng;
  if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng };
  }
  return null;
}

function extractStepsFromRoute(route: google.maps.routes.Route): RouteStepItem[] {
  const legs = (route as unknown as { legs?: Array<Record<string, unknown>> }).legs;
  if (!Array.isArray(legs) || legs.length === 0) return [];

  const items: RouteStepItem[] = [];
  for (const leg of legs) {
    const steps = Array.isArray(leg.steps) ? leg.steps : [];
    for (const rawStep of steps) {
      const s = rawStep as Record<string, unknown>;
      const nav = s.navigationInstruction as Record<string, unknown> | undefined;
      const instruction =
        (typeof nav?.instructions === 'string' && nav.instructions.trim()) ||
        (typeof s.instructions === 'string' && s.instructions.trim()) ||
        '';
      if (!instruction) continue;

      const distMeters = typeof s.distanceMeters === 'number' ? s.distanceMeters : 0;
      const durMillis =
        typeof s.staticDurationMillis === 'number'
          ? s.staticDurationMillis
          : typeof s.durationMillis === 'number'
            ? s.durationMillis
            : 0;

      items.push({
        instruction,
        distanceText: distMeters > 0 ? formatDistance(distMeters) : '',
        durationText: durMillis > 0 ? formatDuration(durMillis) : '',
      });
    }
  }
  return items;
}

interface Route3DLayerProps {
  origin: RouteEndpoint | null;
  destination: RouteEndpoint | null;
  travelMode: RouteTravelMode;
  retryNonce: number;
  onLoadingChange: (loading: boolean) => void;
  onErrorChange: (error: string | null) => void;
  onRouteSummaryChange: (summary: RouteSummaryData | null) => void;
  onRouteFocus: (center: LatLngPoint, range: number) => void;
}

const Route3DLayer: React.FC<Route3DLayerProps> = ({
  origin,
  destination,
  travelMode,
  retryNonce,
  onLoadingChange,
  onErrorChange,
  onRouteSummaryChange,
  onRouteFocus,
}) => {
  const routesLib = useMapsLibrary('routes');
  const [routeCoords, setRouteCoords] = useState<google.maps.LatLngAltitudeLiteral[]>([]);

  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const originRef = useRef(origin);
  const destinationRef = useRef(destination);
  const onLoadingRef = useRef(onLoadingChange);
  const onErrorRef = useRef(onErrorChange);
  const onSummaryRef = useRef(onRouteSummaryChange);
  const onFocusRef = useRef(onRouteFocus);

  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destination;
    onLoadingRef.current = onLoadingChange;
    onErrorRef.current = onErrorChange;
    onSummaryRef.current = onRouteSummaryChange;
    onFocusRef.current = onRouteFocus;
  });

  const originKey = serializeEndpoint(origin);
  const destinationKey = serializeEndpoint(destination);

  useEffect(() => {
    if (!originKey || !destinationKey) {
      setRouteCoords([]);
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onSummaryRef.current(null);
      onErrorRef.current(null);
      onLoadingRef.current(false);
      return;
    }

    if (!routesLib) return;

    const requestKey = `${originKey}->${destinationKey}:${travelMode}:${retryNonce}`;
    if (lastFetchedKeyRef.current === requestKey) {
      onLoadingRef.current(false);
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      lastFetchedKeyRef.current = null;
      const orig = originRef.current;
      const dest = destinationRef.current;
      if (!orig || !dest) return;

      activePromise = routesLib.Route.computeRoutes({
        origin: { lat: orig.location.lat, lng: orig.location.lng },
        destination: { lat: dest.location.lat, lng: dest.location.lng },
        travelMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'legs'],
      });
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onErrorRef.current(null);
    onLoadingRef.current(true);

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onLoadingRef.current(false);

        if (!routes || routes.length === 0) {
          setRouteCoords([]);
          onSummaryRef.current(null);
          onErrorRef.current(
            'Rute tidak ditemukan untuk moda transportasi yang dipilih.'
          );
          return;
        }

        const primaryRoute = routes[0];
        const rawPath = primaryRoute.path ?? [];
        const converted: google.maps.LatLngAltitudeLiteral[] = [];
        for (const pt of rawPath) {
          const parsed = toLatLngPoint(pt);
          if (parsed) {
            converted.push({ lat: parsed.lat, lng: parsed.lng, altitude: 0 });
          }
        }
        setRouteCoords(converted);

        const dist = primaryRoute.distanceMeters ?? 0;
        const summary: RouteSummaryData = {
          distanceMeters: dist,
          durationMillis: primaryRoute.durationMillis ?? 0,
          steps: extractStepsFromRoute(primaryRoute),
        };
        onSummaryRef.current(summary);

        if (converted.length >= 2) {
          const mid = converted[Math.floor(converted.length / 2)];
          const targetRange = Math.max(1200, Math.min(25000, dist * 1.45));
          onFocusRef.current({ lat: mid.lat, lng: mid.lng }, targetRange);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        notifyQuotaExceededIfRelevant(err);
        onLoadingRef.current(false);
        setRouteCoords([]);
        onSummaryRef.current(null);
        console.error('Error computing 3D route:', err);
        onErrorRef.current(
          'Gagal menghitung rute untuk lokasi dan moda transportasi ini.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, originKey, destinationKey, travelMode, retryNonce]);

  return (
    <>
      {routeCoords.length >= 2 && (
        <Polyline3D
          coordinates={routeCoords}
          strokeColor="#2563eb"
          strokeWidth={10}
          altitudeMode="CLAMP_TO_GROUND"
          drawsOccludedSegments={true}
        />
      )}
      {origin && (
        <Marker3D
          position={{ lat: origin.location.lat, lng: origin.location.lng, altitude: 25 }}
          altitudeMode="RELATIVE_TO_GROUND"
          extruded={true}
          label="Asal"
        >
          <Pin background="#0f172a" borderColor="#ffffff" glyphColor="#ffffff" glyphText="A" />
        </Marker3D>
      )}
      {destination && (
        <Marker3D
          position={{
            lat: destination.location.lat,
            lng: destination.location.lng,
            altitude: 25,
          }}
          altitudeMode="RELATIVE_TO_GROUND"
          extruded={true}
          label="Tujuan"
        >
          <Pin background="#1d4ed8" borderColor="#1e3a8a" glyphColor="#ffffff" glyphText="B" />
        </Marker3D>
      )}
    </>
  );
};

interface Measure3DLayerProps {
  isActive: boolean;
  mode: MeasureMode;
  points: MeasurePoint[];
  onMetricsChange: (metrics: MeasureMetrics) => void;
}

const Measure3DLayer: React.FC<Measure3DLayerProps> = ({
  isActive,
  mode,
  points,
  onMetricsChange,
}) => {
  const geometryLib = useMapsLibrary('geometry');
  const onMetricsChangeRef = useRef(onMetricsChange);

  useEffect(() => {
    onMetricsChangeRef.current = onMetricsChange;
  });

  useEffect(() => {
    const spherical = geometryLib?.spherical ?? google.maps.geometry?.spherical;
    if (!spherical || points.length < 2) {
      onMetricsChangeRef.current(EMPTY_METRICS);
      return;
    }

    const path = points.map((p) => ({ lat: p.lat, lng: p.lng }));
    const segmentDistancesMeters: number[] = [];

    for (let i = 0; i < path.length - 1; i++) {
      segmentDistancesMeters.push(
        spherical.computeDistanceBetween(path[i], path[i + 1])
      );
    }

    const totalDistanceMeters = spherical.computeLength(path);
    let areaSquareMeters = 0;
    let perimeterMeters = totalDistanceMeters;

    if (mode === 'area' && path.length >= 3) {
      const closingSegment = spherical.computeDistanceBetween(
        path[path.length - 1],
        path[0]
      );
      segmentDistancesMeters.push(closingSegment);
      perimeterMeters = totalDistanceMeters + closingSegment;
      areaSquareMeters = spherical.computeArea(path);
    }

    onMetricsChangeRef.current({
      totalDistanceMeters,
      perimeterMeters,
      areaSquareMeters,
      segmentDistancesMeters,
    });
  }, [geometryLib, points, mode]);

  if (!isActive || points.length === 0) return null;

  const coords: google.maps.LatLngAltitudeLiteral[] = points.map((p) => ({
    lat: p.lat,
    lng: p.lng,
    altitude: 0,
  }));

  const closedCoords = coords.length >= 3 ? [...coords, coords[0]] : coords;

  return (
    <>
      {mode === 'area' && coords.length >= 3 ? (
        <Polygon3D
          outerCoordinates={closedCoords}
          strokeColor="#0f766e"
          strokeWidth={4}
          fillColor="#14b8a64d"
          altitudeMode="CLAMP_TO_GROUND"
          drawsOccludedSegments={true}
        />
      ) : coords.length >= 2 ? (
        <Polyline3D
          coordinates={coords}
          strokeColor="#0f766e"
          strokeWidth={6}
          altitudeMode="CLAMP_TO_GROUND"
          drawsOccludedSegments={true}
        />
      ) : null}

      {points.map((pt, idx) => (
        <Marker3D
          key={pt.id}
          position={{ lat: pt.lat, lng: pt.lng, altitude: 18 }}
          altitudeMode="RELATIVE_TO_GROUND"
          extruded={true}
        >
          <Pin
            background="#0f766e"
            borderColor="#ffffff"
            glyphColor="#ffffff"
            glyphText={String(idx + 1)}
            scale={0.85}
          />
        </Marker3D>
      ))}
    </>
  );
};

function hexWithAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.slice(0, 6);
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `#${full}${a}`;
}

interface GisLayers3DProps {
  layers: GisLayer[];
}

const GisLayers3D: React.FC<GisLayers3DProps> = ({ layers }) => {
  return (
    <>
      {layers.map((layer) => {
        if (!layer.visible) return null;
        const fillHex = hexWithAlpha(layer.color, Math.max(0.12, layer.opacity * 0.35));
        const strokeHex = hexWithAlpha(layer.color, Math.min(1, layer.opacity + 0.1));
        let markerCount = 0;

        return (
          <React.Fragment key={layer.id}>
            {layer.features.map((feature) => {
              if (feature.geometry.type === 'Polygon') {
                const outer = feature.geometry.rings[0];
                if (!outer || outer.length < 3) return null;
                const coords: google.maps.LatLngAltitudeLiteral[] = outer.map((p) => ({
                  lat: p.lat,
                  lng: p.lng,
                  altitude: 0,
                }));
                const first = coords[0];
                const last = coords[coords.length - 1];
                if (first.lat !== last.lat || first.lng !== last.lng) {
                  coords.push({ ...first });
                }
                return (
                  <Polygon3D
                    key={feature.id}
                    outerCoordinates={coords}
                    strokeColor={strokeHex}
                    strokeWidth={4}
                    fillColor={fillHex}
                    altitudeMode="CLAMP_TO_GROUND"
                    drawsOccludedSegments={true}
                  />
                );
              }

              if (feature.geometry.type === 'LineString') {
                const coords: google.maps.LatLngAltitudeLiteral[] =
                  feature.geometry.path.map((p) => ({
                    lat: p.lat,
                    lng: p.lng,
                    altitude: 0,
                  }));
                if (coords.length < 2) return null;
                return (
                  <Polyline3D
                    key={feature.id}
                    coordinates={coords}
                    strokeColor={strokeHex}
                    strokeWidth={6}
                    altitudeMode="CLAMP_TO_GROUND"
                    drawsOccludedSegments={true}
                  />
                );
              }

              if (feature.geometry.type === 'Point') {
                if (markerCount >= 200) return null;
                markerCount += 1;
                return (
                  <Marker3D
                    key={feature.id}
                    position={{
                      lat: feature.geometry.coordinate.lat,
                      lng: feature.geometry.coordinate.lng,
                      altitude: 14,
                    }}
                    altitudeMode="RELATIVE_TO_GROUND"
                    extruded={true}
                    title={`${layer.name} — ${feature.name}`}
                  >
                    <Pin
                      background={layer.color}
                      borderColor="#ffffff"
                      glyphColor="#ffffff"
                      scale={0.75}
                    />
                  </Marker3D>
                );
              }

              return null;
            })}
          </React.Fragment>
        );
      })}
    </>
  );
};

interface Map3DCanvasProps {
  initialCenter: LatLngPoint;
  cameraTarget: CameraTarget | null;
  places: PlaceSummary[];
  selectedPlace: PlaceSummary | null;
  userLocation: LatLngPoint | null;
  map3dStyle: Map3DStyleMode;
  routeOrigin: RouteEndpoint | null;
  routeDestination: RouteEndpoint | null;
  travelMode: RouteTravelMode;
  routeRetryNonce: number;
  gisLayers: GisLayer[];
  layerFocusTarget: LayerFocusTarget | null;
  onCameraCenterChange: (center: LatLngPoint) => void;
  onCameraTelemetryChange?: (info: { tilt: number; range: number }) => void;
  onSelectPlace: (place: PlaceSummary) => void;
  onCloseInfoWindow: () => void;
  onRouteToPlace: (place: PlaceSummary) => void;
  onMapDimensionChange: (dimension: MapDimension) => void;
  onRouteLoadingChange: (loading: boolean) => void;
  onRouteErrorChange: (error: string | null) => void;
  onRouteSummaryChange: (summary: RouteSummaryData | null) => void;
  isMeasureActive: boolean;
  isMeasureDrawing: boolean;
  measureMode: MeasureMode;
  measurePoints: MeasurePoint[];
  onAddMeasurePoint: (pt: LatLngPoint) => void;
  onMeasureMetricsChange: (metrics: MeasureMetrics) => void;
}

export const Map3DCanvas: React.FC<Map3DCanvasProps> = ({
  initialCenter,
  cameraTarget,
  places,
  selectedPlace,
  userLocation,
  map3dStyle,
  routeOrigin,
  routeDestination,
  travelMode,
  routeRetryNonce,
  gisLayers,
  layerFocusTarget,
  onCameraCenterChange,
  onCameraTelemetryChange,
  onSelectPlace,
  onCloseInfoWindow,
  onRouteToPlace,
  onMapDimensionChange,
  onRouteLoadingChange,
  onRouteErrorChange,
  onRouteSummaryChange,
  isMeasureActive,
  isMeasureDrawing,
  measureMode,
  measurePoints,
  onAddMeasurePoint,
  onMeasureMetricsChange,
}) => {
  const map3dRef = useRef<Map3DRef>(null);
  const webglSupported = useMemo(() => checkWebGL2Support(), []);
  const [map3dError, setMap3dError] = useState(false);
  const [isOrbiting, setIsOrbiting] = useState(false);
  const [selectedMarkerEl, setSelectedMarkerEl] =
    useState<google.maps.maps3d.Marker3DInteractiveElement | null>(null);

  const [cameraState, setCameraState] = useState<Camera3DState>({
    lat: initialCenter.lat,
    lng: initialCenter.lng,
    altitude: 0,
    range: 1600,
    tilt: 60,
    heading: 0,
  });

  const cameraStateRef = useRef(cameraState);
  useEffect(() => {
    cameraStateRef.current = cameraState;
  }, [cameraState]);

  const handleSelectedMarkerRef = useCallback(
    (
      marker:
        | google.maps.maps3d.Marker3DElement
        | google.maps.maps3d.Marker3DInteractiveElement
        | null
    ) => {
      if (
        marker &&
        typeof google !== 'undefined' &&
        google.maps?.maps3d?.Marker3DInteractiveElement &&
        marker instanceof google.maps.maps3d.Marker3DInteractiveElement
      ) {
        setSelectedMarkerEl(marker);
      } else {
        setSelectedMarkerEl(null);
      }
    },
    []
  );

  // Smoothly fly 3D camera when user picks a city, place, or geolocation
  useEffect(() => {
    if (!cameraTarget || !map3dRef.current) return;
    setIsOrbiting(false);
    const targetRange =
      cameraTarget.zoom != null
        ? cameraTarget.zoom >= 15
          ? 750
          : cameraTarget.zoom >= 13
            ? 1800
            : 3200
        : 1200;

    try {
      map3dRef.current.flyCameraTo({
        endCamera: {
          center: {
            lat: cameraTarget.center.lat,
            lng: cameraTarget.center.lng,
            altitude: 0,
          },
          range: targetRange,
          tilt: Math.max(45, cameraStateRef.current.tilt || 60),
          heading: cameraStateRef.current.heading || 0,
        },
        durationMillis: 1200,
      });
    } catch (err) {
      console.warn('3D camera flight skipped:', err);
    }
  }, [cameraTarget]);

  // Fly 3D camera to an imported GIS layer when requested
  useEffect(() => {
    if (!layerFocusTarget || !map3dRef.current) return;
    setIsOrbiting(false);
    const { center, range } = computeBoundsCenterAndRange(layerFocusTarget.bounds);
    try {
      map3dRef.current.flyCameraTo({
        endCamera: {
          center: { lat: center.lat, lng: center.lng, altitude: 0 },
          range,
          tilt: 55,
          heading: 0,
        },
        durationMillis: 1100,
      });
    } catch (err) {
      console.warn('3D layer flyTo skipped:', err);
    }
  }, [layerFocusTarget]);

  const handleCameraChanged = useCallback(
    (ev: Map3DCameraChangedEvent) => {
      const { center, range, tilt, heading } = ev.detail;
      if (center && Number.isFinite(center.lat) && Number.isFinite(center.lng)) {
        const nextRange = Number.isFinite(range) ? range : 1600;
        const nextTilt = Number.isFinite(tilt) ? tilt : 60;
        setCameraState({
          lat: center.lat,
          lng: center.lng,
          altitude: center.altitude ?? 0,
          range: nextRange,
          tilt: nextTilt,
          heading: Number.isFinite(heading) ? heading : 0,
        });
        onCameraCenterChange({ lat: center.lat, lng: center.lng });
        onCameraTelemetryChange?.({ tilt: nextTilt, range: nextRange });
      }
    },
    [onCameraCenterChange, onCameraTelemetryChange]
  );

  const handleMapClick = useCallback(
    (ev: Map3DClickEvent) => {
      if (!isMeasureActive || !isMeasureDrawing) return;
      const parsed = toLatLngPoint(ev.detail?.position);
      if (parsed) {
        onAddMeasurePoint(parsed);
      }
    },
    [isMeasureActive, isMeasureDrawing, onAddMeasurePoint]
  );

  const flyToCameraPatch = useCallback(
    (patch: Partial<Pick<Camera3DState, 'tilt' | 'heading' | 'range'>>) => {
      const ref = map3dRef.current;
      if (!ref) return;
      setIsOrbiting(false);
      const cur = cameraStateRef.current;
      const nextTilt = Math.max(0, Math.min(82, patch.tilt ?? cur.tilt));
      const nextHeading = ((patch.heading ?? cur.heading) % 360 + 360) % 360;
      const nextRange = Math.max(200, Math.min(45000, patch.range ?? cur.range));

      try {
        ref.flyCameraTo({
          endCamera: {
            center: { lat: cur.lat, lng: cur.lng, altitude: cur.altitude },
            tilt: nextTilt,
            heading: nextHeading,
            range: nextRange,
          },
          durationMillis: 600,
        });
      } catch (err) {
        console.warn('3D camera update failed:', err);
      }
    },
    []
  );

  const handleToggleOrbit = useCallback(() => {
    const ref = map3dRef.current;
    if (!ref) return;
    if (isOrbiting) {
      ref.stopCameraAnimation();
      setIsOrbiting(false);
      return;
    }

    const cur = cameraStateRef.current;
    const focusCenter = selectedPlace
      ? { lat: selectedPlace.location.lat, lng: selectedPlace.location.lng, altitude: 0 }
      : { lat: cur.lat, lng: cur.lng, altitude: cur.altitude };

    setIsOrbiting(true);
    try {
      ref.flyCameraAround({
        camera: {
          center: focusCenter,
          range: Math.min(cur.range, 1600),
          tilt: Math.max(55, Math.min(72, cur.tilt || 62)),
          heading: cur.heading,
        },
        durationMillis: 16000,
        rounds: 1,
      });
    } catch (err) {
      console.warn('3D orbit failed:', err);
      setIsOrbiting(false);
    }
  }, [isOrbiting, selectedPlace]);

  const handleRouteFocus = useCallback((center: LatLngPoint, range: number) => {
    const ref = map3dRef.current;
    if (!ref) return;
    try {
      ref.flyCameraTo({
        endCamera: {
          center: { lat: center.lat, lng: center.lng, altitude: 0 },
          range,
          tilt: 55,
          heading: 0,
        },
        durationMillis: 1200,
      });
    } catch {
      // Ignore if map3d not ready yet
    }
  }, []);

  if (!webglSupported || map3dError) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-100 p-6">
        <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center space-y-3 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">
            Mode 3D Tidak Tersedia di Perangkat Ini
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Peta Fotorealistis 3D memerlukan dukungan akselerasi grafis WebGL2 pada browser Anda. Anda tetap dapat menggunakan seluruh fitur pada Mode 2D.
          </p>
          <button
            type="button"
            onClick={() => onMapDimensionChange('2d')}
            className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors"
          >
            Kembali ke Mode 2D
          </button>
        </div>
      </div>
    );
  }

  const unselectedPlaces = selectedPlace
    ? places.filter((p) => p.id !== selectedPlace.id)
    : places;

  return (
    <div className="relative w-full h-full bg-slate-900">
      <Map3D
        ref={map3dRef}
        mode={map3dStyle === 'HYBRID' ? MapMode.HYBRID : MapMode.SATELLITE}
        gestureHandling={GestureHandling.GREEDY}
        defaultCenter={{
          lat: initialCenter.lat,
          lng: initialCenter.lng,
          altitude: 0,
        }}
        defaultRange={1600}
        defaultTilt={60}
        defaultHeading={0}
        defaultRoll={0}
        onCameraChanged={handleCameraChanged}
        onClick={handleMapClick}
        onAnimationEnd={() => setIsOrbiting(false)}
        onError={() => setMap3dError(true)}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        className="block w-full h-full"
      >
        {/* Discovered Places 3D Markers */}
        {unselectedPlaces.map((place, idx) => (
          <Marker3D
            key={place.id}
            position={{
              lat: place.location.lat,
              lng: place.location.lng,
              altitude: 20,
            }}
            altitudeMode="RELATIVE_TO_GROUND"
            extruded={true}
            title={place.displayName}
            onClick={() => onSelectPlace(place)}
          >
            <Pin
              background="#0f172a"
              borderColor="#ffffff"
              glyphColor="#ffffff"
              glyphText={String(idx + 1)}
              scale={0.95}
            />
          </Marker3D>
        ))}

        {/* Selected Place 3D Marker + Popover */}
        {selectedPlace && (
          <>
            <Marker3D
              ref={handleSelectedMarkerRef}
              position={{
                lat: selectedPlace.location.lat,
                lng: selectedPlace.location.lng,
                altitude: 30,
              }}
              altitudeMode="RELATIVE_TO_GROUND"
              extruded={true}
              title={selectedPlace.displayName}
              onClick={() => onSelectPlace(selectedPlace)}
            >
              <Pin
                background="#1d4ed8"
                borderColor="#1e3a8a"
                glyphColor="#ffffff"
                scale={1.15}
              />
            </Marker3D>

            {selectedMarkerEl && (
              <Popover
                open
                anchor={selectedMarkerEl}
                onClose={onCloseInfoWindow}
                headerContent={
                  <span className="text-sm font-semibold text-slate-900">
                    {selectedPlace.displayName}
                  </span>
                }
              >
                <div className="space-y-1.5 max-w-[240px] text-slate-700">
                  {(selectedPlace.rating != null ||
                    selectedPlace.primaryTypeDisplayName) && (
                    <div className="flex items-center gap-1.5 text-xs">
                      {selectedPlace.rating != null && (
                        <span className="inline-flex items-center gap-0.5 font-semibold text-slate-900 tabular-nums">
                          <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                          {selectedPlace.rating.toFixed(1)}
                        </span>
                      )}
                      {selectedPlace.rating != null &&
                        selectedPlace.primaryTypeDisplayName && (
                          <span aria-hidden="true">·</span>
                        )}
                      {selectedPlace.primaryTypeDisplayName && (
                        <span className="truncate">
                          {selectedPlace.primaryTypeDisplayName}
                        </span>
                      )}
                    </div>
                  )}
                  {selectedPlace.formattedAddress && (
                    <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                      {selectedPlace.formattedAddress}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => onRouteToPlace(selectedPlace)}
                    className="pt-0.5 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    <span>Rute ke sini</span>
                  </button>
                </div>
              </Popover>
            )}
          </>
        )}

        {/* User Geolocation 3D Marker */}
        {userLocation && (
          <Marker3D
            position={{ lat: userLocation.lat, lng: userLocation.lng, altitude: 16 }}
            altitudeMode="RELATIVE_TO_GROUND"
            extruded={true}
            label="Lokasi Saya"
          >
            <Pin background="#2563eb" borderColor="#ffffff" glyphColor="#ffffff" scale={0.9} />
          </Marker3D>
        )}

        {/* Imported GIS Layers in 3D */}
        <GisLayers3D layers={gisLayers} />

        {/* 3D Route Layer */}
        <Route3DLayer
          origin={routeOrigin}
          destination={routeDestination}
          travelMode={travelMode}
          retryNonce={routeRetryNonce}
          onLoadingChange={onRouteLoadingChange}
          onErrorChange={onRouteErrorChange}
          onRouteSummaryChange={onRouteSummaryChange}
          onRouteFocus={handleRouteFocus}
        />

        {/* 3D Distance & Area Measurement Layer */}
        <Measure3DLayer
          isActive={isMeasureActive}
          mode={measureMode}
          points={measurePoints}
          onMetricsChange={onMeasureMetricsChange}
        />
      </Map3D>

      {/* Single Compact Bottom-Right 3D Camera Controls */}
      <div className="absolute bottom-4 right-3 z-10 flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={handleToggleOrbit}
          className={`h-8 px-3 rounded-lg border shadow-sm text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            isOrbiting
              ? 'bg-blue-700 border-blue-800 text-white hover:bg-blue-800'
              : 'bg-white/95 backdrop-blur-sm border-slate-200 text-slate-800 hover:bg-white'
          }`}
        >
          {isOrbiting ? (
            <>
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Hentikan Orbit</span>
            </>
          ) : (
            <>
              <Orbit className="h-3.5 w-3.5" />
              <span>Orbit 360°</span>
            </>
          )}
        </button>

        {/* Tilt Presets */}
        <div
          className="inline-flex items-center p-1 rounded-lg bg-white/95 backdrop-blur-sm border border-slate-200 shadow-sm"
          role="group"
          aria-label="Sudut kemiringan kamera 3D"
        >
          {[
            { label: 'Atas', tilt: 0 },
            { label: '60°', tilt: 60 },
            { label: '75°', tilt: 75 },
          ].map((preset) => {
            const isNear = Math.abs(cameraState.tilt - preset.tilt) < 8;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => flyToCameraPatch({ tilt: preset.tilt })}
                className={`h-7 px-2 rounded-md text-[11px] font-medium tabular-nums transition-colors whitespace-nowrap ${
                  isNear
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Heading & Zoom Controls */}
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-white/95 backdrop-blur-sm border border-slate-200 shadow-sm">
          <button
            type="button"
            onClick={() =>
              flyToCameraPatch({ heading: cameraState.heading - 45 })
            }
            title="Putar kamera ke kiri 45°"
            aria-label="Putar kamera ke kiri"
            className="h-7 w-7 rounded-md hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => flyToCameraPatch({ heading: 0 })}
            title="Hadapkan ke Utara (0°)"
            aria-label="Hadapkan kamera ke Utara"
            className="h-7 w-7 rounded-md hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors"
          >
            <Compass className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              flyToCameraPatch({ heading: cameraState.heading + 45 })
            }
            title="Putar kamera ke kanan 45°"
            aria-label="Putar kamera ke kanan"
            className="h-7 w-7 rounded-md hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>

          <span className="h-4 w-px bg-slate-200 mx-0.5" aria-hidden="true" />

          <button
            type="button"
            onClick={() =>
              flyToCameraPatch({ range: Math.round(cameraState.range * 0.65) })
            }
            title="Perdekat kamera 3D"
            aria-label="Perdekat kamera"
            className="h-7 w-7 rounded-md hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              flyToCameraPatch({ range: Math.round(cameraState.range * 1.45) })
            }
            title="Perjauh kamera 3D"
            aria-label="Perjauh kamera"
            className="h-7 w-7 rounded-md hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
