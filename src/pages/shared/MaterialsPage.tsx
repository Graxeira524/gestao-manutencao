import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Package } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { MATERIAL_STATUS } from '@/lib/constants'
import { useRealtimeRefresh } from '@/lib/useRealtime'
import { useRole } from '@/contexts/AuthContext'
import { Select } from '@/components/ui/Field'
import { Alert, Card, EmptyState, PageHeader, Spinner } from '@/components/ui/misc'
import { MATERIAL_SELECT, MaterialCard, sortResponses, type MaterialRow } from '@/components/requests/Materials'

/** Engenheiro: todas as solicitações de material. Funcionário: somente as próprias (RLS). */
export function MaterialsPage() {
  const { isEngineer } = useRole()
  const [params, setParams] = useSearchParams()
  const [rows, setRows] = useState<MaterialRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const status = params.get('status') ?? (isEngineer ? 'aguardando_resposta' : '')
  const focus = params.get('id')

  const load = useCallback(async () => {
    let q = supabase.from('material_requests').select(MATERIAL_SELECT).order('created_at', { ascending: false }).limit(200)
    if (focus) q = q.eq('id', focus)
    else if (status) q = q.eq('status', status)
    const { data, error } = await q
    if (error) setError(errorMessage(error))
    else setRows(sortResponses((data as MaterialRow[]) ?? []))
    setLoading(false)
  }, [status, focus])

  useEffect(() => {
    void load()
  }, [load])
  useRealtimeRefresh(['material_requests'], load)

  return (
    <div>
      <PageHeader title="Solicitações de materiais" description={isEngineer ? 'Analise e responda os pedidos de material da equipe.' : 'Acompanhe os materiais que você solicitou.'} />
      <div className="mb-4 max-w-xs">
        <Select
          aria-label="Filtrar por situação"
          value={focus ? '' : status}
          onChange={(e) => setParams({ status: e.target.value }, { replace: true })}
          options={Object.entries(MATERIAL_STATUS).map(([v, s]) => ({ value: v, label: s.label }))}
          placeholder="Todas as situações"
        />
      </div>
      {error && <div className="mb-4"><Alert tone="danger">{error}</Alert></div>}
      {loading ? (
        <Spinner />
      ) : !rows.length ? (
        <Card><EmptyState icon={Package} title="Nenhuma solicitação de material" /></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {rows.map((m) => (
            <div key={m.id} className="card p-1">
              <MaterialCard m={m} canRespond={isEngineer} canComplement={!isEngineer} showRequest onChanged={load} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
