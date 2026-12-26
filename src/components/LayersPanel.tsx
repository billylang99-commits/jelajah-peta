import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FileUp,
  Focus,
  Layers,
  Loader2,
  Ruler,
  Table2,
  Trash2,
} from 'lucide-react';
import {
  GisLayer,
  LAYER_COLOR_PALETTE,
} from '../types/maps';
import {
  ACCEPTED_GIS_EXTENSIONS,
  extractPrimaryPointsForMeasure,
  importGisFile,
  ParsedLayerDraft,
  summarizeLayerGeometries,
} from '../utils/gisImport';

interface LayersPanelProps {
  layers: GisLayer[];
  measurePointsCount: number;
  attributeTableLayerId: string | null;
  onImportDrafts: (drafts: ParsedLayerDraft[]) => void;
  onToggleVisibility: (id: string) => void;
  onUpdateColor: (id: string, color: string) => void;
  onUpdateOpacity: (id: string, opacity: number) => void;
  onRenameLayer: (id: string, name: string) => void;
  onMoveLayer: (id: string, direction: 'up' | 'down') => void;
  onFocusLayer: (layer: GisLayer) => void;
  onOpenAttributeTable: (layerId: string) => void;
  onLoadLayerToMeasure: (layer: GisLayer) => void;
  onRemoveLayer: (id: string) => void;
  onClearAllLayers: () => void;
  onAddSampleLayer: () => void;
  onPromoteMeasureToLayer: () => void;
}

