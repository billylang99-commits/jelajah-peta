import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import {
  LatLngPoint,
  PlaceSummary,
  normalizePlace,
  notifyQuotaExceededIfRelevant,
} from '../types/maps';

interface PlaceAutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  onPlaceSelect: (place: PlaceSummary) => void;
  onSubmitText?: (query: string) => void;
  placeholder: string;
  ariaLabel: string;
  biasCenter?: LatLngPoint;
  leadingIcon?: React.ReactNode;
  clearable?: boolean;
  onClear?: () => void;
}

export const PlaceAutocompleteInput: React.FC<PlaceAutocompleteInputProps> = ({
  value,
  onChange,
  onPlaceSelect,
  onSubmitText,
  placeholder,
  ariaLabel,
  biasCenter,
  leadingIcon,
  clearable = true,
  onClear,
}) => {
  const placesLib = useMapsLibrary('places');
  const [isOpen, setIsOpen] = useState(false);
  const [isFetchingDetails, setIsFetchingDetails] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const requestOptions: Partial<google.maps.places.AutocompleteRequest> = biasCenter
    ? {
        locationBias: {
          center: { lat: biasCenter.lat, lng: biasCenter.lng },
          radius: 15000,
        },
        language: 'id',
      }
    : { language: 'id' };

  const { suggestions, isLoading, error, retry, resetSession } =
    useAutocompleteSuggestions(value, requestOptions, isOpen);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const prediction = suggestion.placePrediction;
      const place = prediction.toPlace();

      setIsFetchingDetails(true);
      setDetailError(null);
      setIsOpen(false);

      try {
        await place.fetchFields({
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

        const normalized = normalizePlace(place, true);
        if (normalized) {
          onChange(normalized.displayName);
          onPlaceSelect(normalized);
        } else {
          setDetailError('Koordinat untuk lokasi ini tidak tersedia.');
        }
        resetSession();
      } catch (err: unknown) {
        notifyQuotaExceededIfRelevant(err);
        console.error('Place detail fetch failed:', err);
        setDetailError('Gagal memuat detail lokasi. Silakan coba lagi.');
      } finally {
        setIsFetchingDetails(false);
      }
    },
    [placesLib, onChange, onPlaceSelect, resetSession]
  );

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    setIsOpen(false);
    if (onSubmitText) {
      onSubmitText(trimmed);
    } else if (suggestions.length > 0) {
      void handleSelectSuggestion(suggestions[0]);
    }
  };

  const showDropdown =
    isOpen && (suggestions.length > 0 || isLoading || Boolean(error));

  return (
    <div ref={containerRef} className="relative w-full">
      <form onSubmit={handleFormSubmit} className="relative flex items-center">
        <div className="pointer-events-none absolute left-3 text-slate-400 flex items-center">
          {isFetchingDetails || isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
          ) : (
            leadingIcon ?? <Search className="h-4 w-4" />
          )}
        </div>

        <input
          type="text"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setDetailError(null);
            setIsOpen(true);
          }}
          onFocus={() => {
            if (value.trim().length >= 2) setIsOpen(true);
          }}
          placeholder={placeholder}
          aria-label={ariaLabel}
          autoComplete="off"
          className="w-full h-10 pl-9 pr-9 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 transition-colors"
        />

        {clearable && value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setDetailError(null);
              resetSession();
              onClear?.();
            }}
            aria-label="Hapus pencarian"
            className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-700 rounded transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </form>

      {detailError && (
        <p className="mt-1.5 text-xs text-red-600" role="alert">
          {detailError}
        </p>
      )}

      {showDropdown && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden">
          {error ? (
            <div className="px-3.5 py-3 text-xs text-red-700 flex items-center justify-between gap-2">
              <span>Gagal memuat saran tempat.</span>
              <button
                type="button"
                onClick={retry}
                className="font-semibold text-blue-700 hover:underline whitespace-nowrap shrink-0"
              >
                Coba lagi
              </button>
            </div>
          ) : suggestions.length === 0 && isLoading ? (
            <div className="px-3.5 py-3 text-xs text-slate-500">
              Mencari saran lokasi...
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-64 overflow-y-auto panel-scroll">
              {suggestions.map((suggestion) => {
                const pred = suggestion.placePrediction;
                if (!pred) return null;
                const mainText = pred.mainText?.text ?? pred.text.text;
                const secondaryText = pred.secondaryText?.text ?? '';
                return (
                  <li key={pred.placeId || pred.text.text}>
                    <button
                      type="button"
                      onClick={() => void handleSelectSuggestion(suggestion)}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none transition-colors flex items-start gap-2.5"
                    >
                      <MapPin className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-slate-900 truncate">
                          {mainText}
                        </div>
                        {secondaryText && (
                          <div className="text-xs text-slate-500 truncate mt-0.5">
                            {secondaryText}
                          </div>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
