import { supabase, PHOTO_BUCKET } from './supabase'
import { PHOTO_LIMITS } from './constants'

/**
 * Valida e, se necessário, reduz a imagem no navegador (fotos de celular
 * costumam passar de 5 MB). O servidor revalida tipo e tamanho.
 */
export async function prepareImage(file: File): Promise<File> {
  if (!PHOTO_LIMITS.types.includes(file.type)) {
    throw new Error(`"${file.name}": formato não permitido. Use JPG, JPEG, PNG ou WEBP.`)
  }
  if (file.size <= 1.5 * 1024 * 1024) return file

  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) throw new Error(`"${file.name}": não foi possível ler a imagem.`)
  const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85))
  if (!blob || blob.size > PHOTO_LIMITS.maxBytes) {
    throw new Error(`"${file.name}": a imagem excede 5 MB mesmo após compressão.`)
  }
  return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

/** Envia as fotos para {uid}/{uuid}.ext e devolve os caminhos. */
export async function uploadPhotos(userId: string, files: File[]): Promise<string[]> {
  const paths: string[] = []
  try {
    for (const f of files) {
      const path = `${userId}/${crypto.randomUUID()}.${EXT[f.type] ?? 'jpg'}`
      const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, f, { contentType: f.type, upsert: false })
      if (error) throw error
      paths.push(path)
    }
    return paths
  } catch (e) {
    await removeUnattached(paths)
    throw e
  }
}

/** Remove uploads que não chegaram a ser vinculados (a política só permite esses). */
export async function removeUnattached(paths: string[]) {
  if (paths.length) await supabase.storage.from(PHOTO_BUCKET).remove(paths)
}

/** URLs temporárias (1 h) para fotos de bucket privado. */
export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {}
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 60 * 60)
  if (error) throw error
  const out: Record<string, string> = {}
  for (const item of data ?? []) if (item.path && item.signedUrl) out[item.path] = item.signedUrl
  return out
}
