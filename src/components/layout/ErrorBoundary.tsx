import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'

/** Evita tela em branco: mostra uma mensagem quando um componente falha. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; where: string }> {
  state = { error: null as Error | null, where: '' }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Erro na interface:', error, info.componentStack)
    // primeiros componentes da pilha: ajudam a localizar a falha
    const where = (info.componentStack ?? '')
      .split('\n')
      .map((l) => l.trim().replace(/^at /, '').split(' ')[0])
      .filter(Boolean)
      .slice(0, 6)
      .join(' ← ')
    this.setState({ where })
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="card max-w-md p-6 text-center">
          <AlertTriangle className="mx-auto size-10 text-amber-500" />
          <h1 className="mt-3 text-lg font-semibold">Algo deu errado nesta tela</h1>
          <p className="mt-1 text-sm text-slate-500">Recarregue a página. Se o problema continuar, informe a mensagem abaixo ao suporte.</p>
          <pre className="mt-4 max-h-32 overflow-auto rounded bg-slate-100 p-2 text-left text-xs whitespace-pre-wrap dark:bg-slate-800">{this.state.error.message}{this.state.where ? `\n\nEm: ${this.state.where}` : ''}</pre>
          <button onClick={() => window.location.reload()} className="mt-4 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800">
            Recarregar
          </button>
        </div>
      </div>
    )
  }
}
