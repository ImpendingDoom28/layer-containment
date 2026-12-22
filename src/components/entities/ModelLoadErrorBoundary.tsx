import { Component, type ReactNode } from "react";

type ModelLoadErrorBoundaryProps = {
  fallback: ReactNode;
  children: ReactNode;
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

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
