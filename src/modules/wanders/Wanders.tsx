import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { MapIcon, PencilIcon, TrashIcon } from '@heroicons/react/24/outline';
import { useCollection } from '@/hooks/use-collection';
import { EmptyState, LoadMoreButton, LoadingText, PageHeader } from '@/components/common/list-parts';
import { ImageCarousel } from '@/components/common/image-carousel';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Card, CardContent } from '@/components/ui/card';
import { COLLECTION_ID, formatDate, imageUrls } from '@/lib/format';

interface Wander {
  id: string;
  location: string;
  date: string;
  images?: string[];
  mood?: string;
  creator?: string;
}

export function WandersPage() {
  const navigate = useNavigate();
  const list = useCollection<Wander>('wanders', { sort: '-date' });

  const [deleteTarget, setDeleteTarget] = useState<Wander | null>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmRemove = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await list.remove(deleteTarget.id);
      toast.success('已删除');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4 pb-4">
      <PageHeader
        title="城市漫游"
        subtitle={`共 ${list.total} 次`}
        action={
          <Button asChild className="rounded-xl">
            <Link to="/wanders/new">新增</Link>
          </Button>
        }
      />

      {list.loading && list.records.length === 0 ? (
        <LoadingText />
      ) : list.records.length === 0 ? (
        <EmptyState
          text="还没有漫游记录，记一次吧"
          action={
            <Button asChild className="rounded-xl">
              <Link to="/wanders/new">记一次</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {list.records.map((w) => (
            <Card key={w.id} className="rounded-2xl">
              <CardContent className="space-y-3 pt-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2">
                    <MapIcon className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{w.location}</p>
                      <p className="text-xs text-muted-foreground">{formatDate(w.date)}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="rounded-xl text-muted-foreground"
                      aria-label="编辑"
                      onClick={() => navigate(`/wanders/${w.id}/edit`)}
                    >
                      <PencilIcon className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="rounded-xl text-muted-foreground"
                      aria-label="删除"
                      onClick={() => setDeleteTarget(w)}
                    >
                      <TrashIcon className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                {w.mood && <p className="text-sm text-muted-foreground">{w.mood}</p>}

                <ImageCarousel
                  urls={imageUrls(COLLECTION_ID.wanders, w.id, w.images, '600x0')}
                  alt={w.location}
                />
              </CardContent>
            </Card>
          ))}
        </div>

      )}

        <LoadMoreButton
          hasMore={list.hasMore}
          remaining={list.remaining}
          loading={list.loadingMore}
          onClick={() => void list.loadMore()}
        />

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>删除这条漫游记录？</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.location ? '「' + deleteTarget.location + '」' : ''}
              <br />
              删除后无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl" disabled={deleting}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              className="rounded-xl"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void confirmRemove();
              }}
            >
              {deleting ? '删除中…' : '删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
