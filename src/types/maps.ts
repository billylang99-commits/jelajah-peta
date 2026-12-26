export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface CityPreset {
  id: string;
  label: string;
  center: LatLngPoint;
  zoom: number;
}

export const CITY_PRESETS: CityPreset[] = [
  {
    id: 'jakarta',
    label: 'Jakarta',
    center: { lat: -6.1753924, lng: 106.8271528 },
    zoom: 13,
  },
  {
    id: 'bandung',
    label: 'Bandung',
    center: { lat: -6.9174639, lng: 107.6191228 },
    zoom: 13,
  },
  {
    id: 'yogyakarta',
    label: 'Yogyakarta',
    center: { lat: -7.7955798, lng: 110.3694896 },
    zoom: 13,
  },
  {
    id: 'denpasar',
    label: 'Denpasar',
    center: { lat: -8.6704582, lng: 115.2126293 },
    zoom: 12,
  },
];

export interface PlaceReviewItem {
  authorName: string;
  rating?: number;
  relativeTime?: string;
  text: string;
}

export interface PlaceSummary {
  id: string;
  displayName: string;
  formattedAddress: string;
  location: LatLngPoint;
  viewport?: google.maps.LatLngBounds | null;
  rating?: number | null;
  userRatingCount?: number | null;
  primaryTypeDisplayName?: string | null;
  businessStatus?: string | null;
  photoUrl?: string | null;
  googleMapsURI?: string | null;
  websiteURI?: string | null;
  nationalPhoneNumber?: string | null;
  editorialSummary?: string | null;
  weekdayDescriptions?: string[];
  reviews?: PlaceReviewItem[];
  detailsLoaded?: boolean;
}

export interface RouteEndpoint {
  label: string;
  location: LatLngPoint;
  placeId?: string;
}

export interface RouteStepItem {
  instruction: string;
  distanceText: string;
  durationText: string;
}

export interface RouteSummaryData {
  distanceMeters: number;
  durationMillis: number;
  steps: RouteStepItem[];
}

export interface GroundedReviewSnippet {
  text?: string;
  uri?: string;
  author?: string;
}

export interface GroundedPlace {
  name?: string;
  url: string;
  reviewSnippets?: GroundedReviewSnippet[];
}

export interface GroundingResult {
  query: string;
  answer: string;
  places: GroundedPlace[];
}

export type SidebarTab = 'explore' | 'route' | 'measure' | 'layers' | 'ask';
export type MapDimension = '2d' | '3d';
export type MapStyleMode = 'roadmap' | 'satellite' | 'terrain';
export type Map3DStyleMode = 'HYBRID' | 'SATELLITE';
export type MapColorMode = 'LIGHT' | 'DARK';
export type RouteTravelMode = 'DRIVING' | 'WALKING' | 'BICYCLING' | 'TRANSIT';
export type MeasureMode = 'distance' | 'area';

export interface MeasurePoint {
  id: string;
  lat: number;
  lng: number;
}

export interface MeasureMetrics {
  totalDistanceMeters: number;
  perimeterMeters: number;
  areaSquareMeters: number;
  segmentDistancesMeters: number[];
}

export interface GisBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export type GisGeometry =
  | { type: 'Point'; coordinate: LatLngPoint }
  | { type: 'LineString'; path: LatLngPoint[] }
  | { type: 'Polygon'; rings: LatLngPoint[][] };

export interface GisFeature {
  id: string;
  name: string;
  geometry: GisGeometry;
  properties: Record<string, string | number | boolean | null>;
}

export interface GisLayer {
  id: string;
  name: string;
  sourceFormat: string;
  fileName: string;
  color: string;
  opacity: number;
  visible: boolean;
  features: GisFeature[];
  bounds: GisBounds | null;
  importedAt: string;
}

export const LAYER_COLOR_PALETTE = [
  '#2563eb', // Blue
  '#0f766e', // Teal
  '#d97706', // Amber
  '#dc2626', // Red
  '#7c3aed', // Violet
  '#059669', // Emerald
  '#e11d48', // Rose
  '#4f46e5', // Indigo
] as const;

