import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Download,
  Focus,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  Search,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { GisFeature, GisLayer } from '../types/maps';
import {
  exportLayerAttributesToCsvFile,
  exportLayerToGeoJsonFile,
  triggerFileDownload,
} from '../utils/gisExport';

interface AttributeTableDrawerProps {
  layers: GisLayer[];
  activeLayerId: string;
  selectedFeatureId: string | null;
  onSelectLayer: (layerId: string) => void;
  onFocusFeature: (layer: GisLayer, feature: GisFeature) => void;
  onUpdateFeature: (
    layerId: string,
    featureId: string,
    name: string,
    properties: Record<string, string | number | boolean | null>
  ) => void;
  onAddColumn: (layerId: string, columnName: string, defaultValue: string) => void;
  onDeleteFeature: (layerId: string, featureId: string) => void;
  onClose: () => void;
}

type SortDir = 'asc' | 'desc';

function formatGeomType(type: GisFeature['geometry']['type']): string {
  if (type === 'Polygon') return 'Poligon';
  if (type === 'LineString') return 'Garis';
  return 'Titik';
}

function parseCellValue(raw: string): string | number | boolean | null {
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
  }
  return raw;
}

export const AttributeTableDrawer: React.FC<AttributeTableDrawerProps> = ({
  layers,
  activeLayerId,
  selectedFeatureId,
  onSelectLayer,
  onFocusFeature,
  onUpdateFeature,
  onAddColumn,
  onDeleteFeature,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [isExpandedHeight, setIsExpandedHeight] = useState(false);

  // Inline row edit state
  const [editingFeatureId, setEditingFeatureId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftProps, setDraftProps] = useState<Record<string, string>>({});

  // Add new column state
  const [showAddCol, setShowAddCol] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColDefault, setNewColDefault] = useState('');

  const activeLayer = useMemo(
    () => layers.find((l) => l.id === activeLayerId) ?? layers[0] ?? null,
    [layers, activeLayerId]
  );

  // Reset edit & sort state when switching layer
  useEffect(() => {
    setEditingFeatureId(null);
    setSortCol(null);
    setSearchQuery('');
    setShowAddCol(false);
  }, [activeLayer?.id]);

  // Discover all attribute columns across the active layer
  const columns = useMemo(() => {
    if (!activeLayer) return [];
    const seen = new Set<string>();
    for (const feat of activeLayer.features) {
      for (const key of Object.keys(feat.properties)) {
        seen.add(key);
      }
    }
    return Array.from(seen);
  }, [activeLayer]);

  // Filter & sort rows
  const displayRows = useMemo(() => {
    if (!activeLayer) return [];
    const q = searchQuery.trim().toLowerCase();

    const filtered = activeLayer.features
      .map((feature, originalIndex) => ({ feature, originalIndex }))
      .filter(({ feature }) => {
        if (!q) return true;
        if (feature.name.toLowerCase().includes(q)) return true;
        if (formatGeomType(feature.geometry.type).toLowerCase().includes(q)) {
          return true;
        }
        return Object.values(feature.properties).some((v) =>
          v !== null && String(v).toLowerCase().includes(q)
        );
      });

    if (!sortCol) return filtered;

    const dirMult = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      let va: string | number = '';
      let vb: string | number = '';

      if (sortCol === '__index') {
        va = a.originalIndex;
        vb = b.originalIndex;
      } else if (sortCol === '__name') {
        va = a.feature.name;
        vb = b.feature.name;
      } else if (sortCol === '__geom') {
        va = formatGeomType(a.feature.geometry.type);
        vb = formatGeomType(b.feature.geometry.type);
      } else {
        const ra = a.feature.properties[sortCol];
        const rb = b.feature.properties[sortCol];
        va = typeof ra === 'number' ? ra : ra == null ? '' : String(ra);
        vb = typeof rb === 'number' ? rb : rb == null ? '' : String(rb);
      }

      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * dirMult;
      }
      return String(va).localeCompare(String(vb), 'id', { numeric: true }) * dirMult;
    });
  }, [activeLayer, searchQuery, sortCol, sortDir]);

  if (!activeLayer) return null;

  const toggleSort = (colKey: string) => {
    if (sortCol === colKey) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(colKey);
      setSortDir('asc');
    }
  };

  const renderSortIcon = (colKey: string) => {
    if (sortCol !== colKey) {
      return <ArrowUpDown className="h-3 w-3 text-slate-400 shrink-0" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-blue-700 shrink-0" />
    ) : (
      <ArrowDown className="h-3 w-3 text-blue-700 shrink-0" />
    );
  };

  const startEditingRow = (feature: GisFeature) => {
    setEditingFeatureId(feature.id);
    setDraftName(feature.name);
    const nextDraft: Record<string, string> = {};
    for (const col of columns) {
      const val = feature.properties[col];
      nextDraft[col] = val === null || val === undefined ? '' : String(val);
    }
    setDraftProps(nextDraft);
  };

  const commitEditingRow = (feature: GisFeature) => {
    const parsedProps: Record<string, string | number | boolean | null> = {
      ...feature.properties,
    };
    for (const col of columns) {
      parsedProps[col] = parseCellValue(draftProps[col] ?? '');
    }
    onUpdateFeature(
      activeLayer.id,
      feature.id,
      draftName.trim() || feature.name,
      parsedProps
    );
    setEditingFeatureId(null);
  };

  const handleSubmitAddColumn = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newColName.trim();
    if (!cleaned) return;
    onAddColumn(activeLayer.id, cleaned, newColDefault.trim());
    setNewColName('');
    setNewColDefault('');
    setShowAddCol(false);
  };

  return (
    <section
      aria-label="Tabel atribut layer GIS"
      className={`bg-white border-t border-slate-200 flex flex-col shrink-0 z-10 ${
        isExpandedHeight ? 'h-[48vh] min-h-[280px]' : 'h-[260px] min-h-[200px]'
      }`}
    >
      {/* Top Toolbar */}
      <div className="min-h-10 px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Left: Layer Switcher & Metadata */}
        <div className="flex items-center gap-2 min-w-0">
          <Table2 className="h-4 w-4 text-slate-600 shrink-0" />
          <span
            className="h-2.5 w-2.5 rounded-sm shrink-0 border border-black/15"
            style={{ backgroundColor: activeLayer.color }}
            aria-hidden="true"
          />

          {layers.length > 1 ? (
            <select
              aria-label="Pilih layer untuk tabel atribut"
              value={activeLayer.id}
              onChange={(e) => onSelectLayer(e.target.value)}
              className="h-7 max-w-[200px] pl-2 pr-6 rounded-md border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-600 truncate"
            >
              {layers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.features.length})
                </option>
              ))}
            </select>
          ) : (
            <h3 className="text-xs font-semibold text-slate-900 truncate max-w-[200px]">
              {activeLayer.name}
            </h3>
          )}

          <span className="hidden sm:inline text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
            {displayRows.length === activeLayer.features.length
              ? `${activeLayer.features.length} fitur`
              : `${displayRows.length} dari ${activeLayer.features.length} fitur`}
            {' · '}
            {columns.length} kolom
          </span>
        </div>

        {/* Right: Search, Add Column, Export & Window Actions */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari atribut..."
              aria-label="Cari atribut fitur"
              className="h-7 w-36 sm:w-44 pl-7 pr-6 rounded-md border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Hapus pencarian"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowAddCol((v) => !v)}
            className={`h-7 px-2 rounded-md border text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
              showAddCol
                ? 'border-blue-600 bg-blue-50 text-blue-800'
                : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Kolom</span>
          </button>

          <button
            type="button"
            onClick={() =>
              triggerFileDownload(
                exportLayerAttributesToCsvFile(
                  activeLayer,
                  displayRows.map((r) => r.feature)
                )
              )
            }
            title="Ekspor tabel atribut ke CSV"
            className="h-7 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <Download className="h-3 w-3" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={() =>
              triggerFileDownload(exportLayerToGeoJsonFile(activeLayer))
            }
            title="Simpan layer beserta perubahan atribut ke GeoJSON"
            className="h-7 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <Download className="h-3 w-3" />
            <span>GeoJSON</span>
          </button>

          <span className="h-4 w-px bg-slate-200 mx-0.5" aria-hidden="true" />

          <button
            type="button"
            onClick={() => setIsExpandedHeight((v) => !v)}
            title={isExpandedHeight ? 'Perkecil tinggi tabel' : 'Perbesar tinggi tabel'}
            aria-label={
              isExpandedHeight ? 'Perkecil tinggi tabel' : 'Perbesar tinggi tabel'
            }
            className="h-7 w-7 rounded-md hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors"
          >
            {isExpandedHeight ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Tutup tabel atribut"
            aria-label="Tutup tabel atribut"
            className="h-7 w-7 rounded-md hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Optional Inline Add Column Form */}
      {showAddCol && (
        <form
          onSubmit={handleSubmitAddColumn}
          className="px-3 py-2 bg-blue-50/60 border-b border-blue-200/80 flex flex-wrap items-center gap-2 shrink-0"
        >
          <span className="text-[11px] font-semibold text-blue-900 whitespace-nowrap">
            Tambah Kolom Atribut:
          </span>
          <input
            type="text"
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder="Nama kolom (mis. pemilik)"
            required
            className="h-7 px-2.5 rounded-md border border-blue-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-600 w-44"
          />
          <input
            type="text"
            value={newColDefault}
            onChange={(e) => setNewColDefault(e.target.value)}
            placeholder="Nilai awal (opsional)"
            className="h-7 px-2.5 rounded-md border border-blue-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-600 w-40"
          />
          <button
            type="submit"
            className="h-7 px-3 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium transition-colors whitespace-nowrap"
          >
            Tambahkan
          </button>
          <button
            type="button"
            onClick={() => setShowAddCol(false)}
            className="h-7 px-2.5 rounded-md text-xs text-slate-600 hover:text-slate-900 whitespace-nowrap"
          >
            Batal
          </button>
        </form>
      )}

      {/* High-Density Scrollable Attribute Table */}
      <div className="flex-1 overflow-auto panel-scroll">
        {displayRows.length > 0 ? (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="py-2 px-3 font-semibold text-slate-600 whitespace-nowrap w-12">
                  <button
                    type="button"
                    onClick={() => toggleSort('__index')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    <span>#</span>
                    {renderSortIcon('__index')}
                  </button>
                </th>
                <th className="py-2 px-3 font-semibold text-slate-600 whitespace-nowrap min-w-[150px]">
                  <button
                    type="button"
                    onClick={() => toggleSort('__name')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    <span>Nama Fitur</span>
                    {renderSortIcon('__name')}
                  </button>
                </th>
                <th className="py-2 px-3 font-semibold text-slate-600 whitespace-nowrap w-24">
                  <button
                    type="button"
                    onClick={() => toggleSort('__geom')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    <span>Geometri</span>
                    {renderSortIcon('__geom')}
                  </button>
                </th>
                {columns.map((col) => (
                  <th
                    key={col}
                    className="py-2 px-3 font-semibold text-slate-600 whitespace-nowrap min-w-[120px]"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(col)}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      <span>{col}</span>
                      {renderSortIcon(col)}
                    </button>
                  </th>
                ))}
                <th className="py-2 px-3 font-semibold text-slate-600 whitespace-nowrap text-right w-24 sticky right-0 bg-slate-50 border-l border-slate-200">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayRows.map(({ feature, originalIndex }) => {
                const isSelected = selectedFeatureId === feature.id;
                const isEditing = editingFeatureId === feature.id;

                return (
                  <tr
                    key={feature.id}
                    onClick={() => {
                      if (!isEditing) onFocusFeature(activeLayer, feature);
                    }}
                    onDoubleClick={() => {
                      if (!isEditing) startEditingRow(feature);
                    }}
                    className={`transition-colors ${
                      isEditing
                        ? 'bg-amber-50/50'
                        : isSelected
                          ? 'bg-blue-50/80'
                          : 'hover:bg-slate-50 cursor-pointer'
                    }`}
                  >
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {originalIndex + 1}
                    </td>

                    <td className="py-2 px-3 text-slate-900 font-medium whitespace-nowrap">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitEditingRow(feature);
                            if (e.key === 'Escape') setEditingFeatureId(null);
                          }}
                          className="h-7 w-full min-w-[120px] px-2 rounded border border-blue-400 bg-white text-xs text-slate-900 focus:outline-none"
                        />
                      ) : (
                        <span className="block max-w-[200px] truncate">
                          {feature.name}
                        </span>
                      )}
                    </td>

                    <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                      {formatGeomType(feature.geometry.type)}
                    </td>

                    {columns.map((col) => {
                      const val = feature.properties[col];
                      const isNumeric = typeof val === 'number';
                      return (
                        <td
                          key={col}
                          className={`py-2 px-3 whitespace-nowrap ${
                            isNumeric
                              ? 'font-mono tabular-nums text-slate-800'
                              : 'text-slate-700'
                          }`}
                        >
                          {isEditing ? (
                            <input
                              type="text"
                              value={draftProps[col] ?? ''}
                              onChange={(e) =>
                                setDraftProps((prev) => ({
                                  ...prev,
                                  [col]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitEditingRow(feature);
                                if (e.key === 'Escape') setEditingFeatureId(null);
                              }}
                              className="h-7 w-full min-w-[96px] px-2 rounded border border-blue-400 bg-white text-xs text-slate-900 font-mono focus:outline-none"
                            />
                          ) : (
                            <span className="block max-w-[220px] truncate">
                              {val === null || val === undefined || val === ''
                                ? '—'
                                : String(val)}
                            </span>
                          )}
                        </td>
                      );
                    })}

                    <td
                      onClick={(e) => e.stopPropagation()}
                      className={`py-1.5 px-2 whitespace-nowrap text-right sticky right-0 border-l border-slate-100 ${
                        isEditing
                          ? 'bg-amber-50'
                          : isSelected
                            ? 'bg-blue-50'
                            : 'bg-white'
                      }`}
                    >
                      <div className="inline-flex items-center gap-0.5">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => commitEditingRow(feature)}
                              title="Simpan perubahan baris"
                              aria-label="Simpan perubahan baris"
                              className="h-7 w-7 rounded hover:bg-teal-100 text-teal-700 flex items-center justify-center"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingFeatureId(null)}
                              title="Batal edit"
                              aria-label="Batal edit"
                              className="h-7 w-7 rounded hover:bg-slate-200 text-slate-600 flex items-center justify-center"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onFocusFeature(activeLayer, feature)}
                              title="Fokuskan ke fitur di peta"
                              aria-label={`Fokuskan ke ${feature.name}`}
                              className="h-7 w-7 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 flex items-center justify-center"
                            >
                              <Focus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditingRow(feature)}
                              title="Edit atribut baris"
                              aria-label={`Edit atribut ${feature.name}`}
                              className="h-7 w-7 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 flex items-center justify-center"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onDeleteFeature(activeLayer.id, feature.id)
                              }
                              title="Hapus fitur dari layer"
                              aria-label={`Hapus ${feature.name}`}
                              className="h-7 w-7 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 flex items-center justify-center"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="h-full flex flex-col items-center justify-center p-4 text-center gap-2">
            <p className="text-xs text-slate-500">
              {searchQuery
                ? `Tidak ada fitur yang cocok dengan pencarian "${searchQuery}".`
                : 'Layer ini belum memiliki fitur untuk ditampilkan.'}
            </p>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs font-medium text-blue-700 hover:underline"
              >
                Reset pencarian
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
