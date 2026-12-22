"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export function useChatPoll<T>(url: string, interval: number, onData: (data: T) => void,
  onError?: (status?: number) => void, onTyping?: (milliseconds: number) => void, activeInterval = interval) {
  const trigger = useRef<() => void>(() => {});
  useEffect(() => {
    const controller = new AbortController();
    let etag = "";
    let flight = false, pending = false, blocked = false;
    let failures = 0, fastUntil = Date.now() + 45_000;
    let timer: ReturnType<typeof setTimeout>;
    async function run() {
      if (controller.signal.aborted || blocked || document.visibilityState !== "visible") return;
      if (flight) { pending = true; return; }
      clearTimeout(timer);
      flight = true;
      try {
        const response = await fetch(url, {
          cache: "no-store", headers: etag ? { "If-None-Match": etag } : {},
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        });
        if (controller.signal.aborted) return;
        if ([401, 403, 404].includes(response.status)) {
          blocked = true;
          onTyping?.(0);
          onError?.(response.status);
          return;
        }
        if (!response.ok && response.status !== 304) throw new Error("Chat refresh failed");
        failures = 0;
        const typing = Math.max(0, Math.min(10_000, Number(response.headers.get("X-Chat-Typing-Ms")) || 0));
        onTyping?.(document.visibilityState === "visible" ? typing : 0);
        if (typing > 0) fastUntil = Date.now() + 45_000;
        if (response.status === 304) return;
        const data = await response.json() as T;
        if (controller.signal.aborted) return;
        etag = response.headers.get("etag") ?? "";
        fastUntil = Date.now() + 45_000;
        onData(data);
      } catch {
        if (controller.signal.aborted) return;
        failures = Math.min(failures + 1, 4);
        etag = "";
        onError?.();
      } finally {
        flight = false;
        if (!controller.signal.aborted && !blocked && document.visibilityState === "visible") {
          const period = Date.now() < fastUntil ? activeInterval : interval;
          timer = setTimeout(run, failures ? Math.min(30_000, interval * 2 ** failures) : pending ? 0 : period);
        }
        pending = false;
      }
    }
    trigger.current = () => { etag = ""; fastUntil = Date.now() + 45_000; void run(); };
    function visible() {
      if (document.visibilityState === "visible") { fastUntil = Date.now() + 45_000; void run(); }
      else { clearTimeout(timer); onTyping?.(0); }
    }
    document.addEventListener("visibilitychange", visible);
    void run();
    return () => { controller.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", visible); };
  }, [url, interval, onData, onError, onTyping, activeInterval]);
  return useCallback(() => trigger.current(), []);
}

export function useChatTyping(peerId: string, group: boolean) {
  const [typing, setTyping] = useState(false);
  const shown = useRef<ReturnType<typeof setTimeout> | null>(null);
  const send = useRef<(active: boolean) => void>(() => {});
  const receive = useCallback((milliseconds: number) => {
    if (shown.current) clearTimeout(shown.current);
    setTyping(milliseconds > 0);
    shown.current = milliseconds > 0 ? setTimeout(() => setTyping(false), milliseconds) : null;
  }, []);
  useEffect(() => {
    let announced = false, sending = false, last = 0;
    let pending: boolean | null = null;
    function flush() {
      if (sending || pending === null) return;
      const active = pending;
      pending = null;
      sending = true;
      void fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Member-Chat": "1" },
        body: JSON.stringify({ action: "typing", active, [group ? "groupId" : "peerId"]: peerId }),
        signal: AbortSignal.timeout(4_000), keepalive: !active,
      }).catch(() => {}).finally(() => { sending = false; flush(); });
    }
    function announce(active: boolean) {
      const now = Date.now();
      if (active && (document.visibilityState !== "visible" || (announced && now - last < 2_500))) return;
      if (!active && !announced) return;
      announced = active;
      last = now;
      pending = active;
      flush();
    }
    function hide() { if (document.visibilityState !== "visible") announce(false); }
    send.current = announce;
    document.addEventListener("visibilitychange", hide);
    return () => {
      announce(false);
      document.removeEventListener("visibilitychange", hide);
      if (shown.current) clearTimeout(shown.current);
    };
  }, [peerId, group]);
  const announce = useCallback((active: boolean) => send.current(active), []);
  return { typing, receive, announce };
}
