import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { logger } from "@/utils/logger";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Human readable area name used in fallback copy and logs. */
  area?: string;
  /** "page" renders a full-page fallback with a reload action. */
  variant?: "page" | "inline";
  /** When this value changes, the boundary clears its error state. */
  resetKey?: string | number | null;
}

interface ErrorBoundaryState {
  error: Error | null;
  previousResetKey: string | number | null;
}

/**
 * Catches render errors in a feature area and offers recovery without
 * losing locally saved data. Stack traces are only shown in development.
 */
export default class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null, previousResetKey: props.resetKey ?? null };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  static getDerivedStateFromProps(
    props: ErrorBoundaryProps,
    state: ErrorBoundaryState
  ): Partial<ErrorBoundaryState> | null {
    const nextKey = props.resetKey ?? null;
    if (nextKey !== state.previousResetKey) {
      return { error: null, previousResetKey: nextKey };
    }
    return null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    logger.error(`UI error in ${this.props.area ?? "application"}`, {
      message: error.message,
      componentStack: info.componentStack,
    });
  }

  private reset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const { area, variant = "inline" } = this.props;
    return (
      <div
        className={
          variant === "page"
            ? "error-fallback error-fallback--page"
            : "error-fallback"
        }
        role="alert"
      >
        <AlertTriangle size={22} className="error-fallback-icon" />
        <div className="error-fallback-body">
          <h2>
            {area ? `${area} ran into a problem` : "Something went wrong"}
          </h2>
          <p>
            Your saved documents are safe in this browser. Try again, or reload
            the page if the problem continues.
          </p>
          {import.meta.env.DEV && error.stack && (
            <pre className="error-fallback-stack">{error.stack}</pre>
          )}
          <div className="error-fallback-actions">
            <Button size="sm" onClick={this.reset}>
              <RotateCcw size={14} />
              Try again
            </Button>
            {variant === "page" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => window.location.reload()}
              >
                Reload page
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
