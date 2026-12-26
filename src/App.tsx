import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  useApiLoadingStatus,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Compass,
  Crosshair,
  Layers,
  Loader2,
  Map as MapIcon,
  Moon,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  Ruler,
  Search,
  Sun,
  Table2,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  CITY_PRESETS,
  CityPreset,
  GisFeature,
  GisLayer,
  LatLngPoint,
  Map3DStyleMode,
  MapColorMode,
  MapDimension,
  MapStyleMode,
  MeasureMetrics,
  MeasureMode,
  MeasurePoint,
  PlaceSummary,
  RouteEndpoint,
  RouteSummaryData,
  RouteTravelMode,
  SidebarTab,
  formatAreaPrimary,
  formatDistance,
  normalizePlace,
  notifyQuotaExceededIfRelevant,
} from './types/maps';
import { CategoryOption, ExplorePanel } from './components/ExplorePanel';
import { RoutePanel } from './components/RoutePanel';
import { MeasurePanel } from './components/MeasurePanel';
import { LayersPanel } from './components/LayersPanel';
import { AttributeTableDrawer } from './components/AttributeTableDrawer';
import { GroundingPanel } from './components/GroundingPanel';
import { CameraTarget, MapCanvas } from './components/MapCanvas';
import { Map3DCanvas } from './components/Map3DCanvas';
import { LayerFocusTarget } from './components/GisLayers2D';
import {
  ParsedLayerDraft,
  buildSampleGisLayer,
  computeFeaturesBounds,
  createGisLayerFromDraft,
  extractPrimaryPointsForMeasure,
} from './utils/gisImport';
import { buildDefaultLayerName } from './utils/gisExport';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

const DEFAULT_CITY = CITY_PRESETS[0];

const MAP_STYLE_OPTIONS: Array<{ id: MapStyleMode; label: string }> = [
  { id: 'roadmap', label: 'Peta' },
  { id: 'satellite', label: 'Satelit' },
  { id: 'terrain', label: 'Medan' },
];

const STYLE_3D_OPTIONS: Array<{ id: Map3DStyleMode; label: string }> = [
  { id: 'HYBRID', label: 'Hibrida' },
  { id: 'SATELLITE', label: 'Satelit' },
];

const TOOL_ITEMS: Array<{
  id: SidebarTab;
  label: string;
  panelTitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'explore', label: 'Jelajah', panelTitle: 'Jelajah Tempat', icon: Search },
  { id: 'route', label: 'Rute', panelTitle: 'Rencanakan Rute', icon: Navigation },
  { id: 'measure', label: 'Ukur', panelTitle: 'Ukur Jarak & Luas', icon: Ruler },
  { id: 'layers', label: 'Layer', panelTitle: 'Layer GIS', icon: Layers },
  { id: 'ask', label: 'Tanya', panelTitle: 'Tanya Area Peta', icon: Compass },
];

