import { Component, type ReactNode } from 'react'

/** Shows a recovery screen instead of a blank page if rendering throws. Saved nights are untouched. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error(error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="screen empty" role="alert">
        <p className="display">Something went wrong.</p>
        <p className="muted">Your saved nights are safe on this device.</p>
        <button className="btn primary" onClick={() => location.reload()}>Reload</button>
      </main>
    )
  }
}
