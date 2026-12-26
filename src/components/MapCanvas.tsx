import React, { useCallback, useEffect } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  MapCameraChangedEvent,
  Pin,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import { Navigation, Star } from 'lucide-react';
import {
  GisLayer,
  LatLngPoint,
  MapColorMode,
  MapStyleMode,
  MeasureMetrics,
  MeasureMode,
  MeasurePoint,
  PlaceSummary,
  RouteEndpoint,
  RouteSummaryData,
  RouteTravelMode,
} from '../types/maps';
import { RouteLayer } from './RouteLayer';
import { MeasureLayer } from './MeasureLayer';
import { GisLayers2D, LayerFocusTarget } from './GisLayers2D';

export interface CameraTarget {
  center: LatLngPoint;
  zoom?: number;
  viewport?: google.maps.LatLngBounds | null;
  nonce: number;
}

interface MapViewportBridgeProps {
  cameraTarget: CameraTarget | null;
  places: PlaceSummary[];
  placesBoundsNonce: number;
}

const MapViewportBridge: React.FC<MapViewportBridgeProps> = ({
  cameraTarget,
  places,
  placesBoundsNonce,
}) => {
  const map = useMap();

  useEffect(() => {
    if (!map || !cameraTarget) return;
    if (cameraTarget.viewport) {
      map.fitBounds(cameraTarget.viewport, {
        top: 48,
        right: 48,
        bottom: 48,
        left: 48,
      });
    } else {
      map.panTo(cameraTarget.center);
      if (cameraTarget.zoom != null) {
        map.setZoom(cameraTarget.zoom);
      }
    }
  }, [map, cameraTarget]);

  useEffect(() => {
    if (!map || placesBoundsNonce === 0 || places.length === 0) return;
    if (places.length === 1) {
      if (places[0].viewport) {
        map.fitBounds(places[0].viewport);
      } else {
        map.panTo(places[0].location);
        map.setZoom(15);
      }
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    places.forEach((p) => bounds.extend(p.location));
    map.fitBounds(bounds, { top: 48, right: 48, bottom: 56, left: 48 });
  }, [map, places, placesBoundsNonce]);

  return null;
};

interface SelectedPlaceMarkerProps {
  place: PlaceSummary;
  onClose: () => void;
  onRouteToPlace: (place: PlaceSummary) => void;
}

const SelectedPlaceMarker: React.FC<SelectedPlaceMarkerProps> = ({
  place,
  onClose,
  onRouteToPlace,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={place.location}
        title={place.displayName}
        zIndex={100}
      >
        <Pin
          background="#1d4ed8"
          borderColor="#1e3a8a"
          glyphColor="#ffffff"
          scale={1.15}
        />
      </AdvancedMarker>

      {marker && (
        <InfoWindow
          anchor={marker}
          onCloseClick={onClose}
          maxWidth={270}
          headerContent={
            <span className="text-sm font-semibold text-slate-900 pr-2">
              {place.displayName}
            </span>
          }
        >
          <div className="space-y-2 pt-0.5 pb-1">
            {(place.rating != null || place.primaryTypeDisplayName) && (
              <div className="flex items-center gap-1.5 text-xs text-slate-600">
                {place.rating != null && (
                  <span className="inline-flex items-center gap-0.5 font-semibold text-slate-900 tabular-nums">
                    <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                    {place.rating.toFixed(1)}
                  </span>
                )}
                {place.rating != null && place.primaryTypeDisplayName && (
                  <span aria-hidden="true">·</span>
                )}
                {place.primaryTypeDisplayName && (
                  <span className="truncate">{place.primaryTypeDisplayName}</span>
                )}
              </div>
            )}
            {place.formattedAddress && (
              <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                {place.formattedAddress}
              </p>
            )}
            <button
              type="button"
              onClick={() => onRouteToPlace(place)}
              className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900 transition-colors"
            >
              <Navigation className="h-3.5 w-3.5" />
              <span>Rute ke sini</span>
            </button>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

interface MapCanvasProps {
  initialCenter: LatLngPoint;
  initialZoom: number;
  cameraTarget: CameraTarget | null;
  places: PlaceSummary[];
  placesBoundsNonce: number;
  selectedPlace: PlaceSummary | null;
  userLocation: LatLngPoint | null;
  mapStyle: MapStyleMode;
  colorMode: MapColorMode;
  routeOrigin: RouteEndpoint | null;
  routeDestination: RouteEndpoint | null;
  travelMode: RouteTravelMode;
  routeRetryNonce: number;
  gisLayers: GisLayer[];
  layerFocusTarget: LayerFocusTarget | null;
  selectedGisFeatureId?: string | null;
  onSelectGisFeature?: (layerId: string, featureId: string | null) => void;
  onCameraCenterChange: (center: LatLngPoint) => void;
  onSelectPlace: (place: PlaceSummary) => void;
  onCloseInfoWindow: () => void;
  onRouteToPlace: (place: PlaceSummary) => void;
  onRouteLoadingChange: (loading: boolean) => void;
  onRouteErrorChange: (error: string | null) => void;
  onRouteSummaryChange: (summary: RouteSummaryData | null) => void;
  isMeasureActive: boolean;
  isMeasureDrawing: boolean;
  measureMode: MeasureMode;
  measurePoints: MeasurePoint[];
  onAddMeasurePoint: (pt: LatLngPoint) => void;
  onMoveMeasurePoint: (id: string, pt: LatLngPoint) => void;
  onMeasureMetricsChange: (metrics: MeasureMetrics) => void;
}

export const MapCanvas: React.FC<MapCanvasProps> = ({
  initialCenter,
  initialZoom,
  cameraTarget,
  places,
  placesBoundsNonce,
  selectedPlace,
  userLocation,
  mapStyle,
  colorMode,
  routeOrigin,
  routeDestination,
  travelMode,
  routeRetryNonce,
  gisLayers,
  layerFocusTarget,
  selectedGisFeatureId,
  onSelectGisFeature,
  onCameraCenterChange,
  onSelectPlace,
  onCloseInfoWindow,
  onRouteToPlace,
  onRouteLoadingChange,
  onRouteErrorChange,
  onRouteSummaryChange,
  isMeasureActive,
  isMeasureDrawing,
  measureMode,
  measurePoints,
  onAddMeasurePoint,
  onMoveMeasurePoint,
  onMeasureMetricsChange,
}) => {
  const handleCameraChanged = useCallback(
    (ev: MapCameraChangedEvent) => {
      const c = ev.detail.center;
      if (c && Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
        onCameraCenterChange({ lat: c.lat, lng: c.lng });
      }
    },
    [onCameraCenterChange]
  );

  const unselectedPlaces = selectedPlace
    ? places.filter((p) => p.id !== selectedPlace.id)
    : places;

  return (
    <div className="relative w-full h-full">
      <GoogleMap
        defaultCenter={initialCenter}
        defaultZoom={initialZoom}
        mapId="DEMO_MAP_ID"
        mapTypeId={mapStyle}
        colorScheme={colorMode}
        gestureHandling="greedy"
        mapTypeControl={false}
        streetViewControl={true}
        fullscreenControl={false}
        zoomControl={true}
        onCameraChanged={handleCameraChanged}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        className="w-full h-full"
      >
        <MapViewportBridge
          cameraTarget={cameraTarget}
          places={places}
          placesBoundsNonce={placesBoundsNonce}
        />

        {/* Imported GIS Layers */}
        <GisLayers2D
          layers={gisLayers}
          focusTarget={layerFocusTarget}
          interactive={!(isMeasureActive && isMeasureDrawing)}
          selectedFeatureId={selectedGisFeatureId}
          onSelectFeature={onSelectGisFeature}
        />

        {/* Discovered Places Advanced Markers */}
        {unselectedPlaces.map((place, idx) => (
          <AdvancedMarker
            key={place.id}
            position={place.location}
            title={place.displayName}
            onClick={() => onSelectPlace(place)}
          >
            <div className="h-7 min-w-7 px-1.5 rounded-full bg-slate-900 text-white border-2 border-white shadow-md flex items-center justify-center text-[11px] font-semibold tabular-nums hover:bg-blue-700 transition-colors cursor-pointer">
              {idx + 1}
            </div>
          </AdvancedMarker>
        ))}

        {/* Highlighted Selected Place Marker + Anchored InfoWindow */}
        {selectedPlace && (
          <SelectedPlaceMarker
            place={selectedPlace}
            onClose={onCloseInfoWindow}
            onRouteToPlace={onRouteToPlace}
          />
        )}

        {/* Explicit User Geolocation Marker */}
        {userLocation && (
          <AdvancedMarker
            position={userLocation}
            title="Lokasi Saya"
            zIndex={90}
          >
            <div className="h-4 w-4 rounded-full bg-blue-600 border-2 border-white shadow-md ring-4 ring-blue-600/25" />
          </AdvancedMarker>
        )}

        {/* Active Routes API Overlay */}
        <RouteLayer
          origin={routeOrigin}
          destination={routeDestination}
          travelMode={travelMode}
          retryNonce={routeRetryNonce}
          onLoadingChange={onRouteLoadingChange}
          onErrorChange={onRouteErrorChange}
          onRouteSummaryChange={onRouteSummaryChange}
        />

        {/* Interactive Distance & Area Measurement Layer */}
        <MeasureLayer
          isActive={isMeasureActive}
          isDrawing={isMeasureDrawing}
          mode={measureMode}
          points={measurePoints}
          onAddPoint={onAddMeasurePoint}
          onMovePoint={onMoveMeasurePoint}
          onMetricsChange={onMeasureMetricsChange}
        />
      </GoogleMap>
    </div>
  );
};
