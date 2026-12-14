"use client";
import { useEffect, useRef } from "react";

// Open popups, oldest first. Esc closes only the one on top.
const stack: { current: () => void }[] = [];

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented || !stack.length) return;
  e.preventDefault();
  stack[stack.length - 1].current();
}

export function useEscape(active: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!active) return;
    stack.push(latest);
    if (stack.length === 1) window.addEventListener("keydown", onKey);
    return () => {
      stack.splice(stack.indexOf(latest), 1);
      if (!stack.length) window.removeEventListener("keydown", onKey);
    };
  }, [active]);
}
