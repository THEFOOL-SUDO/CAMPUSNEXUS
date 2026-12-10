import React from "react";
import { AlertOctagon, RotateCcw } from "lucide-react";
import { Button } from "./Button";

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || "Unexpected rendering error" };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[60vh] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-xl border border-[#F7C5C5] p-6 text-center shadow-card">
            <div className="mx-auto w-12 h-12 rounded-full bg-[#FEF0F0] text-[#D94F4F] flex items-center justify-center mb-3">
              <AlertOctagon className="w-6 h-6" />
            </div>
            <h2 className="text-base font-semibold text-[#0F1E1A]">Interface Recovery Mode</h2>
            <p className="text-xs text-[#5B6D67] mt-1">{this.state.message}</p>
            <div className="mt-4">
              <Button
                variant="outline"
                icon={<RotateCcw className="w-4 h-4" />}
                onClick={() => this.setState({ hasError: false, message: "" })}
              >
                Reload View
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