export function isMapsQuotaError(err: unknown): boolean {
  if (!err) return false;
  const text =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'string'
        ? err
        : JSON.stringify(err);
  const upper = text.toUpperCase();
  return (
    upper.includes('OVER_QUERY_LIMIT') ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('OVERQUOTAMAPERROR') ||
    upper.includes('QUOTAEXCEEDEDERROR') ||
    upper.includes('QUOTA_EXCEEDED') ||
    /\b429\b/.test(upper)
  );
}

export function notifyQuotaExceededIfRelevant(err: unknown): boolean {
  if (isMapsQuotaError(err)) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    return true;
  }
  return false;
}

export function extractLatLng(
  loc: google.maps.LatLng | google.maps.LatLngLiteral | null | undefined
): LatLngPoint | null {
  if (!loc) return null;
  const lat = typeof loc.lat === 'function' ? loc.lat() : loc.lat;
  const lng = typeof loc.lng === 'function' ? loc.lng() : loc.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  return { lat, lng };
}

export function normalizePlace(
  place: google.maps.places.Place,
  detailsLoaded = false
): PlaceSummary | null {
  const coords = extractLatLng(place.location);
  if (!coords) return null;

  let photoUrl: string | null = null;
  try {
    const firstPhoto = place.photos?.[0];
    if (firstPhoto && typeof firstPhoto.getURI === 'function') {
      photoUrl = firstPhoto.getURI({ maxWidth: 640, maxHeight: 400 });
    }
  } catch {
    photoUrl = null;
  }

  const rawReviews = Array.isArray(place.reviews) ? place.reviews : [];
  const reviews: PlaceReviewItem[] = rawReviews
    .slice(0, 3)
    .map((rev) => ({
      authorName: rev.authorAttribution?.displayName ?? 'Pengguna Google Maps',
      rating: rev.rating ?? undefined,
      relativeTime: rev.relativePublishTimeDescription ?? undefined,
      text: rev.text ?? '',
    }))
    .filter((r) => Boolean(r.text));

  const weekdayDescriptions = place.regularOpeningHours?.weekdayDescriptions ?? undefined;

  return {
    id: place.id || `${coords.lat.toFixed(5)},${coords.lng.toFixed(5)}`,
    displayName: place.displayName ?? 'Lokasi Tanpa Nama',
    formattedAddress: place.formattedAddress ?? '',
    location: coords,
    viewport: place.viewport ?? null,
    rating: place.rating ?? null,
    userRatingCount: place.userRatingCount ?? null,
    primaryTypeDisplayName: place.primaryTypeDisplayName ?? null,
    businessStatus: place.businessStatus ?? null,
    photoUrl,
    googleMapsURI: place.googleMapsURI ?? null,
    websiteURI: place.websiteURI ?? null,
    nationalPhoneNumber: place.nationalPhoneNumber ?? null,
    editorialSummary: place.editorialSummary ?? null,
    weekdayDescriptions,
    reviews: reviews.length > 0 ? reviews : undefined,
    detailsLoaded,
  };
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatDuration(millis: number): string {
  if (!Number.isFinite(millis) || millis <= 0) return '1 mnt';
  const totalMinutes = Math.max(1, Math.round(millis / 60000));
  if (totalMinutes < 60) return `${totalMinutes} mnt`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours} jam ${mins} mnt` : `${hours} jam`;
}

export function formatAreaPrimary(squareMeters: number): string {
  if (!Number.isFinite(squareMeters) || squareMeters <= 0) return '0 m²';
  if (squareMeters >= 1_000_000) {
    return `${(squareMeters / 1_000_000).toLocaleString('id-ID', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} km²`;
  }
  return `${Math.round(squareMeters).toLocaleString('id-ID')} m²`;
}

export function formatAreaHectares(squareMeters: number): string {
  if (!Number.isFinite(squareMeters) || squareMeters <= 0) return '0 ha';
  const ha = squareMeters / 10_000;
  return `${ha.toLocaleString('id-ID', {
    minimumFractionDigits: ha < 1 ? 3 : 2,
    maximumFractionDigits: ha < 1 ? 3 : 2,
  })} ha`;
}
