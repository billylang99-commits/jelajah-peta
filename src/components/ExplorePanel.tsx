import React, { useState } from 'react';
import {
  ArrowLeft,
  Clock,
  ExternalLink,
  Globe,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  Star,
} from 'lucide-react';
import { LatLngPoint, PlaceSummary } from '../types/maps';
import { PlaceAutocompleteInput } from './PlaceAutocompleteInput';

export interface CategoryOption {
  id: string;
  label: string;
  primaryType: string;
}

export const DISCOVERY_CATEGORIES: CategoryOption[] = [
  { id: 'cafe', label: 'Kafe', primaryType: 'cafe' },
  { id: 'restaurant', label: 'Restoran', primaryType: 'restaurant' },
  { id: 'museum', label: 'Museum', primaryType: 'museum' },
  { id: 'park', label: 'Taman', primaryType: 'park' },
  { id: 'hotel', label: 'Hotel', primaryType: 'hotel' },
  { id: 'transit', label: 'Stasiun', primaryType: 'train_station' },
];

interface ExplorePanelProps {
  searchQuery: string;
  onSearchQueryChange: (val: string) => void;
  activeCategory: string | null;
  places: PlaceSummary[];
  selectedPlace: PlaceSummary | null;
  isSearching: boolean;
  isLoadingDetails: boolean;
  searchError: string | null;
  mapCenter: LatLngPoint;
  activeCityLabel: string;
  onAutocompleteSelect: (place: PlaceSummary) => void;
  onTextSearch: (query: string) => void;
  onCategorySearch: (category: CategoryOption) => void;
  onSelectPlace: (place: PlaceSummary) => void;
  onClearSelection: () => void;
  onClearResults: () => void;
  onRouteToPlace: (place: PlaceSummary) => void;
}

function formatBusinessStatus(status?: string | null): string | null {
  if (!status) return null;
  if (status === 'OPERATIONAL') return 'Beroperasi';
  if (status === 'CLOSED_TEMPORARILY') return 'Tutup sementara';
  if (status === 'CLOSED_PERMANENTLY') return 'Tutup permanen';
  return null;
}

