import { useEffect, useRef } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  RouteEndpoint,
  RouteStepItem,
  RouteSummaryData,
  RouteTravelMode,
  formatDistance,
  formatDuration,
  notifyQuotaExceededIfRelevant,
} from '../types/maps';

interface RouteLayerProps {
  origin: RouteEndpoint | null;
  destination: RouteEndpoint | null;
  travelMode: RouteTravelMode;
  retryNonce: number;
  onLoadingChange: (loading: boolean) => void;
  onErrorChange: (error: string | null) => void;
  onRouteSummaryChange: (summary: RouteSummaryData | null) => void;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function serializeEndpoint(ep: RouteEndpoint | null): string {
  if (!ep) return '';
  return `${ep.location.lat.toFixed(6)},${ep.location.lng.toFixed(6)}`;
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

      const distMeters =
        typeof s.distanceMeters === 'number' ? s.distanceMeters : 0;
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

/**
 * Computes and renders routes on the active Google Map via Routes API
 * (`routesLib.Route.computeRoutes`), storing imperative polylines and
 * waypoint markers strictly in refs to prevent re-render loops.
 */
export function RouteLayer({
  origin,
  destination,
  travelMode,
  retryNonce,
  onLoadingChange,
  onErrorChange,
  onRouteSummaryChange,
}: RouteLayerProps) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const markersRef = useRef<google.maps.marker.AdvancedMarkerElement[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: ComputeRoutesPromise;
  } | null>(null);

  const originRef = useRef(origin);
  const destinationRef = useRef(destination);
  const onLoadingRef = useRef(onLoadingChange);
  const onErrorRef = useRef(onErrorChange);
  const onSummaryRef = useRef(onRouteSummaryChange);

  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destination;
    onLoadingRef.current = onLoadingChange;
    onErrorRef.current = onErrorChange;
    onSummaryRef.current = onRouteSummaryChange;
  });

  const clearOverlays = () => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    markersRef.current.forEach((m) => {
      m.map = null;
    });
    markersRef.current = [];
  };

  const originKey = serializeEndpoint(origin);
  const destinationKey = serializeEndpoint(destination);

  useEffect(() => {
    if (!originKey || !destinationKey) {
      clearOverlays();
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onSummaryRef.current(null);
      onErrorRef.current(null);
      onLoadingRef.current(false);
      return;
    }

    if (!routesLib || !map) {
      return;
    }

    const requestKey = `${originKey}->${destinationKey}:${travelMode}:${retryNonce}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      markersRef.current.forEach((m) => {
        if (m.map !== map) m.map = map;
      });
      onLoadingRef.current(false);
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      clearOverlays();
      lastFetchedKeyRef.current = null;

      const orig = originRef.current;
      const dest = destinationRef.current;
      if (!orig || !dest) return;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: orig.location.lat, lng: orig.location.lng },
        destination: { lat: dest.location.lat, lng: dest.location.lng },
        travelMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onErrorRef.current(null);
    onLoadingRef.current(true);

    activePromise
      .then(async ({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onLoadingRef.current(false);

        if (!routes || routes.length === 0) {
          onSummaryRef.current(null);
          onErrorRef.current(
            'Rute tidak ditemukan untuk moda transportasi yang dipilih. Coba ganti moda transportasi.'
          );
          return;
        }

        const primaryRoute = routes[0];

        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#1d4ed8',
            strokeOpacity: 0.92,
            strokeWeight: 6,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        try {
          const waypointMarkers = await primaryRoute.createWaypointAdvancedMarkers();
          if (!cancelled) {
            waypointMarkers.forEach((marker) => {
              marker.map = map;
            });
            markersRef.current = waypointMarkers;
          }
        } catch (markerErr) {
          console.warn('Could not create default waypoint markers:', markerErr);
        }

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, {
            top: 48,
            right: 48,
            bottom: 64,
            left: 48,
          });
        }

        const summary: RouteSummaryData = {
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
          steps: extractStepsFromRoute(primaryRoute),
        };
        onSummaryRef.current(summary);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        notifyQuotaExceededIfRelevant(err);
        onLoadingRef.current(false);
        onSummaryRef.current(null);
        console.error('Error computing routes:', err);
        onErrorRef.current(
          'Gagal menghitung rute untuk lokasi dan moda transportasi ini. Silakan coba pilihan lain.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destinationKey, travelMode, retryNonce]);

  useEffect(() => {
    return () => {
      clearOverlays();
    };
  }, []);

  return null;
}
