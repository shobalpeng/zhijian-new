import { useEffect, useRef, useState } from 'react';
import { pb } from '@/lib/pocketbase';
import { LoadingText } from '@/components/common/list-parts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EyeSlashIcon } from '@heroicons/react/24/outline';
import { placeCoverMd5, type TravelPlace, type TravelVisit } from './travel-utils';

interface CityFilesResp {
  ok: boolean;
  name: string;
  total: number;
  shown: number;
  days: {
    day: string;
    addr?: string;
    items: { id: number; md5: string; fileType?: string; width?: number; height?: number }[];
  }[];
}

/** 地点详情一次最多显示的缩略图数量：默认先加载 48，点「查看更多」后最多到 120 */
const PHOTO_LIMIT_INITIAL = 48;
const PHOTO_LIMIT_MAX = 120;

function thumbUrl(md5?: string | null, size: 's260' | 'h220' = 's260') {
  if (!md5) return '';
  const token = pb.authStore.token;
  return `/api/zhijian/travel-thumb?md5=${encodeURIComponent(md5)}&size=${size}&token=${encodeURIComponent(token)}`;
}

export function MtThumb({
  md5,
  alt,
  className,
}: {
  md5?: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!md5 || failed) return <div className={className} />;
  return (
    <img
      src={thumbUrl(md5)}
      alt={alt}
      loading="lazy"
      className={className}
      onError={() => setFailed(true)}
    />
  );
}

