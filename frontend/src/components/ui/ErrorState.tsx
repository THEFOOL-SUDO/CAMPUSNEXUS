import React from "react";
import { AlertCircle, RotateCcw } from "lucide-react";
import { Button } from "./Button";

export const ErrorState: React.FC<{
  title?: string;
  message: string;
  onRetry?: () => void;
}> = ({ title = "Unable to load campus data", message, onRetry }) => (
  <div className="bg-white rounded-xl border border-[#F7C5C5] p-6 text-center shadow-card">
    <div className="mx-auto w-11 h-11 rounded-full bg-[#FEF0F0] text-[#D94F4F] flex items-center justify-center mb-3">
      <AlertCircle className="w-5 h-5" />
    </div>
    <h3 className="text-sm font-semibold text-[#0F1E1A]">{title}</h3>
    <p className="mt-1 text-xs text-[#5B6D67] max-w-md mx-auto">{message}</p>
    {onRetry && (
      <div className="mt-4 flex justify-center">
        <Button variant="outline" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={onRetry}>
          Retry Request
        </Button>
      </div>
    )}
  </div>
);

