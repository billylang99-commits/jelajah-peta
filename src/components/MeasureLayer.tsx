import React, { useEffect, useRef } from 'react';
import {
  AdvancedMarker,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  LatLngPoint,
  MeasureMetrics,
  MeasureMode,
  MeasurePoint,
} from '../types/maps';

interface MeasureLayerProps {
  isActive: boolean;
  isDrawing: boolean;
  mode: MeasureMode;
  points: MeasurePoint[];
  onAddPoint: (pt: LatLngPoint) => void;
  onMovePoint: (id: string, pt: LatLngPoint) => void;
  onMetricsChange: (metrics: MeasureMetrics) => void;
}

const EMPTY_METRICS: MeasureMetrics = {
  totalDistanceMeters: 0,
  perimeterMeters: 0,
  areaSquareMeters: 0,
  segmentDistancesMeters: [],
};

/**
 * Interactive vector measurement layer using Google Maps JavaScript API
 * `Polyline`, `Polygon`, `AdvancedMarker`, and `geometry.spherical`
 * (zero legacy DrawingManager usage).
 */
export const MeasureLayer: React.FC<MeasureLayerProps> = ({
  isActive,
  isDrawing,
  mode,
  points,
  onAddPoint,
  onMovePoint,
  onMetricsChange,
}) => {
  const map = useMap();
  const geometryLib = useMapsLibrary('geometry');

  const polylineRef = useRef<google.maps.Polyline | null>(null);
  const polygonRef = useRef<google.maps.Polygon | null>(null);
  const previewLineRef = useRef<google.maps.Polyline | null>(null);

  const onAddPointRef = useRef(onAddPoint);
  const onMetricsChangeRef = useRef(onMetricsChange);
  const pointsRef = useRef(points);
  const modeRef = useRef(mode);

  useEffect(() => {
    onAddPointRef.current = onAddPoint;
    onMetricsChangeRef.current = onMetricsChange;
    pointsRef.current = points;
    modeRef.current = mode;
  });

  // Compute live geodesic distance, perimeter, segment lengths, and polygon area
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

  // Render vector Polyline / Polygon overlays via refs
  useEffect(() => {
    if (!map) return;

    const path = points.map((p) => ({ lat: p.lat, lng: p.lng }));

    if (!isActive || points.length === 0) {
      polylineRef.current?.setMap(null);
      polygonRef.current?.setMap(null);
      previewLineRef.current?.setMap(null);
      return;
    }

    if (mode === 'distance') {
      polygonRef.current?.setMap(null);
      if (!polylineRef.current) {
        polylineRef.current = new google.maps.Polyline({
          geodesic: true,
          strokeColor: '#0f766e',
          strokeOpacity: 0.95,
          strokeWeight: 3.5,
          clickable: false,
        });
      }
      polylineRef.current.setPath(path);
      polylineRef.current.setMap(map);
    } else {
      if (points.length >= 3) {
        polylineRef.current?.setMap(null);
        if (!polygonRef.current) {
          polygonRef.current = new google.maps.Polygon({
            geodesic: true,
            strokeColor: '#0f766e',
            strokeOpacity: 0.95,
            strokeWeight: 2.5,
            fillColor: '#14b8a6',
            fillOpacity: 0.22,
            clickable: false,
          });
        }
        polygonRef.current.setPath(path);
        polygonRef.current.setMap(map);
      } else {
        polygonRef.current?.setMap(null);
        if (!polylineRef.current) {
          polylineRef.current = new google.maps.Polyline({
            geodesic: true,
            strokeColor: '#0f766e',
            strokeOpacity: 0.95,
            strokeWeight: 3,
            clickable: false,
          });
        }
        polylineRef.current.setPath(path);
        polylineRef.current.setMap(map);
      }
    }
  }, [map, isActive, mode, points]);

  // Attach map click & mousemove listeners only when actively measuring
  useEffect(() => {
    if (!map) return;

    if (!isActive || !isDrawing) {
      map.setOptions({ draggableCursor: null });
      previewLineRef.current?.setMap(null);
      return;
    }

    map.setOptions({ draggableCursor: 'crosshair' });

    const clickListener = map.addListener(
      'click',
      (ev: google.maps.MapMouseEvent) => {
        if (!ev.latLng) return;
        onAddPointRef.current({
          lat: ev.latLng.lat(),
          lng: ev.latLng.lng(),
        });
      }
    );

    const moveListener = map.addListener(
      'mousemove',
      (ev: google.maps.MapMouseEvent) => {
        if (!ev.latLng) return;
        const currentPoints = pointsRef.current;
        if (currentPoints.length === 0) {
          previewLineRef.current?.setMap(null);
          return;
        }

        const lastPt = currentPoints[currentPoints.length - 1];
        const cursorPt = { lat: ev.latLng.lat(), lng: ev.latLng.lng() };
        const previewPath =
          modeRef.current === 'area' && currentPoints.length >= 2
            ? [
                { lat: lastPt.lat, lng: lastPt.lng },
                cursorPt,
                { lat: currentPoints[0].lat, lng: currentPoints[0].lng },
              ]
            : [{ lat: lastPt.lat, lng: lastPt.lng }, cursorPt];

        if (!previewLineRef.current) {
          previewLineRef.current = new google.maps.Polyline({
            geodesic: true,
            strokeColor: '#0f766e',
            strokeOpacity: 0,
            strokeWeight: 2,
            clickable: false,
            icons: [
              {
                icon: {
                  path: 'M 0,-1 0,1',
                  strokeOpacity: 0.75,
                  strokeColor: '#0f766e',
                  scale: 3,
                },
                offset: '0',
                repeat: '12px',
              },
            ],
          });
        }

        previewLineRef.current.setPath(previewPath);
        previewLineRef.current.setMap(map);
      }
    );

    return () => {
      google.maps.event.removeListener(clickListener);
      google.maps.event.removeListener(moveListener);
      map.setOptions({ draggableCursor: null });
      previewLineRef.current?.setMap(null);
    };
  }, [map, isActive, isDrawing]);

  // Cleanup imperative overlays on unmount
  useEffect(() => {
    return () => {
      polylineRef.current?.setMap(null);
      polygonRef.current?.setMap(null);
      previewLineRef.current?.setMap(null);
    };
  }, []);

  if (!isActive || points.length === 0) return null;

  return (
    <>
      {points.map((pt, idx) => (
        <AdvancedMarker
          key={pt.id}
          position={{ lat: pt.lat, lng: pt.lng }}
          draggable={true}
          zIndex={120 + idx}
          title={`Titik ${idx + 1} (seret untuk menyesuaikan posisi)`}
          onDrag={(ev) => {
            if (!ev.latLng) return;
            onMovePoint(pt.id, {
              lat: ev.latLng.lat(),
              lng: ev.latLng.lng(),
            });
          }}
          onDragEnd={(ev) => {
            if (!ev.latLng) return;
            onMovePoint(pt.id, {
              lat: ev.latLng.lat(),
              lng: ev.latLng.lng(),
            });
          }}
        >
          <div className="h-6 w-6 rounded-full bg-teal-700 text-white border-2 border-white shadow-md flex items-center justify-center text-[11px] font-semibold tabular-nums cursor-grab active:cursor-grabbing hover:scale-110 transition-transform">
            {idx + 1}
          </div>
        </AdvancedMarker>
      ))}
    </>
  );
};