/** 城市 / 国家详情：照片网格 + 隐藏入口 */
export function PlaceDetailDialog({
  place,
  visits,
  onClose,
  onHide,
  onSetCover,
}: {
  place: TravelPlace | null;
  visits: TravelVisit[];
  onClose: () => void;
  onHide: (place: TravelPlace) => void;
  onSetCover: (md5: string) => Promise<void> | void;
}) {
  const placeKey = place?.key;
  const [data, setData] = useState<CityFilesResp | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedYear, setSelectedYear] = useState<'all' | number>('all');
  const [coverSaving, setCoverSaving] = useState(false);
  const [photoLimit, setPhotoLimit] = useState(PHOTO_LIMIT_INITIAL);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadedScopeRef = useRef('');

  const handleSetCover = async (md5: string) => {
    if (coverSaving) return;
    setCoverSaving(true);
    try {
      await onSetCover(md5);
    } finally {
      setCoverSaving(false);
    }
  };

  useEffect(() => {
    setSelectedYear('all');
    setPhotoLimit(PHOTO_LIMIT_INITIAL);
    loadedScopeRef.current = '';
  }, [placeKey]);

  const yearParam = selectedYear === 'all' ? '' : `&year=${selectedYear}`;
  const scope = `${placeKey || ''}${yearParam}`;

  useEffect(() => {
    if (!placeKey) return;
    let alive = true;
    void (async () => {
      await Promise.resolve();
      if (!alive) return;
      const isMore = loadedScopeRef.current === scope;
      if (isMore) {
        setLoadingMore(true);
      } else {
        setData(null);
        setError('');
        setLoading(true);
      }
      try {
        const res = await pb.send<CityFilesResp>(
          `/api/zhijian/travel-city-files?key=${encodeURIComponent(placeKey)}&limit=${photoLimit}${yearParam}`,
          { method: 'GET' },
        );
        if (alive) {
          setData(res);
          loadedScopeRef.current = scope;
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : '照片加载失败');
      } finally {
        if (alive) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [placeKey, yearParam, scope, photoLimit]);

  if (!place) return null;

  const currentCover = placeCoverMd5(place);

  return (
    <Dialog open={!!place} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-10">
            <span className="truncate">{place.name}</span>
            <Badge variant="secondary" className="shrink-0 rounded-full text-xs">
              {place.count} 张照片
            </Badge>
          </DialogTitle>
          <DialogDescription>
            {place.kind === 'country' ? '国外足迹' : '国内足迹'}
            {visits.length > 0 ? ` · 去过 ${visits.length} 年` : ''}
            {data && data.total > data.shown
              ? ` · ${selectedYear === 'all' ? '显示最近' : `${selectedYear} 年`} ${data.shown} 张`
              : ''}
          </DialogDescription>
        </DialogHeader>

        {(visits.length > 0 || !!place.custom_cover_md5) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {visits.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedYear('all');
                    setPhotoLimit(PHOTO_LIMIT_INITIAL);
                  }}
                  className={`rounded-full px-2.5 py-1 text-xs transition-colors ${
                    selectedYear === 'all'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  全部
                </button>
                {visits.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setSelectedYear(v.year);
                      setPhotoLimit(PHOTO_LIMIT_INITIAL);
                    }}
                    className={`rounded-full px-2.5 py-1 text-xs transition-colors ${
                      selectedYear === v.year
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {v.year} 年 · {v.count} 张
                  </button>
                ))}
              </>
            )}
            {place.custom_cover_md5 && (
              <button
                type="button"
                disabled={coverSaving}
                onClick={() => void handleSetCover('')}
                className="relative rounded-full border border-dashed px-2.5 py-1 text-xs text-muted-foreground transition-colors after:absolute after:-inset-2 after:content-[''] hover:text-foreground disabled:opacity-50"
              >
                恢复默认封面
              </button>
            )}
          </div>
        )}

        {loading ? (
          <LoadingText rows={3} />
        ) : error ? (
          <p className="rounded-xl bg-destructive/10 px-3 py-4 text-sm text-destructive">{error}</p>
        ) : !data || data.days.length === 0 ? (
          <p className="rounded-xl bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">
            没有可显示的照片
          </p>
        ) : (
          <div className="space-y-4">
            {data.days.map((d) => (
              <div key={d.day} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-xs font-medium">{d.day}</span>
                  {d.addr && <span className="text-xs text-muted-foreground">{d.addr}</span>}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {d.items.map((it) => {
                    const isCover = it.md5 === currentCover;
                    return (
                      <div
                        key={`${it.id}-${it.md5}`}
                        className="relative overflow-hidden rounded-lg bg-muted"
                      >
                        <MtThumb
                          md5={it.md5}
                          alt={place.name}
                          className="aspect-square w-full overflow-hidden bg-muted object-cover"
                        />
                        {isCover ? (
                          <span className="absolute right-1 top-1 rounded-full bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground shadow">
                            封面
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={coverSaving}
                            onClick={() => void handleSetCover(it.md5)}
                            className="absolute inset-x-0 bottom-0 bg-black/45 py-1 text-center text-xs font-medium text-white backdrop-blur-[2px] transition-colors after:absolute after:inset-x-0 after:-top-7 after:bottom-0 after:content-[''] active:bg-black/60 disabled:opacity-60"
                          >
                            设为封面
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading &&
          !error &&
          data &&
          data.shown < data.total &&
          photoLimit < PHOTO_LIMIT_MAX && (
            <Button
              variant="outline"
              className="w-full rounded-xl"
              disabled={loadingMore}
              onClick={() => setPhotoLimit(PHOTO_LIMIT_MAX)}
            >
              {loadingMore
                ? '加载中…'
                : `查看更多（还可加载 ${Math.min(data.total, PHOTO_LIMIT_MAX) - data.shown} 张）`}
            </Button>
          )}

        <DialogFooter className="gap-2">
          <Button variant="ghost" className="rounded-xl text-muted-foreground" onClick={onClose}>
            关闭
          </Button>
          <Button
            variant="outline"
            className="rounded-xl text-destructive"
            onClick={() => onHide(place)}
          >
            <EyeSlashIcon className="mr-1 h-4 w-4" />
            隐藏该地点
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PlaceCard({
  place,
  visitCount,
  onSelect,
}: {
  place: TravelPlace;
  visitCount: number;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="overflow-hidden rounded-2xl bg-card p-2 text-left transition-colors active:opacity-70"
    >
      <MtThumb
        md5={placeCoverMd5(place)}
        alt={place.name}
        className="aspect-[4/3] w-full overflow-hidden rounded-xl bg-muted object-cover"
      />
      <div className="mt-2 flex items-center justify-between gap-2 px-0.5 pb-1">
        <span className="truncate text-sm font-medium">{place.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {place.count} 张{visitCount > 0 ? ` · ${visitCount} 年` : ''}
        </span>
      </div>
    </button>
  );
}
