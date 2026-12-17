"use client";

import { create } from "zustand";

export interface Toast {
  id: number;
  tone: "ok" | "bad" | "info";
  title: string;
  detail?: string;
}

interface UiState {
  paletteOpen: boolean;
  setPalette: (open: boolean) => void;
  toasts: Toast[];
  toast: (t: Omit<Toast, "id">) => void;
  dismiss: (id: number) => void;
}

let next = 1;

/** Global UI state that several unrelated components need: the command palette and toasts. */
export const useUi = create<UiState>()((set) => ({
  paletteOpen: false,
  setPalette: (paletteOpen) => set({ paletteOpen }),
  toasts: [],
  toast: (t) => {
    const id = next++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), 4500);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
}));

export const toast = (t: Omit<Toast, "id">) => useUi.getState().toast(t);
