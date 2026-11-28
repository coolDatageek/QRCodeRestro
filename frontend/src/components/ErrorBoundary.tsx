import { Component, type ReactNode } from 'react'

/** Shows a friendly screen instead of a blank page if any screen crashes. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error('Screen crashed:', error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="aurora flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="text-5xl">😕</div>
        <h1 className="text-2xl font-bold text-white">Something went wrong</h1>
        <p className="max-w-sm text-zinc-400">This screen hit an error. Reloading usually fixes it. If it keeps happening, tell the developer what you clicked.</p>
        <div className="flex gap-2">
          <button onClick={() => location.reload()} className="bg-accent glow rounded-xl px-5 py-2.5 font-semibold text-onaccent">Reload</button>
          <button onClick={() => { this.setState({ error: null }); history.back() }} className="glass rounded-xl px-5 py-2.5 font-semibold text-zinc-100">Go back</button>
        </div>
        <code className="mt-2 max-w-md break-words text-xs text-zinc-500">{this.state.error.message}</code>
      </div>
    )
  }
}
