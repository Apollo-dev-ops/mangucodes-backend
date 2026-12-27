import React, { createContext, useCallback, useContext, useState } from "react";
import { View } from "react-native";
import { Toast } from "@/components/kit";

type ToastTone = "default" | "danger" | "success" | "info" | "warning";
type ToastItem = { id: number; message: string; tone: ToastTone };

type ToastContextValue = {
  show: (message: string, tone?: ToastTone) => void;
  dismiss: (id: number) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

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