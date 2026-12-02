import type { ReactNode } from 'react'
import { ClipboardCheck, MessageSquare, ShieldCheck, Wrench } from 'lucide-react'

export function AuthLayout({ title, subtitle, children, wide }: { title: string; subtitle?: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-screen">
      <aside className="relative hidden w-[42%] max-w-xl flex-col justify-between overflow-hidden bg-brand-800 p-10 text-white lg:flex">
        <div className="absolute -top-24 -right-24 size-96 rounded-full bg-brand-600/40 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/25">
            <Wrench className="size-5" />
          </div>
          <div className="leading-tight">
            <p className="font-bold tracking-tight">GESTÃO DE</p>
            <p className="text-xs font-semibold tracking-widest text-brand-200">MANUTENÇÃO</p>
          </div>
        </div>
        <div className="relative space-y-6">
          <h2 className="text-3xl leading-tight font-semibold">Serviços de manutenção organizados, da solicitação à entrega.</h2>
          <ul className="space-y-4 text-sm text-brand-100">
            <li className="flex gap-3"><ClipboardCheck className="size-5 shrink-0" /> Protocolo, prioridade, prazo, fotos e acompanhamento em tempo real.</li>
            <li className="flex gap-3"><ShieldCheck className="size-5 shrink-0" /> Acesso individual e controlado por perfil.</li>
            <li className="flex gap-3"><MessageSquare className="size-5 shrink-0" /> Comunicação direta entre engenharia e equipe.</li>
          </ul>
        </div>
        <p className="relative text-xs text-brand-200">Plataforma interna de gestão de manutenção</p>
      </aside>
      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
        <div className={`w-full animate-slide-up ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="flex size-9 items-center justify-center rounded-lg bg-brand-700 text-white">
              <Wrench className="size-5" />
            </div>
            <p className="font-bold tracking-tight">GESTÃO DE MANUTENÇÃO</p>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  )
}
