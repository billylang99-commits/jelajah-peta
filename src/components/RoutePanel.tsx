import React from 'react';
import {
  ArrowUpDown,
  Bike,
  Car,
  Crosshair,
  Footprints,
  Loader2,
  MapPin,
  Navigation,
  RotateCcw,
  TrainFront,
} from 'lucide-react';
import {
  LatLngPoint,
  PlaceSummary,
  RouteEndpoint,
  RouteSummaryData,
  RouteTravelMode,
  formatDistance,
  formatDuration,
} from '../types/maps';
import { PlaceAutocompleteInput } from './PlaceAutocompleteInput';

interface RoutePanelProps {
  originText: string;
  destinationText: string;
  origin: RouteEndpoint | null;
  destination: RouteEndpoint | null;
  travelMode: RouteTravelMode;
  routeSummary: RouteSummaryData | null;
  isLoading: boolean;
  error: string | null;
  mapCenter: LatLngPoint;
  userLocation: LatLngPoint | null;
  onOriginTextChange: (val: string) => void;
  onDestinationTextChange: (val: string) => void;
  onOriginSelect: (place: PlaceSummary) => void;
  onDestinationSelect: (place: PlaceSummary) => void;
  onUseMyLocationAsOrigin: () => void;
  onSwapEndpoints: () => void;
  onTravelModeChange: (mode: RouteTravelMode) => void;
  onClearRoute: () => void;
  onRetryRoute: () => void;
}

const TRAVEL_MODES: Array<{
  mode: RouteTravelMode;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { mode: 'DRIVING', label: 'Mobil', Icon: Car },
  { mode: 'TRANSIT', label: 'Transit', Icon: TrainFront },
  { mode: 'WALKING', label: 'Jalan', Icon: Footprints },
  { mode: 'BICYCLING', label: 'Sepeda', Icon: Bike },
];

export const RoutePanel: React.FC<RoutePanelProps> = ({
  originText,
  destinationText,
  origin,
  destination,
  travelMode,
  routeSummary,
  isLoading,
  error,
  mapCenter,
  userLocation,
  onOriginTextChange,
  onDestinationTextChange,
  onOriginSelect,
  onDestinationSelect,
  onUseMyLocationAsOrigin,
  onSwapEndpoints,
  onTravelModeChange,
  onClearRoute,
  onRetryRoute,
}) => {
  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-4 border-b border-slate-200 space-y-3 shrink-0">
        {/* Travel Mode Segmented Control */}
        <div
          className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-100"
          role="tablist"
          aria-label="Moda transportasi"
        >
          {TRAVEL_MODES.map(({ mode, label, Icon }) => {
            const active = travelMode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTravelModeChange(mode)}
                className={`h-8 px-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Origin & Destination Inputs */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <PlaceAutocompleteInput
                value={originText}
                onChange={onOriginTextChange}
                onPlaceSelect={onOriginSelect}
                placeholder="Pilih titik keberangkatan..."
                ariaLabel="Titik keberangkatan"
                biasCenter={mapCenter}
                leadingIcon={
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-blue-700 bg-white inline-block" />
                }
                onClear={() => onOriginTextChange('')}
              />
            </div>
            <button
              type="button"
              onClick={onUseMyLocationAsOrigin}
              title={userLocation ? 'Gunakan lokasi saya saat ini' : 'Deteksi lokasi saya'}
              aria-label="Gunakan lokasi saya sebagai titik asal"
              className="h-10 w-10 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 hover:text-blue-700 flex items-center justify-center shrink-0 transition-colors"
            >
              <Crosshair className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <PlaceAutocompleteInput
                value={destinationText}
                onChange={onDestinationTextChange}
                onPlaceSelect={onDestinationSelect}
                placeholder="Pilih tujuan perjalanan..."
                ariaLabel="Tujuan perjalanan"
                biasCenter={mapCenter}
                leadingIcon={<MapPin className="h-4 w-4 text-blue-700" />}
                onClear={() => onDestinationTextChange('')}
              />
            </div>
            <button
              type="button"
              onClick={onSwapEndpoints}
              disabled={!origin && !destination}
              title="Tukar asal dan tujuan"
              aria-label="Tukar asal dan tujuan"
              className="h-10 w-10 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-600 hover:text-slate-900 flex items-center justify-center shrink-0 transition-colors"
            >
              <ArrowUpDown className="h-4 w-4" />
            </button>
          </div>
        </div>

        {(origin || destination) && (
          <div className="flex items-center justify-between pt-0.5">
            <span className="text-xs text-slate-500">
              {origin && destination
                ? 'Rute dihitung otomatis dengan Routes API'
                : 'Lengkapi titik asal dan tujuan'}
            </span>
            <button
              type="button"
              onClick={onClearRoute}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Reset rute
            </button>
          </div>
        )}
      </div>

      {/* Route Result / Directions Steps */}
      <div className="flex-1 overflow-y-auto panel-scroll">
        {isLoading ? (
          <div className="p-6 flex items-center justify-center gap-2.5 text-sm text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
            <span>Menghitung rute terbaik...</span>
          </div>
        ) : error ? (
          <div className="p-4">
            <div className="rounded-lg border border-red-200 bg-red-50/70 p-4 space-y-2.5">
              <p className="text-xs text-red-800 leading-relaxed">{error}</p>
              <button
                type="button"
                onClick={onRetryRoute}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Coba hitung ulang</span>
              </button>
            </div>
          </div>
        ) : routeSummary ? (
          <div className="divide-y divide-slate-200">
            {/* Summary Metrics Bar */}
            <div className="p-4 bg-slate-50/80 grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-slate-500">Estimasi Waktu</p>
                <p className="mt-0.5 text-xl font-semibold text-slate-900 tabular-nums">
                  {formatDuration(routeSummary.durationMillis)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Total Jarak</p>
                <p className="mt-0.5 text-xl font-semibold text-slate-900 font-mono tabular-nums">
                  {formatDistance(routeSummary.distanceMeters)}
                </p>
              </div>
            </div>

            {/* Step-by-Step Instructions */}
            {routeSummary.steps.length > 0 ? (
              <div className="p-4">
                <h3 className="text-xs font-semibold text-slate-900 mb-3">
                  Panduan Langkah ({routeSummary.steps.length})
                </h3>
                <ol className="space-y-3 divide-y divide-slate-100">
                  {routeSummary.steps.map((step, idx) => (
                    <li
                      key={`${idx}-${step.instruction.slice(0, 24)}`}
                      className={`flex items-start gap-3 ${idx > 0 ? 'pt-3' : ''}`}
                    >
                      <span className="h-5 w-5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-slate-800 leading-relaxed">
                          {step.instruction}
                        </p>
                        {(step.distanceText || step.durationText) && (
                          <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                            {[step.distanceText, step.durationText]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            ) : (
              <div className="p-4 text-xs text-slate-500">
                Jalur rute telah ditampilkan di peta.
              </div>
            )}
          </div>
        ) : (
          <div className="p-6 text-center space-y-3">
            <div className="mx-auto h-11 w-11 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
              <Navigation className="h-5 w-5" />
            </div>
            <div className="space-y-1 max-w-xs mx-auto">
              <h3 className="text-sm font-semibold text-slate-900">
                Rencanakan perjalanan Anda
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Masukkan titik asal dan tujuan untuk melihat jalur rute, jarak tempuh, dan estimasi waktu perjalanan secara langsung di peta.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
