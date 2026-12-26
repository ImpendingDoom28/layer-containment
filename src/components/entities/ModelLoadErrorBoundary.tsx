import { Component, type ReactNode } from "react";

type ModelLoadErrorBoundaryProps = {
  fallback: ReactNode;
  children: ReactNode;
  /**
   * Identity of the render this boundary guards. When it changes (e.g. the
   * scene's LOD mode flips, which re-points the variant requests), a latched
   * failure is cleared so the tree retries instead of showing the fallback
   * forever — the testing-level toggle would otherwise keep the placeholder
   * after a transient variant-load failure.
   */
  resetKey?: string;
};

/** Catches renders that throw during a model load; pairs with `Suspense`. */
export class ModelLoadErrorBoundary extends Component<
  ModelLoadErrorBoundaryProps,
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidUpdate(prevProps: ModelLoadErrorBoundaryProps) {
    if (this.state.failed && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
