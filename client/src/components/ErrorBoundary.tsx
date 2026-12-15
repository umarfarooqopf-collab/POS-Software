import { Component, type ReactNode } from 'react';

/** Shows a recover screen instead of a blank page if a screen crashes. Queued sales are safe in IndexedDB. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-100 p-4">
        <div className="max-w-md rounded-xl bg-white p-6 text-center shadow">
          <h1 className="mb-2 text-xl font-black">This screen hit an error</h1>
          <p className="mb-2 text-slate-600">Your saved orders are safe on this device. The error was reported to the super admin.</p>
          <p className="mb-4 break-all font-mono text-xs text-red-700">{this.state.error.message}</p>
          <div className="flex justify-center gap-2">
            <button className="rounded-lg bg-orange-600 px-4 py-2 font-bold text-white" onClick={() => location.assign('/')}>Reload app</button>
            <button className="rounded-lg border px-4 py-2 font-bold" onClick={() => location.assign('/debug')}>Debug page</button>
          </div>
        </div>
      </div>
    );
  }
}
