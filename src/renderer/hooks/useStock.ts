import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import type { StockAdjustInput } from '@/domain/stock'

/** Left-pane product search (features §5.1). Query key includes the text. */
export function useProductSearch(query: string) {
  return useQuery({
    queryKey: ['product-search', query],
    queryFn: () => window.api.products.search(query),
    placeholderData: keepPreviousData
  })
}

/** Price trail for the selected product (movement log, priced rows only). */
export function usePriceHistory(productId: number | null) {
  return useQuery({
    queryKey: ['price-history', productId],
    queryFn: () => window.api.stock.history(productId as number),
    enabled: productId !== null
  })
}

export function useAdjustStock() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: StockAdjustInput) => window.api.stock.adjust(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['product-search'] })
      void queryClient.invalidateQueries({ queryKey: ['price-history'] })
      // The POS grid is its own query: without this the new quantity only
      // shows after a page refresh.
      void queryClient.invalidateQueries({ queryKey: ['pos-catalog'] })
      // Stock level feeds the dashboard counters (low stock, inventory value,
      // turnover) and the reports.
      void queryClient.invalidateQueries({
        predicate: (q) => {
          const k = String(q.queryKey[0] ?? '')
          return k.startsWith('dash-') || k.startsWith('report-')
        }
      })
      toast.success(t('stock.updated'))
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : t('products.actionFailed'))
    }
  })
}
