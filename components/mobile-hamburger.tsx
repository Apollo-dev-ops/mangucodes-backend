import { Feather } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";

const ITEMS = [
  { href: "/", label: "Home" },
  { href: "/learn", label: "Learn" },
  { href: "/practice", label: "Practise" },
  { href: "/community", label: "Connect" },
  { href: "/me", label: "Profile" },
];

export function MobileHamburger() {
  const C = useDesignColors();
  const { isDesktop } = useResponsive();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<any>(null);
  const menuRef = useRef<any>(null);

  // Close on Escape.
  useEffect(() => {
    if (Platform.OS !== "web" || !open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus?.();
      }
    };
    (globalThis as any).document?.addEventListener("keydown", handler);
    return () => (globalThis as any).document?.removeEventListener("keydown", handler);
  }, [open]);

  // Focus trap: keep Tab within menu.
  useEffect(() => {
    if (Platform.OS !== "web" || !open) return;
    const menu = menuRef.current;
    if (!menu) return;
    // React Native Web renders Pressable as a div with role="button" and
    // tabIndex 0, so the selector must include role-based elements, not just
    // native <button>/<a> tags.
    const focusables = () => Array.from(
      menu.querySelectorAll?.(
        "a, button, [role='button'], [role='link'], [role='menuitem'], [tabindex]:not([tabindex='-1'])",
      ) ?? [],
    ).filter((el: any) => {
      // Drop disabled elements and anything without a non-negative tabIndex.
      if (el.hasAttribute?.("disabled") || el.getAttribute?.("aria-disabled") === "true") return false;
      return true;
    });
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0] as HTMLElement;
      const last = items[items.length - 1] as HTMLElement;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        (last as any).focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        (first as any).focus();
      }
    };
    (globalThis as any).document?.addEventListener("keydown", handler);
    // Move focus into menu on open.
    setTimeout(() => (focusables()[0] as any)?.focus?.(), 0);
    return () => (globalThis as any).document?.removeEventListener("keydown", handler);
  }, [open]);

  // Only show on web mobile (not desktop, not native).
  if (Platform.OS !== "web" || isDesktop) return null;

  return (
    <View style={{ position: "absolute", top: 8, left: 8, zIndex: 50 }}>
      <Pressable
        ref={buttonRef}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel="Open navigation menu"
        accessibilityState={{ expanded: open }}
        style={{ padding: 10, backgroundColor: "rgba(0,0,0,0.05)", borderRadius: 8 }}
      >
        <Feather name="menu" size={22} color={C.ink} />
      </Pressable>
      {open ? (
        <View
          ref={menuRef}
          // @ts-ignore web
          nativeID="mobile-nav-menu"
          // @ts-ignore web
          role="menu"
          // @ts-ignore web
          aria-label="Main navigation"
          style={{
            marginTop: 8,
            backgroundColor: C.cream,
            borderRadius: 10,
            padding: 8,
            minWidth: 180,
            borderWidth: 1,
            borderColor: C.line,
          }}
        >
          {ITEMS.map((item) => (
            <Pressable
              key={item.href}
              // @ts-ignore web
              role="menuitem"
              onPress={() => {
                setOpen(false);
                buttonRef.current?.focus?.();
                // @ts-ignore web
                (globalThis as any).location?.assign?.(item.href);
              }}
              style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: 6 }}
            >
              <Text style={{ color: C.ink, fontWeight: "500" }}>{item.label}</Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() => {
              setOpen(false);
              buttonRef.current?.focus?.();
            }}
            style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: 6 }}
          >
            <Text style={{ color: C.muted }}>Close</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}