const WorkspaceContent: React.FC = () => {
  const apiStatus = useApiLoadingStatus();
  const placesLib = useMapsLibrary('places');

  const [activeCity, setActiveCity] = useState<CityPreset>(DEFAULT_CITY);
  const [activeTab, setActiveTab] = useState<SidebarTab>('explore');
  const [isDrawerOpen, setIsDrawerOpen] = useState(true);
  const [mobileView, setMobileView] = useState<'map' | 'panel'>('map');

  // Map viewport & display state
  const [liveCenter, setLiveCenter] = useState<LatLngPoint>(DEFAULT_CITY.center);
  const [cameraTarget, setCameraTarget] = useState<CameraTarget | null>(null);
  const [mapDimension, setMapDimension] = useState<MapDimension>('2d');
  const [mapStyle, setMapStyle] = useState<MapStyleMode>('roadmap');
  const [map3dStyle, setMap3dStyle] = useState<Map3DStyleMode>('HYBRID');
  const [colorMode, setColorMode] = useState<MapColorMode>('LIGHT');
  const [camera3dTelemetry, setCamera3dTelemetry] = useState({ tilt: 60, range: 1600 });
  const [userLocation, setUserLocation] = useState<LatLngPoint | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);

  // Explore / Places API (New) state
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [places, setPlaces] = useState<PlaceSummary[]>([]);
  const [placesBoundsNonce, setPlacesBoundsNonce] = useState(0);
  const [selectedPlace, setSelectedPlace] = useState<PlaceSummary | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const detailsReqIdRef = useRef(0);

  // Routes API state
  const [originText, setOriginText] = useState('');
  const [destinationText, setDestinationText] = useState('');
  const [routeOrigin, setRouteOrigin] = useState<RouteEndpoint | null>(null);
  const [routeDestination, setRouteDestination] = useState<RouteEndpoint | null>(null);
  const [travelMode, setTravelMode] = useState<RouteTravelMode>('DRIVING');
  const [routeSummary, setRouteSummary] = useState<RouteSummaryData | null>(null);
  const [isRouting, setIsRouting] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeRetryNonce, setRouteRetryNonce] = useState(0);

  // Distance & Area Measurement state
  const [measureMode, setMeasureMode] = useState<MeasureMode>('distance');
  const [measurePoints, setMeasurePoints] = useState<MeasurePoint[]>([]);
  const [isMeasureDrawing, setIsMeasureDrawing] = useState(true);
  const [measureMetrics, setMeasureMetrics] = useState<MeasureMetrics>({
    totalDistanceMeters: 0,
    perimeterMeters: 0,
    areaSquareMeters: 0,
    segmentDistancesMeters: [],
  });
  const measureIdCounterRef = useRef(0);

  // Imported GIS Layers & Attribute Table state
  const [gisLayers, setGisLayers] = useState<GisLayer[]>([]);
  const [layerFocusTarget, setLayerFocusTarget] = useState<LayerFocusTarget | null>(null);
  const [attributeTableLayerId, setAttributeTableLayerId] = useState<string | null>(null);
  const [selectedGisFeatureId, setSelectedGisFeatureId] = useState<string | null>(null);
  const layerColorCounterRef = useRef(0);

  const selectTool = useCallback((tab: SidebarTab) => {
    setActiveTab((prev) => {
      if (prev === tab && isDrawerOpen) {
        return prev;
      }
      return tab;
    });
    setIsDrawerOpen(true);
    setMobileView('panel');
    if (tab === 'measure') {
      setIsMeasureDrawing(true);
    }
  }, [isDrawerOpen]);

  const jumpToCity = useCallback((city: CityPreset) => {
    setActiveCity(city);
    setLiveCenter(city.center);
    setCameraTarget({
      center: city.center,
      zoom: city.zoom,
      nonce: Date.now(),
    });
    setGeoNotice(null);
  }, []);

  const fetchRichPlaceDetails = useCallback(
    async (basePlace: PlaceSummary) => {
      if (!placesLib || basePlace.detailsLoaded || !basePlace.id) return;
      const reqId = ++detailsReqIdRef.current;
      setIsLoadingDetails(true);

      try {
        const placeObj = new placesLib.Place({ id: basePlace.id });
        await placeObj.fetchFields({
          fields: [
            'id',
            'displayName',
            'formattedAddress',
            'location',
            'viewport',
            'rating',
            'userRatingCount',
            'primaryTypeDisplayName',
            'businessStatus',
            'photos',
            'googleMapsURI',
            'websiteURI',
            'nationalPhoneNumber',
            'editorialSummary',
            'regularOpeningHours',
            'reviews',
          ],
        });
        if (reqId !== detailsReqIdRef.current) return;
        const enriched = normalizePlace(placeObj, true);
        if (enriched) {
          setSelectedPlace(enriched);
          setPlaces((prev) =>
            prev.map((item) => (item.id === enriched.id ? enriched : item))
          );
        }
      } catch (err: unknown) {
        notifyQuotaExceededIfRelevant(err);
        console.error('Failed to load extra place fields:', err);
      } finally {
        if (reqId === detailsReqIdRef.current) {
          setIsLoadingDetails(false);
        }
      }
    },
    [placesLib]
  );

  const handleSelectPlace = useCallback(
    (place: PlaceSummary) => {
      setSelectedPlace(place);
      setActiveTab('explore');
      setIsDrawerOpen(true);
      setCameraTarget({
        center: place.location,
        zoom: 16,
        viewport: place.viewport ?? null,
        nonce: Date.now(),
      });
      if (!place.detailsLoaded) {
        void fetchRichPlaceDetails(place);
      }
    },
    [fetchRichPlaceDetails]
  );

  const handleAutocompleteSelect = useCallback((place: PlaceSummary) => {
    setActiveCategory(null);
    setSearchError(null);
    setPlaces([place]);
    setSelectedPlace(place);
    setCameraTarget({
      center: place.location,
      zoom: 16,
      viewport: place.viewport ?? null,
      nonce: Date.now(),
    });
  }, []);

  const handleTextSearch = useCallback(
    async (queryText: string) => {
      if (!placesLib) return;
      const trimmed = queryText.trim();
      if (!trimmed) return;

      setActiveTab('explore');
      setIsDrawerOpen(true);
      setActiveCategory(null);
      setSelectedPlace(null);
      setSearchError(null);
      setIsSearching(true);

      try {
        const { places: found } = await placesLib.Place.searchByText({
          textQuery: trimmed,
          fields: [
            'id',
            'displayName',
            'formattedAddress',
            'location',
            'viewport',
            'rating',
            'userRatingCount',
            'primaryTypeDisplayName',
            'businessStatus',
            'photos',
            'googleMapsURI',
          ],
          locationBias: {
            center: { lat: liveCenter.lat, lng: liveCenter.lng },
            radius: 10000,
          },
          language: 'id',
          maxResultCount: 10,
        });

        const normalized = (found ?? [])
          .map((p) => normalizePlace(p, false))
          .filter((p): p is PlaceSummary => p !== null);

        setPlaces(normalized);
        if (normalized.length > 0) {
          setPlacesBoundsNonce((n) => n + 1);
          if (normalized.length === 1) {
            handleSelectPlace(normalized[0]);
          }
        } else {
          setSearchError(`Tidak ditemukan lokasi yang cocok untuk "${trimmed}".`);
        }
      } catch (err: unknown) {
        notifyQuotaExceededIfRelevant(err);
        console.error('searchByText failed:', err);
        setPlaces([]);
        setSearchError('Tidak dapat memuat hasil pencarian saat ini. Coba lagi nanti.');
      } finally {
        setIsSearching(false);
      }
    },
    [placesLib, liveCenter, handleSelectPlace]
  );

  const handleCategorySearch = useCallback(
    async (category: CategoryOption) => {
      if (!placesLib) return;

      setActiveCategory(category.id);
      setSelectedPlace(null);
      setSearchError(null);
      setIsSearching(true);

      try {
        const { places: found } = await placesLib.Place.searchNearby({
          fields: [
            'id',
            'displayName',
            'formattedAddress',
            'location',
            'viewport',
            'rating',
            'userRatingCount',
            'primaryTypeDisplayName',
            'businessStatus',
            'photos',
            'googleMapsURI',
          ],
          locationRestriction: {
            center: { lat: liveCenter.lat, lng: liveCenter.lng },
            radius: 2500,
          },
          includedPrimaryTypes: [category.primaryType],
          maxResultCount: 10,
          rankPreference: placesLib.SearchNearbyRankPreference.POPULARITY,
          language: 'id',
        });

        const normalized = (found ?? [])
          .map((p) => normalizePlace(p, false))
          .filter((p): p is PlaceSummary => p !== null);

        setPlaces(normalized);
        if (normalized.length > 0) {
          setPlacesBoundsNonce((n) => n + 1);
        } else {
          setSearchError(
            `Belum ditemukan ${category.label.toLowerCase()} dalam radius 2,5 km dari titik tengah peta.`
          );
        }
      } catch (err: unknown) {
        notifyQuotaExceededIfRelevant(err);
        console.error('searchNearby failed:', err);
        setPlaces([]);
        setSearchError('Gagal memuat tempat di sekitar area peta. Silakan coba lagi.');
      } finally {
        setIsSearching(false);
      }
    },
    [placesLib, liveCenter]
  );

  const handleLocateUser = useCallback((alsoSetAsOrigin = false) => {
    if (!('geolocation' in navigator)) {
      setGeoNotice('Browser ini tidak mendukung fitur geolokasi.');
      return;
    }

    setIsLocating(true);
    setGeoNotice(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: LatLngPoint = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setUserLocation(coords);
        setLiveCenter(coords);
        setCameraTarget({
          center: coords,
          zoom: 15,
          nonce: Date.now(),
        });
        if (alsoSetAsOrigin) {
          setOriginText('Lokasi Saya');
          setRouteOrigin({ label: 'Lokasi Saya', location: coords });
        }
        setIsLocating(false);
      },
      () => {
        setGeoNotice(
          'Izin lokasi ditolak atau tidak tersedia. Anda tetap dapat memilih kota di bilah atas.'
        );
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }, []);

  const handleRouteToPlace = useCallback(
    (place: PlaceSummary) => {
      setDestinationText(place.displayName);
      setRouteDestination({
        label: place.displayName,
        location: place.location,
        placeId: place.id,
      });

      if (!routeOrigin) {
        if (userLocation) {
          setOriginText('Lokasi Saya');
          setRouteOrigin({ label: 'Lokasi Saya', location: userLocation });
        } else {
          setOriginText(`Pusat ${activeCity.label}`);
          setRouteOrigin({
            label: `Pusat ${activeCity.label}`,
            location: activeCity.center,
          });
        }
      }

      setActiveTab('route');
      setIsDrawerOpen(true);
      setMobileView('panel');
    },
    [routeOrigin, userLocation, activeCity]
  );

  const handleSwapEndpoints = useCallback(() => {
    setOriginText(destinationText);
    setDestinationText(originText);
    setRouteOrigin(routeDestination);
    setRouteDestination(routeOrigin);
  }, [originText, destinationText, routeOrigin, routeDestination]);

  const handleClearRoute = useCallback(() => {
    setOriginText('');
    setDestinationText('');
    setRouteOrigin(null);
    setRouteDestination(null);
    setRouteSummary(null);
    setRouteError(null);
  }, []);

  const handleLocatePlaceByName = useCallback(
    (placeName: string) => {
      setSearchQuery(placeName);
      setMobileView('map');
      void handleTextSearch(`${placeName} ${activeCity.label}`);
    },
    [handleTextSearch, activeCity.label]
  );

  // Measure handlers
  const handleAddMeasurePoint = useCallback((pt: LatLngPoint) => {
    const id = `mp-${++measureIdCounterRef.current}`;
    setMeasurePoints((prev) => [...prev, { id, lat: pt.lat, lng: pt.lng }]);
  }, []);

  const handleMoveMeasurePoint = useCallback((id: string, pt: LatLngPoint) => {
    setMeasurePoints((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, lat: pt.lat, lng: pt.lng } : item
      )
    );
  }, []);

  const handleUndoMeasurePoint = useCallback(() => {
    setMeasurePoints((prev) => prev.slice(0, -1));
  }, []);

  const handleRemoveMeasurePoint = useCallback((id: string) => {
    setMeasurePoints((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleClearMeasurePoints = useCallback(() => {
    setMeasurePoints([]);
  }, []);

  const handleCreateSampleShape = useCallback(() => {
    const c = liveCenter;
    const dLat = 0.0045;
    const dLng = 0.0055;
    const sampleCoords: LatLngPoint[] =
      measureMode === 'distance'
        ? [
            { lat: c.lat - dLat * 0.5, lng: c.lng - dLng },
            { lat: c.lat + dLat * 0.35, lng: c.lng },
            { lat: c.lat - dLat * 0.25, lng: c.lng + dLng },
          ]
        : [
            { lat: c.lat + dLat * 0.6, lng: c.lng - dLng * 0.6 },
            { lat: c.lat + dLat * 0.6, lng: c.lng + dLng * 0.6 },
            { lat: c.lat - dLat * 0.6, lng: c.lng + dLng * 0.6 },
            { lat: c.lat - dLat * 0.6, lng: c.lng - dLng * 0.6 },
          ];
    const nextPoints: MeasurePoint[] = sampleCoords.map((pt) => ({
      id: `mp-${++measureIdCounterRef.current}`,
      lat: pt.lat,
      lng: pt.lng,
    }));
    setMeasurePoints(nextPoints);
    setMobileView('map');
  }, [liveCenter, measureMode]);

  // GIS Layer Manager handlers
  const handleImportDrafts = useCallback((drafts: ParsedLayerDraft[]) => {
    const newLayers = drafts.map((draft) =>
      createGisLayerFromDraft(draft, layerColorCounterRef.current++)
    );
    setGisLayers((prev) => [...newLayers, ...prev]);

    const firstWithBounds = newLayers.find((l) => l.bounds !== null);
    if (firstWithBounds?.bounds) {
      setLayerFocusTarget({
        bounds: firstWithBounds.bounds,
        nonce: Date.now(),
      });
    }
  }, []);

  const handlePromoteMeasureToLayer = useCallback(
    (customName?: string) => {
      if (measurePoints.length === 0) return;
      const now = new Date();
      const label = customName?.trim() || buildDefaultLayerName(measureMode, now);
      const isArea = measureMode === 'area' && measurePoints.length >= 3;
      const pts: LatLngPoint[] = measurePoints.map((p) => ({
        lat: p.lat,
        lng: p.lng,
      }));

      const features: GisFeature[] = [];
      if (pts.length === 1) {
        features.push({
          id: `ml-pt-${Date.now()}`,
          name: label,
          geometry: { type: 'Point', coordinate: pts[0] },
          properties: { mode: measureMode, sumber: 'Ukur Peta' },
        });
      } else if (isArea) {
        features.push({
          id: `ml-poly-${Date.now()}`,
          name: label,
          geometry: { type: 'Polygon', rings: [[...pts, pts[0]]] },
          properties: {
            mode: 'area',
            titik: pts.length,
            luas_m2: Number(measureMetrics.areaSquareMeters.toFixed(2)),
            luas_ha: Number((measureMetrics.areaSquareMeters / 10000).toFixed(4)),
            keliling_m: Number(measureMetrics.perimeterMeters.toFixed(2)),
          },
        });
      } else {
        features.push({
          id: `ml-line-${Date.now()}`,
          name: label,
          geometry: { type: 'LineString', path: pts },
          properties: {
            mode: 'distance',
            titik: pts.length,
            jarak_m: Number(measureMetrics.totalDistanceMeters.toFixed(2)),
          },
        });
      }

      const layer = createGisLayerFromDraft(
        {
          name: label,
          sourceFormat: 'Ukur',
          fileName: `${label}.geojson`,
          features,
          bounds: computeFeaturesBounds(features),
        },
        layerColorCounterRef.current++
      );
      setGisLayers((prev) => [layer, ...prev]);
      if (layer.bounds) {
        setLayerFocusTarget({ bounds: layer.bounds, nonce: Date.now() });
      }
    },
    [measureMode, measurePoints, measureMetrics]
  );

  const handleToggleLayerVisibility = useCallback((id: string) => {
    setGisLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l))
    );
  }, []);

  const handleUpdateLayerColor = useCallback((id: string, color: string) => {
    setGisLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, color } : l))
    );
  }, []);

  const handleUpdateLayerOpacity = useCallback((id: string, opacity: number) => {
    setGisLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, opacity } : l))
    );
  }, []);

  const handleRenameLayer = useCallback((id: string, name: string) => {
    setGisLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, name } : l))
    );
  }, []);

  const handleMoveLayer = useCallback((id: string, direction: 'up' | 'down') => {
    setGisLayers((prev) => {
      const idx = prev.findIndex((l) => l.id === id);
      if (idx === -1) return prev;
      const target = direction === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }, []);

  const handleFocusLayer = useCallback((layer: GisLayer) => {
    if (!layer.bounds) return;
    setLayerFocusTarget({ bounds: layer.bounds, nonce: Date.now() });
    setMobileView('map');
  }, []);

  const handleLoadLayerToMeasure = useCallback((layer: GisLayer) => {
    const extracted = extractPrimaryPointsForMeasure(layer);
    if (!extracted) return;
    const nextPoints: MeasurePoint[] = extracted.points.map((pt) => ({
      id: `mp-${++measureIdCounterRef.current}`,
      lat: pt.lat,
      lng: pt.lng,
    }));
    setMeasureMode(extracted.mode);
    setMeasurePoints(nextPoints);
    setIsMeasureDrawing(false);
    setActiveTab('measure');
    setIsDrawerOpen(true);
    if (layer.bounds) {
      setLayerFocusTarget({ bounds: layer.bounds, nonce: Date.now() });
    }
  }, []);

  const handleRemoveLayer = useCallback((id: string) => {
    setGisLayers((prev) => {
      const next = prev.filter((l) => l.id !== id);
      setAttributeTableLayerId((cur) => {
        if (cur !== id) return cur;
        return next.length > 0 ? next[0].id : null;
      });
      return next;
    });
  }, []);

  const handleClearAllLayers = useCallback(() => {
    setGisLayers([]);
    setAttributeTableLayerId(null);
    setSelectedGisFeatureId(null);
  }, []);

  const handleOpenAttributeTable = useCallback((layerId: string) => {
    setAttributeTableLayerId((prev) => (prev === layerId ? layerId : layerId));
    setMobileView('map');
  }, []);

  const handleFocusGisFeature = useCallback(
    (layer: GisLayer, feature: GisFeature) => {
      setSelectedGisFeatureId(feature.id);
      if (!layer.visible) {
        setGisLayers((prev) =>
          prev.map((l) => (l.id === layer.id ? { ...l, visible: true } : l))
        );
      }
      const bounds = computeFeaturesBounds([feature]);
      if (bounds) {
        setLayerFocusTarget({ bounds, nonce: Date.now() });
      }
      setMobileView('map');
    },
    []
  );

  const handleUpdateGisFeature = useCallback(
    (
      layerId: string,
      featureId: string,
      name: string,
      properties: Record<string, string | number | boolean | null>
    ) => {
      setGisLayers((prev) =>
        prev.map((layer) => {
          if (layer.id !== layerId) return layer;
          return {
            ...layer,
            features: layer.features.map((feat) =>
              feat.id === featureId ? { ...feat, name, properties } : feat
            ),
          };
        })
      );
    },
    []
  );

  const handleAddGisColumn = useCallback(
    (layerId: string, columnName: string, defaultValue: string) => {
      setGisLayers((prev) =>
        prev.map((layer) => {
          if (layer.id !== layerId) return layer;
          return {
            ...layer,
            features: layer.features.map((feat) => ({
              ...feat,
              properties:
                columnName in feat.properties
                  ? feat.properties
                  : { ...feat.properties, [columnName]: defaultValue },
            })),
          };
        })
      );
    },
    []
  );

  const handleDeleteGisFeature = useCallback(
    (layerId: string, featureId: string) => {
      setGisLayers((prev) =>
        prev.map((layer) => {
          if (layer.id !== layerId) return layer;
          const remaining = layer.features.filter((f) => f.id !== featureId);
          return {
            ...layer,
            features: remaining,
            bounds: computeFeaturesBounds(remaining),
          };
        })
      );
      setSelectedGisFeatureId((cur) => (cur === featureId ? null : cur));
    },
    []
  );

  const handleSelectGisFeatureFromMap = useCallback(
    (layerId: string, featureId: string | null) => {
      setSelectedGisFeatureId(featureId);
      if (featureId && attributeTableLayerId !== null) {
        setAttributeTableLayerId(layerId);
      }
    },
    [attributeTableLayerId]
  );

  const handleAddSampleLayer = useCallback(() => {
    const sample = buildSampleGisLayer(liveCenter, layerColorCounterRef.current++);
    setGisLayers((prev) => [sample, ...prev]);
    if (sample.bounds) {
      setLayerFocusTarget({ bounds: sample.bounds, nonce: Date.now() });
    }
  }, [liveCenter]);

  const activeToolMeta =
    TOOL_ITEMS.find((t) => t.id === activeTab) ?? TOOL_ITEMS[0];
  const visibleLayersCount = gisLayers.filter((l) => l.visible).length;

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Clean 3-Zone Top Navigation Bar */}
      <header className="h-14 px-4 lg:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-8 shrink-0 z-20">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            jumpToCity(DEFAULT_CITY);
          }}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Jelajah Peta
        </a>

        {/* Zone 2: City Quick-Jump Navigation Links */}
        <nav
          aria-label="Pilih kota cepat"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
        >
          {CITY_PRESETS.map((city) => {
            const isCurrent = activeCity.id === city.id;
            return (
              <button
                key={city.id}
                type="button"
                onClick={() => jumpToCity(city)}
                className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  isCurrent
                    ? 'text-slate-900 border-blue-700'
                    : 'border-transparent hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {city.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleLocateUser(false)}
            disabled={isLocating}
            className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            {isLocating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Crosshair className="h-3.5 w-3.5" />
            )}
            <span>Lokasi Saya</span>
          </button>
        </div>
      </header>

      {/* Optional Non-Intrusive Geolocation Notice */}
      {geoNotice && (
        <div className="bg-slate-100 border-b border-slate-200 px-4 py-2 text-xs text-slate-700 flex items-center justify-between gap-4 shrink-0">
          <span>{geoNotice}</span>
          <button
            type="button"
            onClick={() => setGeoNotice(null)}
            className="font-semibold text-slate-900 hover:underline whitespace-nowrap shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Structured Non-Overlapping Workspace */}
      <main className="flex-1 flex min-h-0 overflow-hidden bg-slate-100">
        {/* Desktop Left Vertical Tool Rail (64px) */}
        <nav
          aria-label="Alat peta"
          className="hidden md:flex flex-col items-center justify-between w-16 py-2 bg-slate-50 border-r border-slate-200 shrink-0 z-10"
        >
          <div className="flex flex-col items-center gap-1 w-full px-1.5">
            {TOOL_ITEMS.map((item) => {
              const Icon = item.icon;
              const isSelected = activeTab === item.id && isDrawerOpen;
              const showLayerCount =
                item.id === 'layers' && gisLayers.length > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (activeTab === item.id && isDrawerOpen) {
                      setIsDrawerOpen(false);
                    } else {
                      selectTool(item.id);
                    }
                  }}
                  title={item.panelTitle}
                  aria-label={item.panelTitle}
                  aria-pressed={isSelected}
                  className={`relative w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 transition-colors ${
                    isSelected
                      ? 'bg-white text-blue-700 shadow-sm ring-1 ring-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                    {item.label}
                  </span>
                  {showLayerCount && (
                    <span className="absolute top-1 right-1.5 text-[9px] font-mono font-bold text-blue-700 tabular-nums">
                      {gisLayers.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setIsDrawerOpen((o) => !o)}
            title={isDrawerOpen ? 'Sembunyikan panel' : 'Tampilkan panel'}
            aria-label={isDrawerOpen ? 'Sembunyikan panel' : 'Tampilkan panel'}
            className="h-9 w-9 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 flex items-center justify-center transition-colors"
          >
            {isDrawerOpen ? (
              <PanelLeftClose className="h-4 w-4" />
            ) : (
              <PanelLeftOpen className="h-4 w-4" />
            )}
          </button>
        </nav>

        {/* Collapsible Tool Inspector Drawer */}
        <aside
          className={`${
            mobileView === 'panel'
              ? 'flex w-full'
              : 'hidden'
          } ${
            isDrawerOpen
              ? 'md:flex md:w-[360px] xl:w-[388px]'
              : 'md:hidden'
          } flex-col shrink-0 bg-white border-r border-slate-200 min-h-0 z-10`}
        >
          {/* Mobile City Strip */}
          <div className="flex md:hidden items-center gap-1.5 px-4 pt-3 pb-2 border-b border-slate-100 overflow-x-auto shrink-0">
            {CITY_PRESETS.map((city) => (
              <button
                key={city.id}
                type="button"
                onClick={() => jumpToCity(city)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 ${
                  activeCity.id === city.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {city.label}
              </button>
            ))}
          </div>

          {/* Drawer Section Header */}
          <div className="h-11 px-4 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 bg-white">
            <h2 className="text-xs font-semibold text-slate-900 truncate">
              {activeToolMeta.panelTitle}
            </h2>
            <button
              type="button"
              onClick={() => setIsDrawerOpen(false)}
              title="Tutup panel untuk memperluas peta"
              aria-label="Tutup panel"
              className="hidden md:flex h-7 w-7 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 items-center justify-center transition-colors"
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Active Panel Body */}
          <div className="flex-1 min-h-0 overflow-hidden">
            {activeTab === 'explore' && (
              <ExplorePanel
                searchQuery={searchQuery}
                onSearchQueryChange={setSearchQuery}
                activeCategory={activeCategory}
                places={places}
                selectedPlace={selectedPlace}
                isSearching={isSearching}
                isLoadingDetails={isLoadingDetails}
                searchError={searchError}
                mapCenter={liveCenter}
                activeCityLabel={activeCity.label}
                onAutocompleteSelect={handleAutocompleteSelect}
                onTextSearch={(q) => void handleTextSearch(q)}
                onCategorySearch={(cat) => void handleCategorySearch(cat)}
                onSelectPlace={handleSelectPlace}
                onClearSelection={() => setSelectedPlace(null)}
                onClearResults={() => {
                  setPlaces([]);
                  setSelectedPlace(null);
                  setActiveCategory(null);
                  setSearchError(null);
                  setSearchQuery('');
                }}
                onRouteToPlace={handleRouteToPlace}
              />
            )}

            {activeTab === 'route' && (
              <RoutePanel
                originText={originText}
                destinationText={destinationText}
                origin={routeOrigin}
                destination={routeDestination}
                travelMode={travelMode}
                routeSummary={routeSummary}
                isLoading={isRouting}
                error={routeError}
                mapCenter={liveCenter}
                userLocation={userLocation}
                onOriginTextChange={setOriginText}
                onDestinationTextChange={setDestinationText}
                onOriginSelect={(place) => {
                  setRouteOrigin({
                    label: place.displayName,
                    location: place.location,
                    placeId: place.id,
                  });
                }}
                onDestinationSelect={(place) => {
                  setRouteDestination({
                    label: place.displayName,
                    location: place.location,
                    placeId: place.id,
                  });
                }}
                onUseMyLocationAsOrigin={() => {
                  if (userLocation) {
                    setOriginText('Lokasi Saya');
                    setRouteOrigin({ label: 'Lokasi Saya', location: userLocation });
                  } else {
                    handleLocateUser(true);
                  }
                }}
                onSwapEndpoints={handleSwapEndpoints}
                onTravelModeChange={setTravelMode}
                onClearRoute={handleClearRoute}
                onRetryRoute={() => setRouteRetryNonce((n) => n + 1)}
              />
            )}

            {activeTab === 'measure' && (
              <MeasurePanel
                mode={measureMode}
                points={measurePoints}
                isDrawing={isMeasureDrawing}
                metrics={measureMetrics}
                onModeChange={(nextMode) => {
                  setMeasureMode(nextMode);
                  setIsMeasureDrawing(true);
                }}
                onToggleDrawing={() => setIsMeasureDrawing((prev) => !prev)}
                onUndoPoint={handleUndoMeasurePoint}
                onRemovePoint={handleRemoveMeasurePoint}
                onClearPoints={handleClearMeasurePoints}
                onCreateSampleShape={handleCreateSampleShape}
                onSaveAsLayer={(name) => handlePromoteMeasureToLayer(name)}
              />
            )}

            {activeTab === 'layers' && (
              <LayersPanel
                layers={gisLayers}
                measurePointsCount={measurePoints.length}
                attributeTableLayerId={attributeTableLayerId}
                onImportDrafts={handleImportDrafts}
                onToggleVisibility={handleToggleLayerVisibility}
                onUpdateColor={handleUpdateLayerColor}
                onUpdateOpacity={handleUpdateLayerOpacity}
                onRenameLayer={handleRenameLayer}
                onMoveLayer={handleMoveLayer}
                onFocusLayer={handleFocusLayer}
                onOpenAttributeTable={handleOpenAttributeTable}
                onLoadLayerToMeasure={handleLoadLayerToMeasure}
                onRemoveLayer={handleRemoveLayer}
                onClearAllLayers={handleClearAllLayers}
                onAddSampleLayer={handleAddSampleLayer}
                onPromoteMeasureToLayer={() => handlePromoteMeasureToLayer()}
              />
            )}

            {activeTab === 'ask' && (
              <GroundingPanel
                mapCenter={liveCenter}
                activeCityLabel={activeCity.label}
                onLocatePlaceByName={handleLocatePlaceByName}
              />
            )}
          </div>
        </aside>

        {/* Right Map Viewport Column: Dedicated Top Toolbar + Unobstructed Canvas + Bottom Status Bar */}
        <section
          aria-label="Area peta interaktif"
          className={`${
            mobileView === 'map' ? 'flex' : 'hidden'
          } md:flex flex-1 flex-col min-w-0 min-h-0`}
        >
          {/* Dedicated Non-Overlapping Map Control Strip */}
          <div className="min-h-11 px-3 py-1.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0 z-10">
            {/* Left Contextual Status / Live Measurement Readout */}
            <div className="flex items-center gap-2 min-w-0">
              {activeTab === 'measure' ? (
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-medium text-teal-800 whitespace-nowrap">
                    {measureMode === 'distance' ? 'Ukur Jarak' : 'Ukur Luas'}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="text-xs font-semibold text-slate-900 font-mono tabular-nums truncate">
                    {measureMode === 'distance'
                      ? measurePoints.length >= 2
                        ? formatDistance(measureMetrics.totalDistanceMeters)
                        : `${measurePoints.length} titik — klik peta`
                      : measurePoints.length >= 3
                        ? `${formatAreaPrimary(measureMetrics.areaSquareMeters)} · ${formatDistance(measureMetrics.perimeterMeters)}`
                        : `${measurePoints.length} titik (min. 3)`}
                  </span>
                  {measurePoints.length > 0 && (
                    <div className="flex items-center gap-0.5 pl-1 border-l border-slate-200 shrink-0">
                      <button
                        type="button"
                        onClick={handleUndoMeasurePoint}
                        title="Urungkan titik terakhir"
                        aria-label="Urungkan titik terakhir"
                        className="h-7 w-7 rounded-md hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleClearMeasurePoints}
                        title="Hapus semua titik"
                        aria-label="Hapus semua titik"
                        className="h-7 w-7 rounded-md hover:bg-red-50 text-slate-600 hover:text-red-700 flex items-center justify-center transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2 text-xs text-slate-600 min-w-0">
                  <span className="font-medium text-slate-900 truncate">
                    {activeCity.label}
                  </span>
                  {gisLayers.length > 0 && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => selectTool('layers')}
                        className="text-blue-700 hover:text-blue-900 font-medium whitespace-nowrap tabular-nums"
                      >
                        {visibleLayersCount}/{gisLayers.length} layer GIS
                      </button>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setAttributeTableLayerId((cur) =>
                            cur ? null : gisLayers[0].id
                          )
                        }
                        className={`h-7 px-2 rounded-md border text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                          attributeTableLayerId
                            ? 'border-blue-600 bg-blue-50 text-blue-800'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <Table2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Tabel Atribut</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Right Map Mode & Style Controls (Zero overlap with map canvas) */}
            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <div
                className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200/80"
                role="group"
                aria-label="Mode tampilan peta 2D atau 3D"
              >
                <button
                  type="button"
                  onClick={() => setMapDimension('2d')}
                  className={`h-7 px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    mapDimension === '2d'
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  2D
                </button>
                <button
                  type="button"
                  onClick={() => setMapDimension('3d')}
                  className={`h-7 px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    mapDimension === '3d'
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  3D
                </button>
              </div>

              {mapDimension === '2d' ? (
                <>
                  <div
                    className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200/80"
                    role="group"
                    aria-label="Jenis peta 2D"
                  >
                    {MAP_STYLE_OPTIONS.map((opt) => {
                      const active = mapStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setMapStyle(opt.id)}
                          className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setColorMode((m) => (m === 'LIGHT' ? 'DARK' : 'LIGHT'))
                    }
                    title={
                      colorMode === 'LIGHT'
                        ? 'Ganti ke tema peta gelap'
                        : 'Ganti ke tema peta terang'
                    }
                    aria-label={
                      colorMode === 'LIGHT'
                        ? 'Ganti ke tema peta gelap'
                        : 'Ganti ke tema peta terang'
                    }
                    className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 transition-colors shrink-0"
                  >
                    {colorMode === 'LIGHT' ? (
                      <Moon className="h-3.5 w-3.5" />
                    ) : (
                      <Sun className="h-3.5 w-3.5" />
                    )}
                  </button>
                </>
              ) : (
                <div
                  className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200/80"
                  role="group"
                  aria-label="Jenis peta 3D"
                >
                  {STYLE_3D_OPTIONS.map((opt) => {
                    const active = map3dStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMap3dStyle(opt.id)}
                        className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Unobstructed Interactive Map Canvas */}
          <div className="flex-1 min-h-0 relative bg-slate-100">
            {apiStatus === APILoadingStatus.FAILED ||
            apiStatus === APILoadingStatus.AUTH_FAILURE ? (
              <div className="w-full h-full flex items-center justify-center p-6">
                <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center space-y-2 shadow-sm">
                  <h2 className="text-base font-semibold text-slate-900">
                    Gagal memuat Google Maps
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Pastikan koneksi internet stabil dan kunci API Google Maps Platform aktif pada pengaturan aplikasi Anda.
                  </p>
                </div>
              </div>
            ) : mapDimension === '3d' ? (
              <Map3DCanvas
                initialCenter={liveCenter}
                cameraTarget={cameraTarget}
                places={places}
                selectedPlace={selectedPlace}
                userLocation={userLocation}
                map3dStyle={map3dStyle}
                routeOrigin={routeOrigin}
                routeDestination={routeDestination}
                travelMode={travelMode}
                routeRetryNonce={routeRetryNonce}
                gisLayers={gisLayers}
                layerFocusTarget={layerFocusTarget}
                onCameraCenterChange={setLiveCenter}
                onCameraTelemetryChange={setCamera3dTelemetry}
                onSelectPlace={handleSelectPlace}
                onCloseInfoWindow={() => setSelectedPlace(null)}
                onRouteToPlace={handleRouteToPlace}
                onMapDimensionChange={setMapDimension}
                onRouteLoadingChange={setIsRouting}
                onRouteErrorChange={setRouteError}
                onRouteSummaryChange={setRouteSummary}
                isMeasureActive={activeTab === 'measure'}
                isMeasureDrawing={isMeasureDrawing}
                measureMode={measureMode}
                measurePoints={measurePoints}
                onAddMeasurePoint={handleAddMeasurePoint}
                onMeasureMetricsChange={setMeasureMetrics}
              />
            ) : (
              <MapCanvas
                initialCenter={liveCenter}
                initialZoom={DEFAULT_CITY.zoom}
                cameraTarget={cameraTarget}
                places={places}
                placesBoundsNonce={placesBoundsNonce}
                selectedPlace={selectedPlace}
                userLocation={userLocation}
                mapStyle={mapStyle}
                colorMode={colorMode}
                routeOrigin={routeOrigin}
                routeDestination={routeDestination}
                travelMode={travelMode}
                routeRetryNonce={routeRetryNonce}
                gisLayers={gisLayers}
                layerFocusTarget={layerFocusTarget}
                selectedGisFeatureId={selectedGisFeatureId}
                onSelectGisFeature={handleSelectGisFeatureFromMap}
                onCameraCenterChange={setLiveCenter}
                onSelectPlace={handleSelectPlace}
                onCloseInfoWindow={() => setSelectedPlace(null)}
                onRouteToPlace={handleRouteToPlace}
                onRouteLoadingChange={setIsRouting}
                onRouteErrorChange={setRouteError}
                onRouteSummaryChange={setRouteSummary}
                isMeasureActive={activeTab === 'measure'}
                isMeasureDrawing={isMeasureDrawing}
                measureMode={measureMode}
                measurePoints={measurePoints}
                onAddMeasurePoint={handleAddMeasurePoint}
                onMoveMeasurePoint={handleMoveMeasurePoint}
                onMeasureMetricsChange={setMeasureMetrics}
              />
            )}
          </div>

          {/* Docked Bottom GIS Attribute Table Drawer (Never overlaps map or watermark) */}
          {attributeTableLayerId && gisLayers.length > 0 && (
            <AttributeTableDrawer
              layers={gisLayers}
              activeLayerId={attributeTableLayerId}
              selectedFeatureId={selectedGisFeatureId}
              onSelectLayer={setAttributeTableLayerId}
              onFocusFeature={handleFocusGisFeature}
              onUpdateFeature={handleUpdateGisFeature}
              onAddColumn={handleAddGisColumn}
              onDeleteFeature={handleDeleteGisFeature}
              onClose={() => setAttributeTableLayerId(null)}
            />
          )}

          {/* Dedicated Thin Bottom Coordinate & Projection Bar (Never covers Google watermark) */}
          <div className="hidden sm:flex h-7 px-3 bg-slate-50 border-t border-slate-200 items-center justify-between gap-4 text-[11px] text-slate-600 shrink-0">
            <div className="flex items-center gap-2 font-mono tabular-nums">
              <span>
                {liveCenter.lat.toFixed(5)}, {liveCenter.lng.toFixed(5)}
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="font-sans text-slate-500">WGS 84 (EPSG:4326)</span>
            </div>

            {mapDimension === '3d' ? (
              <div className="flex items-center gap-2 font-mono tabular-nums text-slate-500">
                <span>{Math.round(camera3dTelemetry.tilt)}° miring</span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>{formatDistance(camera3dTelemetry.range)}</span>
              </div>
            ) : (
              <span className="text-slate-500">
                {gisLayers.length > 0
                  ? `${visibleLayersCount} layer tampil`
                  : 'Mode 2D Interaktif'}
              </span>
            )}
          </div>
        </section>
      </main>

      {/* Mobile Docked Bottom Navigation Bar (Zero floating overlap) */}
      <nav
        aria-label="Navigasi bawah mobile"
        className="md:hidden h-14 bg-white border-t border-slate-200 grid grid-cols-6 shrink-0 z-20"
      >
        <button
          type="button"
          onClick={() => setMobileView('map')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
            mobileView === 'map' ? 'text-blue-700' : 'text-slate-500'
          }`}
        >
          <MapIcon className="h-4 w-4" />
          <span>Peta</span>
        </button>
        {TOOL_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = mobileView === 'panel' && activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTool(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                active ? 'text-blue-700' : 'text-slate-500'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuotaExceeded = () => {
      setQuotaExceeded(true);
    };
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    };
  }, []);

  if (!MAPS_API_KEY) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center space-y-2 shadow-sm">
          <h1 className="text-base font-semibold text-slate-900">
            Kunci Google Maps Belum Tersedia
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Aktifkan integrasi Google Maps Platform melalui panel pengaturan untuk menampilkan peta interaktif.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50">
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <APIProvider
        apiKey={MAPS_API_KEY}
        language="id"
        region="ID"
        libraries={['places', 'routes', 'marker', 'geometry', 'maps3d']}
      >
        <WorkspaceContent />
      </APIProvider>
    </div>
  );
}
