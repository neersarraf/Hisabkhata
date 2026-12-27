import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      let displayDetail = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) {
          displayDetail = `${parsed.error}${parsed.path ? ` (${parsed.operationType} on ${parsed.path})` : ''}`;
        }
      } catch {
        // plain string error
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center gap-3 text-red-700">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <h1 className="font-display text-lg font-bold text-slate-900">
                Workspace Action Interrupted
              </h1>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              A cloud permission or unexpected runtime error interrupted this screen. Your saved data remains safe.
            </p>
            <div className="mt-3 rounded-lg border border-red-100 bg-red-50/70 p-3 font-mono text-xs text-red-800 break-words">
              {displayDetail}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0D241C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#14362A] transition-colors"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reload VyaparKhata</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
