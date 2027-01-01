'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/shared/EmptyState';
import { cn } from '@/lib/utils';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  className?: string;
  sortValue?: (row: T) => string | number;
  render: (row: T, index: number) => ReactNode;
}

interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T) => string;
  searchPlaceholder?: string;
  searchFn?: (row: T, query: string) => boolean;
  filterSlot?: ReactNode;
  showRowNumber?: boolean;
  defaultPageSize?: 10 | 25 | 50 | 100;
  emptyIcon: React.ComponentType<{ className?: string }>;
  emptyTitle: string;
  emptyDescription: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  onResetFilters?: () => void;
  hasActiveExternalFilter?: boolean;
  mobileCardRender?: (row: T, index: number) => ReactNode;
  leadingColumn?: {
    header: ReactNode;
    render: (row: T) => ReactNode;
    className?: string;
  };
}

export function DataTable<T>({
  data,
  columns,
  getRowKey,
  searchPlaceholder = 'Cari data...',
  searchFn,
  filterSlot,
  showRowNumber = true,
  defaultPageSize = 10,
  emptyIcon,
  emptyTitle,
  emptyDescription,
  emptyActionLabel,
  onEmptyAction,
  onResetFilters,
  hasActiveExternalFilter = false,
  mobileCardRender,
  leadingColumn,
}: DataTableProps<T>) {
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [pageSize, setPageSize] = useState<number>(defaultPageSize);
  const [page, setPage] = useState<number>(1);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !searchFn) return data;
    return data.filter((row) => searchFn(row, q));
  }, [data, query, searchFn]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return filtered;
    const copy = filtered.slice();
    copy.sort((a, b) => {
      const va = col.sortValue!(a);
      const vb = col.sortValue!(b);
      let cmp = 0;
      if (typeof va === 'number' && typeof vb === 'number') {
        cmp = va - vb;
      } else {
        cmp = String(va).localeCompare(String(vb), 'id');
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [filtered, sortKey, sortDir, columns]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageRows = sorted.slice(startIdx, startIdx + pageSize);

  const toggleSort = (key: string) => {
    setPage(1);
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortKey(null);
      setSortDir('asc');
    }
  };

  const isFiltered = query.trim().length > 0 || hasActiveExternalFilter;

  const handleClear = () => {
    setQuery('');
    setPage(1);
    onResetFilters?.();
  };

  return (
    <div className="space-y-3">
      {(searchFn || filterSlot) && (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {searchFn && (
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-[#52606D]" />
                <Input
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder={searchPlaceholder}
                  className="h-9 bg-white pl-8 pr-8 text-sm"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Hapus pencarian"
                    onClick={() => {
                      setQuery('');
                      setPage(1);
                    }}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[#52606D] hover:bg-slate-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
            {filterSlot}
          </div>
          {isFiltered && (
            <Button variant="ghost" size="sm" onClick={handleClear} className="self-start text-[#0B5E3B] sm:self-auto">
              Reset Filter
            </Button>
          )}
        </div>
      )}

      {pageRows.length === 0 ? (
        isFiltered ? (
          <EmptyState
            icon={Search}
            title="Data tidak ditemukan"
            description="Tidak ada catatan yang sesuai dengan kata kunci atau filter aktif saat ini."
            actionLabel="Reset Filter"
            onAction={handleClear}
          />
        ) : (
          <EmptyState
            icon={emptyIcon}
            title={emptyTitle}
            description={emptyDescription}
            actionLabel={emptyActionLabel}
            onAction={onEmptyAction}
          />
        )
      ) : (
        <>
          {/* Mobile Cards (optional override for denser operational lists) */}
          {mobileCardRender && (
            <div className="space-y-2.5 md:hidden">
              {pageRows.map((row, i) => (
                <div key={getRowKey(row)}>{mobileCardRender(row, startIdx + i + 1)}</div>
              ))}
            </div>
          )}

          {/* Desktop / Tablet Table */}
          <div
            className={cn(
              'overflow-hidden rounded-xl border border-[#DCE6DF] bg-white',
              mobileCardRender ? 'hidden md:block' : 'block'
            )}
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#DCE6DF] bg-[#F4F8F5] text-xs font-semibold tracking-wide text-[#52606D]">
                    {leadingColumn && (
                      <th className={cn('w-10 px-3 py-3 text-center', leadingColumn.className)}>
                        {leadingColumn.header}
                      </th>
                    )}
                    {showRowNumber && (
                      <th className="w-12 px-3 py-3 text-center">No</th>
                    )}
                    {columns.map((col) => {
                      const alignClass =
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                          ? 'text-center'
                          : 'text-left';
                      const isSorted = sortKey === col.key;
                      return (
                        <th key={col.key} className={cn('px-3 py-3 whitespace-nowrap', alignClass, col.className)}>
                          {col.sortValue ? (
                            <button
                              type="button"
                              onClick={() => toggleSort(col.key)}
                              className={cn(
                                'inline-flex items-center gap-1 font-semibold hover:text-[#0B5E3B]',
                                col.align === 'right' && 'flex-row-reverse'
                              )}
                            >
                              <span>{col.header}</span>
                              {isSorted ? (
                                sortDir === 'asc' ? (
                                  <ArrowUp className="h-3.5 w-3.5 text-[#0B5E3B]" />
                                ) : (
                                  <ArrowDown className="h-3.5 w-3.5 text-[#0B5E3B]" />
                                )
                              ) : (
                                <ArrowUpDown className="h-3 w-3 opacity-50" />
                              )}
                            </button>
                          ) : (
                            col.header
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF3EE]">
                  {pageRows.map((row, i) => (
                    <tr
                      key={getRowKey(row)}
                      className="transition-colors hover:bg-[#F8FAF6]"
                    >
                      {leadingColumn && (
                        <td className="px-3 py-3 text-center align-middle">
                          {leadingColumn.render(row)}
                        </td>
                      )}
                      {showRowNumber && (
                        <td className="px-3 py-3 text-center text-xs text-[#52606D] tabular-nums align-middle">
                          {startIdx + i + 1}
                        </td>
                      )}
                      {columns.map((col) => {
                        const alignClass =
                          col.align === 'right'
                            ? 'text-right'
                            : col.align === 'center'
                            ? 'text-center'
                            : 'text-left';
                        return (
                          <td
                            key={col.key}
                            className={cn('px-3 py-3 align-middle text-[#1F2937]', alignClass, col.className)}
                          >
                            {col.render(row, startIdx + i + 1)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-col gap-2 text-xs text-[#52606D] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <span className="tabular-nums">
                Menampilkan {startIdx + 1}–{Math.min(startIdx + pageSize, sorted.length)} dari {sorted.length} data
              </span>
              <span className="text-[#CBDACE]">|</span>
              <label className="inline-flex items-center gap-1.5">
                <span>Baris:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="h-7 rounded-md border border-[#CFDCD3] bg-white px-1.5 text-xs text-[#1F2937] focus:border-[#0B5E3B] focus:outline-none"
                >
                  {[10, 25, 50, 100].map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Sebelumnya</span>
              </Button>
              <span className="px-2 tabular-nums">
                Hal {safePage} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                <span>Berikutnya</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
