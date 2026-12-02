import { useEffect, useState } from 'react'
import { ImageOff, ImagePlus, Loader2, X } from 'lucide-react'
import { PHOTO_LIMITS } from '@/lib/constants'
import { fmtBytes } from '@/lib/format'
import { prepareImage, signedUrls } from '@/lib/photos'
import { Modal } from '@/components/ui/misc'

/** Seleção de até 3 fotos com pré-visualização e validação local. */
export function PhotoPicker({ files, onChange, onError, disabled }: { files: File[]; onChange: (f: File[]) => void; onError: (msg: string) => void; disabled?: boolean }) {
  const [previews, setPreviews] = useState<string[]>([])
  const [processing, setProcessing] = useState(false)

  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f))
    setPreviews(urls)
    return () => urls.forEach((u) => URL.revokeObjectURL(u))
  }, [files])

  async function add(list: FileList | null) {
    if (!list?.length) return
    const incoming = Array.from(list)
    if (files.length + incoming.length > PHOTO_LIMITS.max) {
      onError(`Você pode anexar no máximo ${PHOTO_LIMITS.max} fotografias.`)
      return
    }
    setProcessing(true)
    try {
      const prepared: File[] = []
      for (const f of incoming) prepared.push(await prepareImage(f))
      onChange([...files, ...prepared])
    } catch (e) {
      onError((e as Error).message)
    } finally {
      setProcessing(false)
    }
  }

  return (
    <div>
      <div className="grid grid-cols-3 gap-3">
        {files.map((f, i) => (
          <div key={i} className="group relative aspect-square overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
            {previews[i] && <img src={previews[i]} alt={`Pré-visualização ${i + 1}`} className="size-full object-cover" />}
            <div className="absolute inset-x-0 bottom-0 bg-slate-950/60 px-2 py-1 text-[11px] text-white">{fmtBytes(f.size)}</div>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(files.filter((_, j) => j !== i))}
              className="absolute top-1.5 right-1.5 rounded-full bg-slate-950/70 p-1 text-white hover:bg-red-600"
              aria-label={`Remover foto ${i + 1}`}
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        {files.length < PHOTO_LIMITS.max && (
          <label className={`flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-slate-300 text-slate-500 transition hover:border-brand-500 hover:text-brand-600 dark:border-slate-700 ${disabled ? 'pointer-events-none opacity-50' : ''}`}>
            {processing ? <Loader2 className="size-6 animate-spin" /> : <ImagePlus className="size-6" />}
            <span className="px-2 text-center text-xs">{processing ? 'Processando...' : 'Adicionar foto'}</span>
            <input type="file" accept={PHOTO_LIMITS.accept} multiple className="sr-only" disabled={disabled || processing} onChange={(e) => { void add(e.target.files); e.target.value = '' }} />
          </label>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-500">Até {PHOTO_LIMITS.max} fotos · JPG, JPEG, PNG ou WEBP · máx. 5 MB cada (imagens grandes são reduzidas automaticamente).</p>
    </div>
  )
}

/** Galeria de fotos de bucket privado (URLs assinadas temporárias). */
export function PhotoGallery({ paths }: { paths: string[] }) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const key = paths.join('|')

  useEffect(() => {
    let active = true
    signedUrls(paths)
      .then((u) => active && setUrls(u))
      .catch(() => active && setFailed(true))
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!paths.length) return <p className="text-sm text-slate-500">Nenhuma foto anexada.</p>
  if (failed) return <p className="flex items-center gap-2 text-sm text-slate-500"><ImageOff className="size-4" /> Não foi possível carregar as fotos.</p>

  return (
    <>
      <div className="grid grid-cols-3 gap-3">
        {paths.map((p, i) => (
          <button key={p} type="button" onClick={() => urls[p] && setOpen(urls[p]!)} className="aspect-square overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
            {urls[p] ? <img src={urls[p]} alt={`Foto ${i + 1} da solicitação`} className="size-full object-cover transition hover:scale-105" loading="lazy" /> : <Loader2 className="m-auto size-5 animate-spin text-slate-400" />}
          </button>
        ))}
      </div>
      <Modal open={!!open} onClose={() => setOpen(null)} title="Fotografia" size="lg">
        {open && <img src={open} alt="Foto ampliada" className="mx-auto max-h-[70vh] rounded-lg object-contain" />}
      </Modal>
    </>
  )
}
