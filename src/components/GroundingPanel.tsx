import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Compass,
  ExternalLink,
  Loader2,
  MapPin,
  Send,
} from 'lucide-react';
import { GroundingResult, LatLngPoint } from '../types/maps';

interface GroundingPanelProps {
  mapCenter: LatLngPoint;
  activeCityLabel: string;
  onLocatePlaceByName: (placeName: string) => void;
}

const SAMPLE_PROMPTS = [
  'Rekomendasi kafe nyaman untuk kerja di sekitar sini',
  'Restoran lokal dengan rating tinggi dekat area ini',
  'Tempat wisata menarik yang cocok dikunjungi akhir pekan',
];

export const GroundingPanel: React.FC<GroundingPanelProps> = ({
  mapCenter,
  activeCityLabel,
  onLocatePlaceByName,
}) => {
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GroundingResult | null>(null);

  const runQuery = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || isLoading) return;

    setQuery(trimmed);
    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/maps-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: trimmed,
          latitude: mapCenter.lat,
          longitude: mapCenter.lng,
          areaLabel: activeCityLabel,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          'Fitur Tanya Area memerlukan server backend aktif dan tidak tersedia pada hosting statis seperti GitHub Pages. Seluruh fitur peta 2D/3D, pencarian, rute, ukur, layer GIS, dan tabel atribut tetap berfungsi penuh.'
        );
      }

      const payload = (await response.json()) as {
        answer?: string;
        places?: GroundingResult['places'];
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error || 'Gagal mengambil data dari Google Maps.');
      }

      setResult({
        query: trimmed,
        answer: payload.answer ?? 'Tidak ada hasil yang ditemukan.',
        places: Array.isArray(payload.places) ? payload.places : [],
      });
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Terjadi kesalahan saat memproses pertanyaan Anda.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runQuery(query);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-4 border-b border-slate-200 space-y-3 shrink-0">
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tanya rekomendasi tempat di area peta..."
            aria-label="Pertanyaan tentang lokasi di sekitar peta"
            className="flex-1 h-10 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 transition-colors"
          />
          <button
            type="submit"
            disabled={isLoading || !query.trim()}
            aria-label="Kirim pertanyaan"
            className="h-10 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors shrink-0"
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            <span>Tanya</span>
          </button>
        </form>

        <div className="flex items-center justify-between text-[11px] text-slate-500">
          <span>Konteks lokasi sekitar {activeCityLabel}</span>
          <span className="font-mono tabular-nums">
            {mapCenter.lat.toFixed(3)}, {mapCenter.lng.toFixed(3)}
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto panel-scroll p-4 space-y-4">
        {isLoading ? (
          <div className="py-8 flex flex-col items-center justify-center text-center space-y-2.5">
            <Loader2 className="h-5 w-5 animate-spin text-blue-700" />
            <p className="text-xs text-slate-600">
              Menelusuri data Google Maps terbaru untuk area ini...
            </p>
          </div>
        ) : error ? (
          <div className="rounded-lg border border-red-200 bg-red-50/70 p-4 text-xs text-red-800">
            {error}
          </div>
        ) : result ? (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1.5">
                Hasil untuk &ldquo;{result.query}&rdquo;
              </p>
              <div className="grounding-prose text-sm text-slate-800">
                <ReactMarkdown
                  components={{
                    a: ({ href, children }) => (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-700 underline underline-offset-2 hover:text-blue-900"
                      >
                        {children}
                      </a>
                    ),
                  }}
                >
                  {result.answer}
                </ReactMarkdown>
              </div>
            </div>

            {result.places.length > 0 && (
              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-900">
                  Sumber & Lokasi di Google Maps ({result.places.length})
                </h3>
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-white overflow-hidden">
                  {result.places.map((place) => (
                    <li key={place.url} className="p-3 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <a
                          href={place.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 min-w-0"
                        >
                          <span className="truncate">
                            {place.name || 'Lihat lokasi di Google Maps'}
                          </span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                        {place.name && (
                          <button
                            type="button"
                            onClick={() => onLocatePlaceByName(place.name!)}
                            className="text-[11px] font-medium text-slate-600 hover:text-blue-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                          >
                            <MapPin className="h-3 w-3" />
                            <span>Tampilkan</span>
                          </button>
                        )}
                      </div>

                      {place.reviewSnippets && place.reviewSnippets.length > 0 && (
                        <div className="space-y-1 pt-0.5">
                          {place.reviewSnippets.slice(0, 2).map((snip, i) => (
                            <p
                              key={i}
                              className="text-[11px] text-slate-600 leading-relaxed line-clamp-2"
                            >
                              {snip.text ? `"${snip.text}"` : ''}
                              {snip.uri && (
                                <a
                                  href={snip.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="ml-1 text-blue-700 hover:underline"
                                >
                                  Lihat ulasan
                                </a>
                              )}
                            </p>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="pt-2 text-center space-y-2">
              <div className="mx-auto h-11 w-11 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
                <Compass className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-semibold text-slate-900">
                Tanya rekomendasi berbasis Google Maps
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed max-w-xs mx-auto">
                Ajukan pertanyaan alami tentang kuliner, tempat nongkrong, atau destinasi di sekitar posisi peta saat ini.
              </p>
            </div>

            <div className="space-y-2 pt-1">
              <p className="text-xs font-medium text-slate-500">Contoh pertanyaan</p>
              <div className="space-y-1.5">
                {SAMPLE_PROMPTS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => void runQuery(sample)}
                    className="w-full text-left px-3.5 py-2.5 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-slate-50 text-xs text-slate-700 transition-colors leading-relaxed"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
