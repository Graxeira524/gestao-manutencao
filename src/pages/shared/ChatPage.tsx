import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, MessageSquare, Send } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { fmtDateTime, fmtRelative } from '@/lib/format'
import type { Conversation, Message } from '@/lib/types'
import { useAuth, useRole } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Alert, Avatar, Card, EmptyState, PageHeader, Spinner } from '@/components/ui/misc'

interface Contact {
  employeeId: string
  name: string
  subtitle: string
  conversationId: string | null
  lastMessageAt: string | null
  unread: number
}

/**
 * Chat privado engenheiro <-> funcionário. O isolamento é garantido pelo RLS
 * (somente participantes leem/enviam) e as mensagens chegam via Realtime.
 */
export function ChatPage() {
  const { session } = useAuth()
  const { isEngineer } = useRole()
  const toast = useToast()
  const uid = session!.user.id
  const [params, setParams] = useSearchParams()
  const [contacts, setContacts] = useState<Contact[]>([])
  const [activeConv, setActiveConv] = useState<string | null>(params.get('c'))
  const [messages, setMessages] = useState<Message[]>([])
  const [peerName, setPeerName] = useState('')
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)
  const activeRef = useRef(activeConv)
  activeRef.current = activeConv

  // Lista de contatos (engenheiro) ou conversa única (funcionário)
  const loadContacts = useCallback(async () => {
    const [convRes, unreadRes] = await Promise.all([
      supabase.from('conversations').select('*'),
      supabase.from('messages').select('conversation_id').is('read_at', null).neq('sender_id', uid),
    ])
    const convs = (convRes.data as Conversation[]) ?? []
    const unread: Record<string, number> = {}
    for (const m of unreadRes.data ?? []) unread[m.conversation_id] = (unread[m.conversation_id] ?? 0) + 1

    if (isEngineer) {
      const { data: emps } = await supabase
        .from('employees')
        .select('id, registration, specialty, profile:profiles!employees_id_fkey(full_name)')
        .eq('active', true)
      const list: Contact[] = ((emps ?? []) as unknown as { id: string; registration: string; specialty: string | null; profile: { full_name: string } | null }[]).map((e) => {
        const c = convs.find((x) => x.employee_id === e.id)
        return {
          employeeId: e.id,
          name: e.profile?.full_name ?? e.registration,
          subtitle: [e.registration, e.specialty].filter(Boolean).join(' · '),
          conversationId: c?.id ?? null,
          lastMessageAt: c?.last_message_at ?? null,
          unread: c ? (unread[c.id] ?? 0) : 0,
        }
      })
      list.sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? '') || a.name.localeCompare(b.name))
      setContacts(list)
    } else {
      const { data, error } = await supabase.rpc('get_or_create_conversation')
      if (error) setError(errorMessage(error))
      else setActiveConv(data as string)
    }
    setLoading(false)
  }, [isEngineer, uid])

  useEffect(() => {
    void loadContacts()
  }, [loadContacts])

  // Mensagens da conversa ativa
  useEffect(() => {
    if (!activeConv) return
    let cancelled = false
    ;(async () => {
      const [{ data: conv }, { data: msgs }] = await Promise.all([
        supabase.from('conversations').select('engineer_id, employee_id').eq('id', activeConv).maybeSingle(),
        supabase.from('messages').select('*').eq('conversation_id', activeConv).order('created_at').limit(500),
      ])
      if (cancelled) return
      setMessages((msgs as Message[]) ?? [])
      if (conv) {
        const peer = conv.engineer_id === uid ? conv.employee_id : conv.engineer_id
        const { data: p } = await supabase.from('profiles').select('full_name').eq('id', peer).maybeSingle()
        if (!cancelled) setPeerName(p?.full_name ?? (isEngineer ? 'Funcionário' : 'Engenheiro responsável'))
      }
      await supabase.rpc('mark_conversation_read', { p_conversation_id: activeConv })
      setContacts((cs) => cs.map((c) => (c.conversationId === activeConv ? { ...c, unread: 0 } : c)))
    })()
    return () => {
      cancelled = true
    }
  }, [activeConv, uid, isEngineer])

  // Realtime: novas mensagens em qualquer conversa do usuário (RLS filtra)
  useEffect(() => {
    const channel = supabase
      .channel(`chat:${uid}:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const m = payload.new as Message
        if (m.conversation_id === activeRef.current) {
          setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]))
          if (m.sender_id !== uid) void supabase.rpc('mark_conversation_read', { p_conversation_id: m.conversation_id })
        } else if (m.sender_id !== uid) {
          setContacts((cs) => cs.map((c) => (c.conversationId === m.conversation_id ? { ...c, unread: c.unread + 1, lastMessageAt: m.created_at } : c)))
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (payload) => {
        const m = payload.new as Message
        setMessages((list) => list.map((x) => (x.id === m.id ? m : x)))
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [uid])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  async function openContact(c: Contact) {
    let id = c.conversationId
    if (!id) {
      const { data, error } = await supabase.rpc('get_or_create_conversation', { p_employee_id: c.employeeId })
      if (error) return toast.error('Erro', errorMessage(error))
      id = data as string
      setContacts((cs) => cs.map((x) => (x.employeeId === c.employeeId ? { ...x, conversationId: id } : x)))
    }
    setPeerName(c.name)
    setActiveConv(id)
    setParams({ c: id! }, { replace: true })
  }

  async function send(e: FormEvent) {
    e.preventDefault()
    const body = text.trim()
    if (!body || !activeConv) return
    setSending(true)
    const { data, error } = await supabase.from('messages').insert({ conversation_id: activeConv, body }).select().single()
    setSending(false)
    if (error) return toast.error('Mensagem não enviada', errorMessage(error))
    setText('')
    setMessages((list) => (list.some((x) => x.id === data.id) ? list : [...list, data as Message]))
  }

  if (loading) return <Spinner />

  const conversation = activeConv ? (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        {isEngineer && (
          <button className="rounded p-1 text-slate-500 md:hidden" onClick={() => { setActiveConv(null); setParams({}, { replace: true }) }} aria-label="Voltar aos contatos">
            <ArrowLeft className="size-5" />
          </button>
        )}
        <Avatar name={peerName} size="sm" />
        <div>
          <p className="text-sm font-semibold">{peerName}</p>
          <p className="text-xs text-slate-500">Conversa privada</p>
        </div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4 dark:bg-slate-950/40">
        {!messages.length && <p className="py-10 text-center text-sm text-slate-500">Nenhuma mensagem. Envie a primeira.</p>}
        {messages.map((m) => {
          const mine = m.sender_id === uid
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-sm sm:max-w-[70%] ${mine ? 'rounded-br-sm bg-brand-700 text-white' : 'rounded-bl-sm bg-white dark:bg-slate-800'}`}>
                {!mine && <p className="mb-0.5 text-xs font-semibold text-brand-600 dark:text-brand-200">{peerName}</p>}
                <p className="break-words whitespace-pre-wrap">{m.body}</p>
                <p className={`mt-1 text-right text-[10px] ${mine ? 'text-brand-100' : 'text-slate-400'}`}>
                  {fmtDateTime(m.created_at)}
                  {mine && (m.read_at ? ' · lida' : ' · enviada')}
                </p>
              </div>
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>
      <form onSubmit={send} className="flex gap-2 border-t border-slate-200 p-3 dark:border-slate-800">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send(e)
            }
          }}
          rows={1}
          maxLength={4000}
          placeholder="Escreva uma mensagem..."
          className="input max-h-32 min-h-10 flex-1 resize-none"
          aria-label="Mensagem"
        />
        <Button type="submit" loading={sending} disabled={!text.trim()} aria-label="Enviar" icon={<Send className="size-4" />} />
      </form>
    </div>
  ) : (
    <EmptyState icon={MessageSquare} title="Selecione um funcionário" description="Escolha um contato para iniciar ou continuar a conversa." />
  )

  return (
    <div>
      <PageHeader title="Mensagens" description={isEngineer ? 'Conversas individuais com os funcionários da manutenção.' : 'Conversa privada com o engenheiro responsável.'} />
      {error && <div className="mb-4"><Alert tone="danger">{error}</Alert></div>}
      <Card bodyClassName="p-0" className="overflow-hidden">
        <div className="flex h-[calc(100vh-15rem)] min-h-[420px]">
          {isEngineer && (
            <aside className={`w-full shrink-0 overflow-y-auto border-r border-slate-200 md:w-72 dark:border-slate-800 ${activeConv ? 'hidden md:block' : ''}`}>
              {!contacts.length && <p className="p-4 text-sm text-slate-500">Nenhum funcionário ativo.</p>}
              {contacts.map((c) => (
                <button
                  key={c.employeeId}
                  onClick={() => void openContact(c)}
                  className={`flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50 ${c.conversationId && c.conversationId === activeConv ? 'bg-brand-50 dark:bg-brand-800/20' : ''}`}
                >
                  <Avatar name={c.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{c.name}</p>
                    <p className="truncate text-xs text-slate-500">{c.lastMessageAt ? fmtRelative(c.lastMessageAt) : c.subtitle}</p>
                  </div>
                  {c.unread > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">{c.unread}</span>}
                </button>
              ))}
            </aside>
          )}
          <section className={`min-w-0 flex-1 ${isEngineer && !activeConv ? 'hidden md:block' : ''}`}>{conversation}</section>
        </div>
      </Card>
    </div>
  )
}
