import React from "react";
import { View } from "react-native";
import { ErrorView } from "@/components/kit";
import { describeUserError } from "@/lib/userError";

type Props = {
  children: React.ReactNode;
  onReset?: () => void;
  /** Shown as the heading, for example "Live room did not load". */
  title?: string;
  /** Keep the boundary around one section instead of the whole screen. */
  section?: boolean;
};
type State = { hasError: boolean; message?: string; reference?: string | null };

/**
 * Catches a render failure and shows a specific message, the correlation ID
 * from the failed request when there is one, and a retry action.
 *
 * Wrap one screen or one section. A section boundary keeps the rest of the
 * page usable when a single panel fails.
 */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(error: unknown): State {
    const facts = describeUserError(error);
    return { hasError: true, message: facts.message, reference: facts.requestId ? `Reference: ${facts.requestId}` : null };
  }

  componentDidCatch(error: unknown) {
    // Keep diagnostics on the console and the server only.
    console.error("[error-boundary]", error);
  }

  reset = () => {
    this.setState({ hasError: false, message: undefined, reference: null });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <View style={this.props.section ? undefined : { flex: 1, justifyContent: "center" }}>
          <ErrorView
            title={this.props.title ?? "Something went wrong"}
            message={this.state.message ?? "This screen hit an unexpected problem. Please try again."}
            reference={this.state.reference}
            onRetry={this.reset}
          />
        </View>
      );
    }
    return this.props.children;
  }
}

/** Boundary for one panel or section. It does not stretch to fill the screen. */
export function SectionErrorBoundary({
  children,
  onReset,
  title = "This section did not load",
}: {
  children: React.ReactNode;
  onReset?: () => void;
  title?: string;
}) {
  return (
    <ErrorBoundary section title={title} onReset={onReset}>
      {children}
    </ErrorBoundary>
  );
}

export default ErrorBoundary;
