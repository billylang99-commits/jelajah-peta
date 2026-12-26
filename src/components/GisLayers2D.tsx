import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  useMap,
} from '@vis.gl/react-google-maps';
import { GisBounds, GisFeature, GisLayer, LatLngPoint } from '../types/maps';

export interface LayerFocusTarget {
  bounds: GisBounds;
  nonce: number;
}

interface SelectedGisFeatureState {
  layerName: string;
  layerColor: string;
  feature: GisFeature;
  position: LatLngPoint;
}

interface GisLayers2DProps {
  layers: GisLayer[];
  focusTarget: LayerFocusTarget | null;
  interactive: boolean;
  selectedFeatureId?: string | null;
  onSelectFeature?: (layerId: string, featureId: string | null) => void;
}

function getFeatureAnchor(feature: GisFeature): LatLngPoint | null {
  if (feature.geometry.type === 'Point') {
    return feature.geometry.coordinate;
  }
  if (feature.geometry.type === 'LineString' && feature.geometry.path.length > 0) {
    return feature.geometry.path[Math.floor(feature.geometry.path.length / 2)];
  }
  if (feature.geometry.type === 'Polygon' && feature.geometry.rings[0]?.length > 0) {
    const ring = feature.geometry.rings[0];
    let latSum = 0;
    let lngSum = 0;
    for (const pt of ring) {
      latSum += pt.lat;
      lngSum += pt.lng;
    }
    return { lat: latSum / ring.length, lng: lngSum / ring.length };
  }
  return null;
}

function formatGeometryLabel(type: GisFeature['geometry']['type']): string {
  if (type === 'Polygon') return 'Poligon';
  if (type === 'LineString') return 'Garis';
  return 'Titik';
}