export const LayersPanel: React.FC<LayersPanelProps> = ({
  layers,
  measurePointsCount,
  attributeTableLayerId,
  onImportDrafts,
  onToggleVisibility,
  onUpdateColor,
  onUpdateOpacity,
  onRenameLayer,
  onMoveLayer,
  onFocusLayer,
  onOpenAttributeTable,
  onLoadLayerToMeasure,
  onRemoveLayer,
  onClearAllLayers,
  onAddSampleLayer,
  onPromoteMeasureToLayer,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [expandedLayerId, setExpandedLayerId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setIsImporting(true);
    setStatusMessage(null);

    const collectedDrafts: ParsedLayerDraft[] = [];
    const errors: string[] = [];

    for (const file of files) {
      try {
        const drafts = await importGisFile(file);
        if (drafts.length === 0 || drafts.every((d) => d.features.length === 0)) {
          errors.push(`${file.name}: tidak ditemukan geometri koordinat yang valid.`);
        } else {
          collectedDrafts.push(...drafts.filter((d) => d.features.length > 0));
        }
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : 'gagal membaca berkas GIS.';
        errors.push(`${file.name}: ${msg}`);
      }
    }

    if (collectedDrafts.length > 0) {
      onImportDrafts(collectedDrafts);
      const totalFeatures = collectedDrafts.reduce(
        (sum, d) => sum + d.features.length,
        0
      );
      setStatusMessage({
        type: errors.length > 0 ? 'error' : 'success',
        text:
          errors.length > 0
            ? `${collectedDrafts.length} layer dimuat (${totalFeatures} fitur), namun sebagian gagal: ${errors[0]}`
            : `Berhasil mengimpor ${collectedDrafts.length} layer (${totalFeatures} fitur koordinat).`,
      });
    } else if (errors.length > 0) {
      setStatusMessage({
        type: 'error',
        text: errors[0],
      });
    }

    setIsImporting(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void processFiles(e.dataTransfer.files);
    }
  };

  const visibleCount = layers.filter((l) => l.visible).length;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Top Import Dropzone & Controls */}
      <div className="p-4 border-b border-slate-200 space-y-3 shrink-0">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_GIS_EXTENSIONS}
          onChange={(e) => {
            if (e.target.files) void processFiles(e.target.files);
          }}
          className="hidden"
          aria-label="Pilih berkas GIS untuk diimpor"
        />

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-lg border border-dashed p-3.5 text-center transition-colors ${
            isDragging
              ? 'border-blue-600 bg-blue-50/70'
              : 'border-slate-300 bg-slate-50/70 hover:border-slate-400'
          }`}
        >
          <div className="flex flex-col items-center gap-1.5">
            {isImporting ? (
              <Loader2 className="h-5 w-5 text-blue-700 animate-spin" />
            ) : (
              <FileUp className="h-5 w-5 text-slate-600" />
            )}
            <p className="text-xs font-medium text-slate-900">
              {isImporting
                ? 'Memproses berkas GIS...'
                : 'Tarik berkas GIS ke sini atau pilih file'}
            </p>
            <p className="text-[11px] text-slate-500 leading-snug">
              GeoJSON · KML · KMZ · Shapefile (.zip/.shp) · GPX · WKT · GML · TopoJSON · DXF · CSV
            </p>
            <button
              type="button"
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              className="mt-1 h-8 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium transition-colors whitespace-nowrap"
            >
              Pilih Berkas GIS
            </button>
          </div>
        </div>

        {measurePointsCount > 0 && (
          <button
            type="button"
            onClick={() => {
              onPromoteMeasureToLayer();
              setStatusMessage({
                type: 'success',
                text: 'Hasil pengukuran saat ini ditambahkan sebagai layer baru.',
              });
            }}
            className="w-full h-8 px-3 rounded-lg border border-teal-200 bg-teal-50/70 hover:bg-teal-50 text-xs font-medium text-teal-800 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Ruler className="h-3.5 w-3.5 shrink-0" />
            <span>Simpan Hasil Ukur ({measurePointsCount} titik) ke Layer</span>
          </button>
        )}

        {statusMessage && (
          <p
            role="status"
            className={`text-[11px] rounded-md px-2.5 py-1.5 leading-snug border ${
              statusMessage.type === 'error'
                ? 'bg-red-50 text-red-700 border-red-200'
                : 'bg-teal-50 text-teal-800 border-teal-200/80'
            }`}
          >
            {statusMessage.text}
          </p>
        )}
      </div>

      {/* Layer List */}
      <div className="flex-1 overflow-y-auto panel-scroll">
        {layers.length > 0 ? (
          <div>
            <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 tabular-nums">
                Daftar Layer ({visibleCount}/{layers.length} aktif)
              </span>
              <button
                type="button"
                onClick={() => {
                  setExpandedLayerId(null);
                  setStatusMessage(null);
                  onClearAllLayers();
                }}
                className="text-[11px] font-medium text-slate-500 hover:text-red-700 transition-colors whitespace-nowrap"
              >
                Hapus semua
              </button>
            </div>

            <ul className="divide-y divide-slate-200">
              {layers.map((layer, idx) => {
                const isExpanded = expandedLayerId === layer.id;
                const canMeasure = extractPrimaryPointsForMeasure(layer) !== null;
                return (
                  <li key={layer.id} className="bg-white">
                    <div className="px-4 py-3 flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => onToggleVisibility(layer.id)}
                        title={
                          layer.visible ? 'Sembunyikan layer' : 'Tampilkan layer'
                        }
                        aria-label={
                          layer.visible
                            ? `Sembunyikan layer ${layer.name}`
                            : `Tampilkan layer ${layer.name}`
                        }
                        className={`mt-0.5 h-6 w-6 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                          layer.visible
                            ? 'text-slate-700 hover:bg-slate-100'
                            : 'text-slate-400 hover:bg-slate-100'
                        }`}
                      >
                        {layer.visible ? (
                          <Eye className="h-3.5 w-3.5" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <span
                        className="mt-1.5 h-3 w-3 rounded-sm shrink-0 border border-black/15"
                        style={{
                          backgroundColor: layer.color,
                          opacity: layer.visible ? layer.opacity : 0.3,
                        }}
                        aria-hidden="true"
                      />

                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-xs font-semibold truncate ${
                            layer.visible ? 'text-slate-900' : 'text-slate-400'
                          }`}
                        >
                          {layer.name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                          {layer.sourceFormat} · {summarizeLayerGeometries(layer)}
                        </p>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenAttributeTable(layer.id)}
                          title="Buka tabel atribut layer"
                          aria-label={`Buka tabel atribut ${layer.name}`}
                          className={`h-7 w-7 rounded-md flex items-center justify-center transition-colors ${
                            attributeTableLayerId === layer.id
                              ? 'bg-blue-50 text-blue-700'
                              : 'hover:bg-slate-100 text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Table2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onFocusLayer(layer)}
                          disabled={!layer.bounds}
                          title="Fokuskan peta ke layer ini"
                          aria-label={`Fokuskan peta ke layer ${layer.name}`}
                          className="h-7 w-7 rounded-md hover:bg-slate-100 disabled:opacity-40 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors"
                        >
                          <Focus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLayerId(isExpanded ? null : layer.id)
                          }
                          title="Pengaturan & detail layer"
                          aria-label={`Pengaturan layer ${layer.name}`}
                          className="h-7 w-7 rounded-md hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors"
                        >
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveLayer(layer.id)}
                          title="Hapus layer"
                          aria-label={`Hapus layer ${layer.name}`}
                          className="h-7 w-7 rounded-md hover:bg-red-50 text-slate-400 hover:text-red-600 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="px-4 pb-3.5 pt-2 bg-slate-50/70 border-t border-slate-100 space-y-3">
                        {/* Rename Layer */}
                        <div>
                          <label
                            htmlFor={`rename-${layer.id}`}
                            className="block text-[11px] font-medium text-slate-600 mb-1"
                          >
                            Nama layer
                          </label>
                          <input
                            id={`rename-${layer.id}`}
                            type="text"
                            value={layer.name}
                            onChange={(e) =>
                              onRenameLayer(layer.id, e.target.value)
                            }
                            className="w-full h-8 px-2.5 rounded-md border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                          />
                        </div>

                        {/* Color Swatches */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-slate-600">
                            Warna
                          </span>
                          <div className="flex items-center gap-1.5">
                            {LAYER_COLOR_PALETTE.map((hex) => {
                              const active = layer.color === hex;
                              return (
                                <button
                                  key={hex}
                                  type="button"
                                  onClick={() => onUpdateColor(layer.id, hex)}
                                  aria-label={`Pilih warna ${hex}`}
                                  className={`h-5 w-5 rounded-full transition-transform ${
                                    active
                                      ? 'ring-2 ring-offset-1 ring-slate-900 scale-110'
                                      : 'hover:scale-110'
                                  }`}
                                  style={{ backgroundColor: hex }}
                                />
                              );
                            })}
                          </div>
                        </div>

                        {/* Opacity Slider */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-slate-600">
                              Transparansi
                            </span>
                            <span className="font-mono tabular-nums text-slate-700">
                              {Math.round(layer.opacity * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={20}
                            max={100}
                            step={5}
                            value={Math.round(layer.opacity * 100)}
                            onChange={(e) =>
                              onUpdateOpacity(
                                layer.id,
                                Number(e.target.value) / 100
                              )
                            }
                            className="w-full accent-slate-900 h-1.5 cursor-pointer"
                          />
                        </div>

                        {/* Reorder, Attribute Table & Load to Measure */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => onMoveLayer(layer.id, 'up')}
                              title="Naikkan urutan layer"
                              className="h-7 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-[11px] font-medium text-slate-700 inline-flex items-center gap-1"
                            >
                              <ArrowUp className="h-3 w-3" />
                              <span>Atas</span>
                            </button>
                            <button
                              type="button"
                              disabled={idx === layers.length - 1}
                              onClick={() => onMoveLayer(layer.id, 'down')}
                              title="Turunkan urutan layer"
                              className="h-7 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-[11px] font-medium text-slate-700 inline-flex items-center gap-1"
                            >
                              <ArrowDown className="h-3 w-3" />
                              <span>Bawah</span>
                            </button>
                          </div>

                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenAttributeTable(layer.id)}
                              className="h-7 px-2.5 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-medium text-blue-800 inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <Table2 className="h-3 w-3" />
                              <span>Tabel Atribut</span>
                            </button>
                            {canMeasure && (
                              <button
                                type="button"
                                onClick={() => onLoadLayerToMeasure(layer)}
                                className="h-7 px-2.5 rounded-md border border-teal-200 bg-teal-50 hover:bg-teal-100 text-[11px] font-medium text-teal-800 inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <Ruler className="h-3 w-3" />
                                <span>Ukur</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Compact Feature Summary */}
                        <div className="pt-1 border-t border-slate-200/70">
                          <p className="text-[11px] text-slate-500">
                            Sumber: <span className="font-mono text-slate-700">{layer.fileName}</span>
                            {' · '}
                            <span className="tabular-nums">{layer.features.length} fitur</span>
                          </p>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <div className="p-6 text-center space-y-4">
            <div className="mx-auto h-11 w-11 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center">
              <Layers className="h-5 w-5" />
            </div>
            <div className="space-y-1 max-w-xs mx-auto">
              <h3 className="text-sm font-semibold text-slate-900">
                Belum ada layer GIS yang dimuat
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Impor berkas GeoJSON, KML, KMZ, Shapefile (.zip/.shp), GPX, WKT, GML, TopoJSON, DXF, atau CSV untuk ditampilkan berlapis di peta 2D maupun 3D.
              </p>
            </div>
            <button
              type="button"
              onClick={onAddSampleLayer}
              className="h-9 px-4 rounded-lg border border-slate-200 hover:border-blue-300 hover:bg-blue-50/50 text-xs font-medium text-slate-700 hover:text-blue-800 transition-colors whitespace-nowrap"
            >
              Muat contoh layer GIS di area ini
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
