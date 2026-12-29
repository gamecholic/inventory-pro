import { useTranslation } from 'react-i18next'
import { subDays } from 'date-fns'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toLocalDateInput } from '@/domain/dates'

/**
 * Shared local date + time inputs for recording a forgotten/late sale or
 * correcting an existing sale's date. Future dates are capped in the picker
 * and surfaced via `error`.
 */
export function SaleDateFields({
  idPrefix,
  dateStr,
  timeStr,
  onDateChange,
  onTimeChange,
  error
}: {
  idPrefix: string
  dateStr: string
  timeStr: string
  onDateChange: (value: string) => void
  onTimeChange: (value: string) => void
  error: 'invalid' | 'future' | null
}): React.JSX.Element {
  const { t } = useTranslation()
  const maxDate = toLocalDateInput(new Date())
  const dateId = `${idPrefix}-date`
  const timeId = `${idPrefix}-time`

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor={dateId} className="text-xs text-muted-foreground">
            {t('sales.dateLabel')}
          </Label>
          <Input
            id={dateId}
            type="date"
            max={maxDate}
            value={dateStr}
            onChange={(e) => onDateChange(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={timeId} className="text-xs text-muted-foreground">
            {t('sales.timeLabel')}
          </Label>
          <Input
            id={timeId}
            type="time"
            value={timeStr}
            onChange={(e) => onTimeChange(e.target.value)}
          />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={() => onDateChange(toLocalDateInput(subDays(new Date(), 1)))}
        >
          {t('sales.yesterday')}
        </Button>
        {error && (
          <p className="text-xs text-destructive" role="alert">
            {error === 'future' ? t('sales.futureDateError') : t('sales.invalidDateError')}
          </p>
        )}
      </div>
    </div>
  )
}
