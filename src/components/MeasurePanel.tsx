import React, { useState } from 'react';
import {
  Archive,
  Check,
  Copy,
  Download,
  Layers,
  Pause,
  Pentagon,
  Play,
  Ruler,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  MeasureMetrics,
  MeasureMode,
  MeasurePoint,
  formatAreaHectares,
  formatAreaPrimary,
  formatDistance,
} from '../types/maps';
import {
  GIS_FORMATS,
  GisFormatId,
  buildDefaultLayerName,
  generateAllGisBundle,
  generateGisFile,
  triggerFileDownload,
} from '../utils/gisExport';

interface MeasurePanelProps {
  mode: MeasureMode;
  points: MeasurePoint[];
  isDrawing: boolean;
  metrics: MeasureMetrics;
  onModeChange: (mode: MeasureMode) => void;
  onToggleDrawing: () => void;
  onUndoPoint: () => void;
  onRemovePoint: (id: string) => void;
  onClearPoints: () => void;
  onCreateSampleShape: () => void;
  onSaveAsLayer: (layerName: string) => void;
}

export const MeasurePanel: React.FC<MeasurePanelProps> = ({
  mode,
  points,
  isDrawing,
  metrics,
  onModeChange,
  onToggleDrawing,
  onUndoPoint,
  onRemovePoint,
  onClearPoints,
  onCreateSampleShape,
  onSaveAsLayer,
}) => {
  const [subTab, setSubTab] = useState<'points' | 'export'>('points');
  const [layerName, setLayerName] = useState('');
  const [recentAction, setRecentAction] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const hasArea = mode === 'area' && points.length >= 3;
  const hasDistance = points.length >= 2;
  const geometryLabel =
    points.length === 1 ? 'Titik' : hasArea ? 'Poligon' : 'Garis';

  const flashAction = (key: string, message: string) => {
    setRecentAction(key);
    setExportNotice(message);
    window.setTimeout(() => {
      setRecentAction((prev) => (prev === key ? null : prev));
    }, 2000);
  };

  const buildPayload = () => {
    const now = new Date();
    return {
      name: layerName.trim() || buildDefaultLayerName(mode, now),
      mode,
      points,
      metrics,
      exportedAt: now,
    };
  };

  const handleExportFormat = (format: GisFormatId) => {
    if (points.length === 0) return;
    try {
      const file = generateGisFile(format, buildPayload());
      triggerFileDownload(file);
      flashAction(format, `Berkas ${file.filename} berhasil diunduh.`);
    } catch (err) {
      console.error(`Failed to export ${format}:`, err);
      setExportNotice('Gagal membuat berkas GIS. Silakan coba lagi.');
    }
  };

  const handleExportAllBundle = () => {
    if (points.length === 0) return;
    try {
      const bundle = generateAllGisBundle(buildPayload());
      triggerFileDownload(bundle);
      flashAction('all', `Paket ${bundle.filename} (10 format GIS) berhasil diunduh.`);
    } catch (err) {
      console.error('Failed to export all GIS bundle:', err);
      setExportNotice('Gagal membuat arsip semua format GIS.');
    }
  };

  const handleCopyFormat = async (format: 'wkt' | 'geojson') => {
    if (points.length === 0) return;
    try {
      const file = generateGisFile(format, buildPayload());
      if (!file.textContent) return;
      await navigator.clipboard.writeText(file.textContent);
      flashAction(
        `copy-${format}`,
        `${format === 'wkt' ? 'WKT' : 'GeoJSON'} berhasil disalin ke papan klip.`
      );
    } catch {
      setExportNotice('Tidak dapat menyalin ke papan klip pada browser ini.');
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Mode Selector & Action Controls */}
      <div className="p-4 border-b border-slate-200 space-y-3 shrink-0">
        <div
          className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100"
          role="tablist"
          aria-label="Mode pengukuran"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'distance'}
            onClick={() => onModeChange('distance')}
            className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              mode === 'distance'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Ruler className="h-3.5 w-3.5 shrink-0" />
            <span>Ukur Jarak</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'area'}
            onClick={() => onModeChange('area')}
            className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              mode === 'area'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Pentagon className="h-3.5 w-3.5 shrink-0" />
            <span>Ukur Luas</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleDrawing}
            className={`flex-1 h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
              isDrawing
                ? 'bg-teal-700 hover:bg-teal-800 text-white'
                : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
            }`}
          >
            {isDrawing ? (
              <>
                <Pause className="h-3.5 w-3.5 shrink-0" />
                <span>Jeda Klik Peta</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 shrink-0" />
                <span>Lanjut Tambah Titik</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onUndoPoint}
            disabled={points.length === 0}
            title="Urungkan titik terakhir"
            aria-label="Urungkan titik terakhir"
            className="h-9 w-9 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 flex items-center justify-center shrink-0 transition-colors"
          >
            <Undo2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setExportNotice(null);
              onClearPoints();
            }}
            disabled={points.length === 0}
            title="Hapus semua titik"
            aria-label="Hapus semua titik"
            className="h-9 w-9 rounded-lg border border-slate-200 hover:bg-red-50 hover:border-red-200 hover:text-red-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 flex items-center justify-center shrink-0 transition-colors"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          {isDrawing
            ? 'Klik titik pada peta untuk mengukur. Seret nomor titik untuk menyesuaikan posisi.'
            : 'Mode tambah titik dijeda. Geser peta atau seret titik yang sudah ada.'}
        </p>
      </div>

      {/* Live Metrics, Clean Sub-Tabs & Content */}
      <div className="flex-1 overflow-y-auto panel-scroll">
        {points.length > 0 ? (
          <div className="divide-y divide-slate-200">
            {/* Primary Measurement Summary */}
            <div className="p-4 bg-slate-50/80 space-y-3">
              {mode === 'distance' ? (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-slate-500">Total Jarak</p>
                    <p className="mt-0.5 text-xl font-semibold text-slate-900 font-mono tabular-nums">
                      {hasDistance
                        ? formatDistance(metrics.totalDistanceMeters)
                        : '0 m'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Titik / Segmen</p>
                    <p className="mt-0.5 text-xl font-semibold text-slate-900 font-mono tabular-nums">
                      {points.length} / {Math.max(0, points.length - 1)}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <p className="text-xs text-slate-500">Luas Area</p>
                    <p className="mt-0.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                      {hasArea
                        ? formatAreaPrimary(metrics.areaSquareMeters)
                        : 'Perlu min. 3 titik'}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-200/80">
                    <div>
                      <p className="text-xs text-slate-500">Dalam Hektar</p>
                      <p className="mt-0.5 text-sm font-semibold text-slate-800 font-mono tabular-nums">
                        {hasArea
                          ? formatAreaHectares(metrics.areaSquareMeters)
                          : '0 ha'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Keliling</p>
                      <p className="mt-0.5 text-sm font-semibold text-slate-800 font-mono tabular-nums">
                        {hasDistance
                          ? formatDistance(metrics.perimeterMeters)
                          : '0 m'}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Clean Sub-tab Switcher */}
              <div
                className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-200/70"
                role="tablist"
                aria-label="Bagian panel ukur"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'points'}
                  onClick={() => setSubTab('points')}
                  className={`h-7 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    subTab === 'points'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Titik ({points.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'export'}
                  onClick={() => setSubTab('export')}
                  className={`h-7 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    subTab === 'export'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Simpan GIS
                </button>
              </div>
            </div>

            {subTab === 'export' ? (
              <div className="p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Ekspor ke Format GIS
                  </h3>
                  <span className="text-[11px] text-slate-500 truncate">
                    {geometryLabel} · WGS 84
                  </span>
                </div>

                <div>
                  <label
                    htmlFor="gis-layer-name"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    Nama berkas / layer (opsional)
                  </label>
                  <input
                    id="gis-layer-name"
                    type="text"
                    value={layerName}
                    onChange={(e) => setLayerName(e.target.value)}
                    placeholder={
                      mode === 'area'
                        ? 'mis. Lahan Blok A'
                        : 'mis. Jalur Survey Utara'
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700 transition-colors"
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {GIS_FORMATS.map((fmt) => {
                    const isDone = recentAction === fmt.id;
                    return (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => handleExportFormat(fmt.id)}
                        className={`px-2.5 py-2 rounded-lg border text-left transition-colors group ${
                          isDone
                            ? 'border-teal-600 bg-teal-50/70'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {fmt.label}
                            <span className="font-mono font-normal text-[11px] text-slate-500 ml-1">
                              {fmt.ext}
                            </span>
                          </span>
                          {isDone ? (
                            <Check className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                          ) : (
                            <Download className="h-3.5 w-3.5 text-slate-400 group-hover:text-slate-700 shrink-0 transition-colors" />
                          )}
                        </div>
                        <p className="mt-0.5 text-[10px] text-slate-500 truncate">
                          {fmt.hint}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1.5 pt-1">
                  <button
                    type="button"
                    onClick={handleExportAllBundle}
                    className="w-full h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    {recentAction === 'all' ? (
                      <>
                        <Check className="h-3.5 w-3.5 shrink-0" />
                        <span>Arsip Semua Format Diunduh</span>
                      </>
                    ) : (
                      <>
                        <Archive className="h-3.5 w-3.5 shrink-0" />
                        <span>Unduh Semua 10 Format (.zip)</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const label =
                        layerName.trim() || buildDefaultLayerName(mode);
                      onSaveAsLayer(label);
                      flashAction(
                        'layer',
                        `Layer "${label}" ditambahkan ke Daftar Layer.`
                      );
                    }}
                    className="w-full h-8 px-3 rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-blue-50 text-xs font-medium text-blue-800 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Layers className="h-3.5 w-3.5 shrink-0" />
                    <span>Simpan ke Daftar Layer Peta</span>
                  </button>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopyFormat('wkt')}
                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      {recentAction === 'copy-wkt' ? (
                        <Check className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                      )}
                      <span>Salin WKT</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyFormat('geojson')}
                      className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      {recentAction === 'copy-geojson' ? (
                        <Check className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                      )}
                      <span>Salin GeoJSON</span>
                    </button>
                  </div>
                </div>

                {exportNotice && (
                  <p
                    role="status"
                    className="text-[11px] text-teal-800 bg-teal-50 border border-teal-200/80 rounded-md px-2.5 py-1.5 leading-snug"
                  >
                    {exportNotice}
                  </p>
                )}
              </div>
            ) : (
              <div className="p-4">
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Daftar Titik ({points.length})
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    Dapat diseret di peta
                  </span>
                </div>

                <ol className="divide-y divide-slate-100">
                  {points.map((pt, idx) => {
                    const segMeters = metrics.segmentDistancesMeters[idx];
                    const isClosingSegment =
                      mode === 'area' &&
                      points.length >= 3 &&
                      idx === points.length - 1;

                    return (
                      <li key={pt.id} className="py-2.5 flex items-start gap-2.5">
                        <span className="h-5 w-5 rounded-full bg-teal-700 text-white text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                          {idx + 1}
                        </span>

                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-mono tabular-nums text-slate-800">
                            {pt.lat.toFixed(5)}, {pt.lng.toFixed(5)}
                          </p>
                          {typeof segMeters === 'number' && segMeters > 0 && (
                            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                              {isClosingSegment
                                ? `Tutup ke Titik 1 · ${formatDistance(segMeters)}`
                                : `Ke Titik ${idx + 2} · ${formatDistance(segMeters)}`}
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => onRemovePoint(pt.id)}
                          aria-label={`Hapus titik ${idx + 1}`}
                          className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors shrink-0"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </div>
        ) : (
          <div className="p-6 text-center space-y-4">
            <div className="mx-auto h-11 w-11 rounded-full bg-teal-50 text-teal-700 flex items-center justify-center">
              {mode === 'distance' ? (
                <Ruler className="h-5 w-5" />
              ) : (
                <Pentagon className="h-5 w-5" />
              )}
            </div>
            <div className="space-y-1 max-w-xs mx-auto">
              <h3 className="text-sm font-semibold text-slate-900">
                {mode === 'distance'
                  ? 'Ukur jarak antar titik di peta'
                  : 'Ukur luas bidang & keliling di peta'}
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                {mode === 'distance'
                  ? 'Klik minimal 2 titik pada peta untuk menghitung jarak geodesik dan menyimpan koordinatnya ke berbagai format GIS.'
                  : 'Klik minimal 3 titik membentuk area pada peta untuk menghitung luas dan menyimpan poligon ke berbagai format GIS.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onCreateSampleShape}
              className="h-9 px-4 rounded-lg border border-slate-200 hover:border-teal-300 hover:bg-teal-50/50 text-xs font-medium text-slate-700 hover:text-teal-800 transition-colors whitespace-nowrap"
            >
              {mode === 'distance'
                ? 'Coba contoh garis di area ini'
                : 'Coba contoh bidang di area ini'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
