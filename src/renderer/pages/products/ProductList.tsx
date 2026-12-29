import { useDeferredValue, useEffect, useState } from 'react'
import { Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { formatMoney } from '@/domain/money'
import type { ProductListFilter, ProductRow } from '@/domain/products'
import { useArchiveProduct, useCategories, useProducts, useRestoreProduct, useSuppliers } from '@/hooks/useCatalog'
import { useSettings } from '@/hooks/useSettings'
import { ProductFormDialog } from './ProductFormDialog'
import { StockBadge } from '@/components/stock-badge'

const STOCK_LEVELS = ['all', 'out', 'low', 'in'] as const
const STATUSES = ['active', 'deleted', 'all'] as const

/** Features §4.2–§4.3 — filters, paginated table, dialog, archive/restore. */
export function ProductList({
  registerAdd
}: {
  registerAdd: (open: () => void) => void
}): React.JSX.Element {
  const { t } = useTranslation()
  const { data: settings } = useSettings()
  const { data: categories } = useCategories()
  const { data: suppliers } = useSuppliers()
  const archive = useArchiveProduct()
  const restore = useRestoreProduct()
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const [restoreId, setRestoreId] = useState<number | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ProductRow | null>(null)
  const [filter, setFilter] = useState<ProductListFilter>({
    search: '',
    categoryId: null,
    stockLevel: 'all',
    status: 'active',
    page: 1
  })

  const { data, isPending, isError, refetch } = useProducts({ ...filter, search: useDeferredValue(filter.search) })
  const patch = (p: Partial<ProductListFilter>): void =>
    setFilter((f) => ({ ...f, ...p, page: p.page ?? 1 }))

  const searching = filter.search.trim() !== '' || filter.categoryId !== null || filter.stockLevel !== 'all'

  const openCreate = (): void => {
    setEditing(null)
    setDialogOpen(true)
  }

  useEffect(() => {
    registerAdd(openCreate)
  })

  const openEdit = (product: ProductRow): void => {
    setEditing(product)
    setDialogOpen(true)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <Input
          className="col-span-2 w-full max-w-none sm:max-w-xs"
          placeholder={t('products.search')}
          value={filter.search}
          onChange={(e) => patch({ search: e.target.value })}
        />
        <Select
          value={filter.categoryId === null ? 'all' : String(filter.categoryId)}
          onValueChange={(v) => patch({ categoryId: v === 'all' ? null : Number(v) })}
        >
          <SelectTrigger id="fCategory" className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('products.allCategories')}</SelectItem>
            {(categories ?? []).map((c) => (
              <SelectItem key={c.id} value={String(c.id)}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filter.stockLevel} onValueChange={(v) => patch({ stockLevel: v as ProductListFilter['stockLevel'] })}>
          <SelectTrigger id="fStock" className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('products.allLevels')}</SelectItem>
            {STOCK_LEVELS.filter((l) => l !== 'all').map((l) => (
              <SelectItem key={l} value={l}>
                {t(`products.${l === 'out' ? 'outOfStock' : l === 'low' ? 'lowStock' : 'inStock'}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filter.status} onValueChange={(v) => patch({ status: v as ProductListFilter['status'] })}>
          <SelectTrigger id="fStatus" className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {t(`products.${s === 'active' ? 'activeProducts' : s === 'deleted' ? 'deletedProducts' : 'allProducts'}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isPending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : isError ? (
        <div className="flex items-center gap-4 rounded-lg border border-border p-6">
          <p>{t('products.loadFailed')}</p>
          <Button variant="outline" onClick={() => void refetch()}>
            {t('products.retry')}
          </Button>
        </div>
      ) : data.items.length === 0 ? (
        <div className="rounded-lg border border-border p-8 text-center">
          <p className="font-medium">{searching ? t('products.noResults') : t('products.noProducts')}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {searching ? t('products.noResultsHint') : t('products.noProductsHint')}
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2 md:hidden">
            {data.items.map((p) => (
              <div key={p.id} className="rounded-lg border border-border p-3">
                <div className="flex items-start justify-between gap-2">
                  <p
                    className={
                      p.archivedAt
                        ? 'min-w-0 truncate text-muted-foreground line-through'
                        : 'min-w-0 truncate font-medium'
                    }
                  >
                    {p.name}
                  </p>
                  <div className="flex shrink-0">
                    {p.archivedAt ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        title={t('products.restoreTitle')}
                        onClick={() => setRestoreId(p.id)}
                      >
                        <RotateCcw className="size-4" />
                      </Button>
                    ) : (
                      <>
                        <Button
                          variant="ghost"
                          size="icon"
                          title={t('products.editProduct')}
                          onClick={() => openEdit(p)}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title={t('products.archiveTitle')}
                          onClick={() => setConfirmId(p.id)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium tabular-nums">
                    {formatMoney(p.sellingPrice, settings?.general.currency ?? 'USD')}
                  </span>
                  <StockBadge qty={p.stockQty} unit={p.unit} threshold={p.minStock} />
                </div>
                {p.categoryName && (
                  <p className="mt-1 truncate text-xs text-muted-foreground">{p.categoryName}</p>
                )}
              </div>
            ))}
          </div>
          <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('products.colName')}</TableHead>
                <TableHead className="hidden md:table-cell">{t('products.colCategory')}</TableHead>
                <TableHead>{t('products.colPrice')}</TableHead>
                <TableHead>{t('products.colStock')}</TableHead>
                <TableHead className="text-right">{t('products.colActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    {p.archivedAt ? (
                      <span className="text-muted-foreground">
                        <s>{p.name}</s> ({t('products.deletedLabel')})
                      </span>
                    ) : (
                      p.name
                    )}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{p.categoryName ?? '—'}</TableCell>
                  <TableCell>{formatMoney(p.sellingPrice, settings?.general.currency ?? 'USD')}</TableCell>
                  <TableCell>
                    <StockBadge qty={p.stockQty} unit={p.unit} threshold={p.minStock} />
                  </TableCell>
                  <TableCell className="text-right">
                    {p.archivedAt ? (
                      <Button variant="ghost" size="icon" title={t('products.restoreTitle')} onClick={() => setRestoreId(p.id)}>
                        <RotateCcw className="size-4" />
                      </Button>
                    ) : (
                      <>
                        <Button variant="ghost" size="icon" title={t('products.editProduct')} onClick={() => openEdit(p)}>
                          <Pencil className="size-4" />
                        </Button>
                        <Button variant="ghost" size="icon" title={t('products.archiveTitle')} onClick={() => setConfirmId(p.id)}>
                          <Trash2 className="size-4" />
                        </Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {t('products.pageOf', { page: data.page, pages: data.totalPages })} ·{' '}
              {t('products.totalItems', { count: data.total })}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={data.page <= 1}
                onClick={() => setFilter((f) => ({ ...f, page: f.page - 1 }))}
              >
                ←
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={data.page >= data.totalPages}
                onClick={() => setFilter((f) => ({ ...f, page: f.page + 1 }))}
              >
                →
              </Button>
            </div>
          </div>
        </>
      )}

      <AlertDialog open={confirmId !== null} onOpenChange={(o) => !o && setConfirmId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('products.archiveTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('products.archiveDesc')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('products.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmId !== null) archive.mutate(confirmId)
                setConfirmId(null)
              }}
            >
              {t('settings.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={restoreId !== null} onOpenChange={(o) => !o && setRestoreId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('products.restoreTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('products.restoreDesc')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('products.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (restoreId !== null) restore.mutate(restoreId)
                setRestoreId(null)
              }}
            >
              {t('settings.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ProductFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        categories={categories ?? []}
        suppliers={suppliers ?? []}
        editing={editing}
      />
    </div>
  )
}
