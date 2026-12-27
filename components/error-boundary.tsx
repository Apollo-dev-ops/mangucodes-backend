import React from "react";
import { View } from "react-native";
import { ErrorView } from "@/components/kit";

type Props = { children: React.ReactNode; onReset?: () => void };
type State = { hasError: boolean; message?: string };

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(error: unknown): State {
    const message = error instanceof Error ? error.message : String(error);
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown) {
    // Keep diagnostics on the server/console only.
    console.error("[error-boundary]", error);
  }

  reset = () => {
    this.setState({ hasError: false, message: undefined });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <ErrorView
            title="Something went wrong"
            message="This screen hit an unexpected problem. Please try again."
            onRetry={this.reset}
          />
        </View>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;