export const ExplorePanel: React.FC<ExplorePanelProps> = ({
  searchQuery,
  onSearchQueryChange,
  activeCategory,
  places,
  selectedPlace,
  isSearching,
  isLoadingDetails,
  searchError,
  mapCenter,
  activeCityLabel,
  onAutocompleteSelect,
  onTextSearch,
  onCategorySearch,
  onSelectPlace,
  onClearSelection,
  onClearResults,
  onRouteToPlace,
}) => {
  const [imgFailedId, setImgFailedId] = useState<string | null>(null);
  const [showHours, setShowHours] = useState(false);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Search & Category Controls */}
      <div className="p-4 border-b border-slate-200 space-y-3 shrink-0">
        <PlaceAutocompleteInput
          value={searchQuery}
          onChange={onSearchQueryChange}
          onPlaceSelect={onAutocompleteSelect}
          onSubmitText={onTextSearch}
          placeholder={`Cari tempat di ${activeCityLabel} atau kota lain...`}
          ariaLabel="Cari lokasi di Google Maps"
          biasCenter={mapCenter}
          onClear={onClearResults}
        />

        <div>
          <p className="text-xs font-medium text-slate-500 mb-2">
            Jelajah cepat di sekitar area peta
          </p>
          <div className="grid grid-cols-3 gap-1.5">
            {DISCOVERY_CATEGORIES.map((cat) => {
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onCategorySearch(cat)}
                  className={`h-8 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap truncate ${
                    isActive
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80 hover:text-slate-900'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Content Area: Place Detail OR Results List */}
      <div className="flex-1 overflow-y-auto panel-scroll">
        {selectedPlace ? (
          <div className="p-4 space-y-4">
            <button
              type="button"
              onClick={() => {
                setShowHours(false);
                onClearSelection();
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{places.length > 0 ? 'Kembali ke daftar hasil' : 'Tutup detail'}</span>
            </button>

            {/* Place Photo with Zero-Broken-Image Fallback */}
            <div className="w-full aspect-[16/10] rounded-lg overflow-hidden bg-slate-100 border border-slate-200 relative">
              {selectedPlace.photoUrl && imgFailedId !== selectedPlace.id ? (
                <img
                  src={selectedPlace.photoUrl}
                  alt={selectedPlace.displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailedId(selectedPlace.id)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200/80 text-slate-500 px-4 text-center">
                  <MapPin className="h-7 w-7 text-slate-400 mb-1.5" />
                  <span className="text-xs font-medium text-slate-600 line-clamp-1">
                    {selectedPlace.displayName}
                  </span>
                </div>
              )}
            </div>

            {/* Title & Clean Unboxed Metadata */}
            <div>
              <h2 className="text-lg font-semibold text-slate-900 leading-snug">
                {selectedPlace.displayName}
              </h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                {selectedPlace.rating != null && (
                  <span className="inline-flex items-center gap-1 font-medium text-slate-900 tabular-nums">
                    <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                    {selectedPlace.rating.toFixed(1)}
                    {selectedPlace.userRatingCount != null && (
                      <span className="font-normal text-slate-500">
                        ({selectedPlace.userRatingCount.toLocaleString('id-ID')})
                      </span>
                    )}
                  </span>
                )}
                {selectedPlace.rating != null && selectedPlace.primaryTypeDisplayName && (
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                )}
                {selectedPlace.primaryTypeDisplayName && (
                  <span>{selectedPlace.primaryTypeDisplayName}</span>
                )}
                {formatBusinessStatus(selectedPlace.businessStatus) && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span
                      className={
                        selectedPlace.businessStatus === 'OPERATIONAL'
                          ? 'text-emerald-700 font-medium'
                          : 'text-amber-700 font-medium'
                      }
                    >
                      {formatBusinessStatus(selectedPlace.businessStatus)}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Primary Actions */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onRouteToPlace(selectedPlace)}
                className="flex-1 h-10 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <Navigation className="h-3.5 w-3.5" />
                <span>Rute ke Sini</span>
              </button>
              {selectedPlace.googleMapsURI && (
                <a
                  href={selectedPlace.googleMapsURI}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-10 px-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Google Maps</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            {/* Details Loading Indicator */}
            {isLoadingDetails && (
              <div className="flex items-center gap-2 text-xs text-slate-500 py-1">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" />
                <span>Memuat informasi lengkap...</span>
              </div>
            )}

            {/* Editorial Summary */}
            {selectedPlace.editorialSummary && (
              <p className="text-sm text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
                {selectedPlace.editorialSummary}
              </p>
            )}

            {/* Structured Contact & Location Info */}
            <div className="border-t border-slate-100 pt-3 space-y-2.5 text-xs text-slate-700">
              {selectedPlace.formattedAddress && (
                <div className="flex items-start gap-2.5">
                  <MapPin className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{selectedPlace.formattedAddress}</span>
                </div>
              )}

              <div className="flex items-center gap-2.5 text-slate-500 font-mono tabular-nums text-[11px]">
                <span className="w-4 text-center text-slate-400">#</span>
                <span>
                  {selectedPlace.location.lat.toFixed(5)}, {selectedPlace.location.lng.toFixed(5)}
                </span>
              </div>

              {selectedPlace.nationalPhoneNumber && (
                <div className="flex items-center gap-2.5">
                  <Phone className="h-4 w-4 text-slate-400 shrink-0" />
                  <span className="tabular-nums">{selectedPlace.nationalPhoneNumber}</span>
                </div>
              )}

              {selectedPlace.websiteURI && (
                <div className="flex items-center gap-2.5 min-w-0">
                  <Globe className="h-4 w-4 text-slate-400 shrink-0" />
                  <a
                    href={selectedPlace.websiteURI}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-700 hover:underline truncate"
                  >
                    {selectedPlace.websiteURI.replace(/^https?:\/\/(www\.)?/, '')}
                  </a>
                </div>
              )}

              {selectedPlace.weekdayDescriptions &&
                selectedPlace.weekdayDescriptions.length > 0 && (
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => setShowHours((prev) => !prev)}
                      className="flex items-center gap-2.5 text-slate-700 hover:text-slate-900 font-medium"
                    >
                      <Clock className="h-4 w-4 text-slate-400 shrink-0" />
                      <span>{showHours ? 'Sembunyikan jam buka' : 'Lihat jam buka'}</span>
                    </button>
                    {showHours && (
                      <ul className="mt-2 ml-6 space-y-1 text-xs text-slate-600">
                        {selectedPlace.weekdayDescriptions.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
            </div>

            {/* User Reviews */}
            {selectedPlace.reviews && selectedPlace.reviews.length > 0 && (
              <div className="border-t border-slate-100 pt-3 space-y-3">
                <h3 className="text-xs font-semibold text-slate-900">Ulasan Pengunjung</h3>
                <div className="space-y-3 divide-y divide-slate-100">
                  {selectedPlace.reviews.map((rev, idx) => (
                    <div key={`${rev.authorName}-${idx}`} className={idx > 0 ? 'pt-3' : ''}>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-900 truncate">
                          {rev.authorName}
                        </span>
                        <span className="text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                          {rev.rating != null ? `${rev.rating} ★` : ''}
                          {rev.relativeTime ? ` · ${rev.relativeTime}` : ''}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 leading-relaxed line-clamp-4">
                        {rev.text}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : isSearching ? (
          <div className="p-4 space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="py-3 border-b border-slate-100 animate-pulse space-y-2">
                <div className="h-4 w-2/3 bg-slate-200 rounded" />
                <div className="h-3 w-1/3 bg-slate-100 rounded" />
                <div className="h-3 w-5/6 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : searchError ? (
          <div className="p-5">
            <div className="rounded-lg border border-red-200 bg-red-50/70 p-4 text-xs text-red-800 space-y-1">
              <p className="font-semibold">Pencarian gagal</p>
              <p>{searchError}</p>
            </div>
          </div>
        ) : places.length > 0 ? (
          <div>
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600 tabular-nums">
                {places.length} lokasi ditemukan
              </span>
              <button
                type="button"
                onClick={onClearResults}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors"
              >
                Bersihkan
              </button>
            </div>

            <ul className="divide-y divide-slate-100">
              {places.map((place, index) => (
                <li key={place.id}>
                  <button
                    type="button"
                    onClick={() => onSelectPlace(place)}
                    className="w-full px-4 py-3.5 text-left hover:bg-slate-50 transition-colors flex items-start gap-3"
                  >
                    <span className="h-6 w-6 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {place.displayName}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                        {place.rating != null && (
                          <span className="inline-flex items-center gap-0.5 font-medium text-slate-800 tabular-nums">
                            <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                            {place.rating.toFixed(1)}
                            {place.userRatingCount != null && (
                              <span className="font-normal text-slate-400">
                                ({place.userRatingCount.toLocaleString('id-ID')})
                              </span>
                            )}
                          </span>
                        )}
                        {place.rating != null && place.primaryTypeDisplayName && (
                          <span aria-hidden="true">·</span>
                        )}
                        {place.primaryTypeDisplayName && (
                          <span className="truncate">{place.primaryTypeDisplayName}</span>
                        )}
                      </div>
                      {place.formattedAddress && (
                        <p className="mt-1 text-xs text-slate-500 line-clamp-2 leading-relaxed">
                          {place.formattedAddress}
                        </p>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="p-6 text-center space-y-3">
            <div className="mx-auto h-11 w-11 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
              <MapPin className="h-5 w-5" />
            </div>
            <div className="space-y-1 max-w-xs mx-auto">
              <h3 className="text-sm font-semibold text-slate-900">
                Mulai jelajahi Google Maps
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Ketik nama tempat di kolom pencarian di atas, atau pilih salah satu kategori cepat untuk menemukan lokasi populer di sekitar area peta.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