export const GisLayers2D: React.FC<GisLayers2DProps> = ({
  layers,
  focusTarget,
  interactive,
  selectedFeatureId,
  onSelectFeature,
}) => {
  const map = useMap();
  const [selected, setSelected] = useState<SelectedGisFeatureState | null>(null);
  const overlaysRef = useRef<Array<google.maps.Polyline | google.maps.Polygon>>([]);
  const onSelectFeatureRef = useRef(onSelectFeature);
  useEffect(() => {
    onSelectFeatureRef.current = onSelectFeature;
  });

  // Fit map bounds when user clicks "Zoom ke Layer" or imports a new layer
  useEffect(() => {
    if (!map || !focusTarget) return;
    const { south, west, north, east } = focusTarget.bounds;
    const isSinglePoint =
      Math.abs(north - south) < 1e-6 && Math.abs(east - west) < 1e-6;
    if (isSinglePoint) {
      map.panTo({ lat: south, lng: west });
      map.setZoom(16);
      return;
    }
    const bounds = new google.maps.LatLngBounds(
      { lat: south, lng: west },
      { lat: north, lng: east }
    );
    map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
  }, [map, focusTarget]);

  // Render Polylines and Polygons imperatively in layer stacking order
  useEffect(() => {
    overlaysRef.current.forEach((ov) => ov.setMap(null));
    overlaysRef.current = [];

    if (!map) return;

    const created: Array<google.maps.Polyline | google.maps.Polygon> = [];
    const totalLayers = layers.length;

    layers.forEach((layer, layerIndex) => {
      if (!layer.visible) return;
      // Top layer in list renders with higher zIndex
      const zIndex = 10 + (totalLayers - layerIndex) * 5;

      for (const feature of layer.features) {
        const isHighlighted = selectedFeatureId === feature.id;

        if (feature.geometry.type === 'Polygon') {
          const poly = new google.maps.Polygon({
            paths: feature.geometry.rings,
            strokeColor: isHighlighted ? '#0f172a' : layer.color,
            strokeOpacity: isHighlighted ? 1 : Math.min(1, layer.opacity + 0.1),
            strokeWeight: isHighlighted ? 4 : 2.5,
            fillColor: layer.color,
            fillOpacity: isHighlighted
              ? Math.min(0.55, layer.opacity * 0.5)
              : Math.max(0.08, layer.opacity * 0.3),
            clickable: interactive,
            geodesic: true,
            zIndex: isHighlighted ? zIndex + 50 : zIndex,
            map,
          });
          if (interactive) {
            poly.addListener('click', (ev: google.maps.PolyMouseEvent) => {
              const pos = ev.latLng
                ? { lat: ev.latLng.lat(), lng: ev.latLng.lng() }
                : getFeatureAnchor(feature);
              if (pos) {
                setSelected({
                  layerName: layer.name,
                  layerColor: layer.color,
                  feature,
                  position: pos,
                });
                onSelectFeatureRef.current?.(layer.id, feature.id);
              }
            });
          }
          created.push(poly);
        } else if (feature.geometry.type === 'LineString') {
          const line = new google.maps.Polyline({
            path: feature.geometry.path,
            strokeColor: isHighlighted ? '#0f172a' : layer.color,
            strokeOpacity: isHighlighted ? 1 : layer.opacity,
            strokeWeight: isHighlighted ? 5.5 : 3.5,
            clickable: interactive,
            geodesic: true,
            zIndex: isHighlighted ? zIndex + 51 : zIndex + 1,
            map,
          });
          if (interactive) {
            line.addListener('click', (ev: google.maps.PolyMouseEvent) => {
              const pos = ev.latLng
                ? { lat: ev.latLng.lat(), lng: ev.latLng.lng() }
                : getFeatureAnchor(feature);
              if (pos) {
                setSelected({
                  layerName: layer.name,
                  layerColor: layer.color,
                  feature,
                  position: pos,
                });
                onSelectFeatureRef.current?.(layer.id, feature.id);
              }
            });
          }
          created.push(line);
        }
      }
    });

    overlaysRef.current = created;

    return () => {
      created.forEach((ov) => ov.setMap(null));
    };
  }, [map, layers, interactive, selectedFeatureId]);

  // Keep popup synchronized with latest feature edits or hide if deleted
  useEffect(() => {
    if (!selected) return;
    for (const l of layers) {
      if (!l.visible) continue;
      const found = l.features.find((f) => f.id === selected.feature.id);
      if (found) {
        if (found !== selected.feature || l.name !== selected.layerName) {
          setSelected((prev) =>
            prev ? { ...prev, layerName: l.name, feature: found } : null
          );
        }
        return;
      }
    }
    setSelected(null);
  }, [layers, selected]);

  // Render Point features via AdvancedMarker (capped at 400 visible markers for crisp frame rates)
  const pointItems = useMemo(() => {
    const items: Array<{
      layer: GisLayer;
      feature: GisFeature;
      coordinate: LatLngPoint;
      zIndex: number;
    }> = [];
    const total = layers.length;
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      if (!layer.visible) continue;
      const zIndex = 40 + (total - i) * 5;
      for (const feature of layer.features) {
        if (feature.geometry.type === 'Point') {
          items.push({
            layer,
            feature,
            coordinate: feature.geometry.coordinate,
            zIndex,
          });
          if (items.length >= 400) return items;
        }
      }
    }
    return items;
  }, [layers]);

  const selectedEntries = useMemo(() => {
    if (!selected) return [];
    return Object.entries(selected.feature.properties)
      .filter(([, val]) => val !== null && val !== '')
      .slice(0, 8);
  }, [selected]);

  return (
    <>
      {pointItems.map(({ layer, feature, coordinate, zIndex }) => {
        const isHighlighted = selectedFeatureId === feature.id;
        return (
          <AdvancedMarker
            key={feature.id}
            position={coordinate}
            title={`${layer.name} — ${feature.name}`}
            zIndex={isHighlighted ? zIndex + 60 : zIndex}
            onClick={
              interactive
                ? () => {
                    setSelected({
                      layerName: layer.name,
                      layerColor: layer.color,
                      feature,
                      position: coordinate,
                    });
                    onSelectFeatureRef.current?.(layer.id, feature.id);
                  }
                : undefined
            }
          >
            <span
              className={`block rounded-full border-2 border-white shadow-sm cursor-pointer transition-transform hover:scale-125 ${
                isHighlighted
                  ? 'h-4.5 w-4.5 ring-4 ring-slate-900/30 scale-125'
                  : 'h-3.5 w-3.5'
              }`}
              style={{
                backgroundColor: layer.color,
                opacity: isHighlighted ? 1 : layer.opacity,
              }}
            />
          </AdvancedMarker>
        );
      })}

      {selected && (
        <InfoWindow
          position={selected.position}
          onCloseClick={() => setSelected(null)}
          maxWidth={280}
          headerContent={
            <div className="pr-2 min-w-0">
              <div className="text-sm font-semibold text-slate-900 truncate">
                {selected.feature.name}
              </div>
              <div className="text-[11px] text-slate-500">
                {selected.layerName} · {formatGeometryLabel(selected.feature.geometry.type)}
              </div>
            </div>
          }
        >
          <div className="pt-0.5 pb-1 space-y-1.5">
            {selectedEntries.length > 0 ? (
              <dl className="divide-y divide-slate-100 text-xs">
                {selectedEntries.map(([key, value]) => (
                  <div
                    key={key}
                    className="py-1 flex items-baseline justify-between gap-3"
                  >
                    <dt className="text-slate-500 truncate max-w-[110px]">{key}</dt>
                    <dd className="text-slate-900 font-mono text-[11px] tabular-nums text-right break-all">
                      {String(value)}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-xs text-slate-500">
                Koordinat: {selected.position.lat.toFixed(5)},{' '}
                {selected.position.lng.toFixed(5)}
              </p>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
};
