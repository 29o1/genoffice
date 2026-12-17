import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { activeErrorBoundaryStrings } from './error-boundary-strings'

export interface ErrorBoundaryProps {
  children: ReactNode
  /** Heading shown when a child throws during render. */
  title?: string
  /** Optional subtitle shown below the heading. */
  description?: string
  /** Label for the collapsible error details summary. */
  detailsLabel?: string
  /** Label for the in-place retry button. */
  retryLabel?: string
  /** Label for the full-view reload button (hidden in compact mode). */
  reloadLabel?: string
  /** Compact inline presentation for sub-panes and embedded views. */
  compact?: boolean
  /** When this key changes, a caught error clears automatically. */
  resetKey?: string | number
  /** Invoked when the user triggers in-place retry. */
  onReset?: () => void
}

interface ErrorBoundaryState {
  error: Error | null
}

/**
 * Isolates React render crashes to a bounded subtree (blast-radius containment)
 * with zero wrapper DOM nodes on the happy path and an explicit recovery escape
 * hatch when a subtree fails.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack)
  }

  override componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  private handleRetry = (): void => {
    this.setState({ error: null })
    this.props.onReset?.()
  }

  private handleReload = (): void => {
    if (typeof window !== 'undefined') window.location.reload()
  }

  override render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children

    const strings = activeErrorBoundaryStrings()
    const {
      title = strings.title,
      description = strings.description,
      detailsLabel = strings.details,
      retryLabel = strings.retryLabel,
      reloadLabel = strings.reloadLabel,
      compact = false,
    } = this.props

    return (
      <div
        className={compact ? 'gx-error-boundary gx-error-boundary-compact' : 'gx-error-boundary'}
        role="alert"
      >
        <div className="gx-error-boundary-card">
          <h2 className="gx-error-boundary-title">{title}</h2>
          {!compact && <p className="gx-error-boundary-desc">{description}</p>}
          {error.message && (
            <details className="gx-error-boundary-details">
              <summary>{detailsLabel}</summary>
              <pre className="gx-error-boundary-msg">{error.message}</pre>
            </details>
          )}
          <div className="gx-error-boundary-actions">
            <button
              type="button"
              className="gx-error-boundary-btn gx-error-boundary-btn-primary"
              onClick={this.handleRetry}
            >
              {retryLabel}
            </button>
            {!compact && (
              <button type="button" className="gx-error-boundary-btn" onClick={this.handleReload}>
                {reloadLabel}
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }
}
