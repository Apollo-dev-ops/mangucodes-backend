import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { View } from "react-native";
import { Toast } from "@/components/kit";

type ToastTone = "default" | "danger" | "success" | "info" | "warning";
type ToastItem = { id: number; message: string; tone: ToastTone };

type ToastContextValue = {
  show: (message: string, tone?: ToastTone) => void;
  dismiss: (id: number) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

// Global toast sink so non-component code (e.g. the QueryClient mutation cache)
// can show toasts without a hook. ToastProvider registers itself here on mount.
let globalShow: ((message: string, tone?: ToastTone) => void) | null = null;

export function registerGlobalToast(fn: ((message: string, tone?: ToastTone) => void) | null) {
  globalShow = fn;
}

export function showGlobalToast(message: string, tone: ToastTone = "default") {
  if (globalShow) globalShow(message, tone);
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    // Fallback no-op so callers never crash outside a provider.
    return { show: () => {}, dismiss: () => {} };
  }
  return ctx;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const show = useCallback((message: string, tone: ToastTone = "default") => {
    const id = Date.now() + Math.random();
    setItems((current) => [...current, { id, message, tone }]);
    setTimeout(() => dismiss(id), 4000);
  }, [dismiss]);

  // Register the global toast sink so the QueryClient mutation cache (and other
  // non-component code) can surface user-safe messages.
  useEffect(() => {
    registerGlobalToast(show);
    return () => registerGlobalToast(null);
  }, [show]);

  return (
    <ToastContext.Provider value={{ show, dismiss }}>
      {children}
      <View
        pointerEvents="box-none"
        style={{ position: "absolute", left: 12, right: 12, bottom: 24, gap: 8, zIndex: 9999 }}
      >
        {items.map((item) => (
          <Toast key={item.id} message={item.message} tone={item.tone === "warning" ? "default" : item.tone} visible />
        ))}
      </View>
    </ToastContext.Provider>
  );
}

export default ToastProvider;