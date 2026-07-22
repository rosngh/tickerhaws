"use client";

import { useEffect, useState } from "react";

/**
 * Browser-side live market stream — one shared WebSocket to Binance's free,
 * keyless market-data endpoint. Streams tick-by-tick prices (miniTicker) and
 * updating 1m candles (kline) for BTC/ETH into a tiny singleton store that
 * any component can subscribe to.
 */

export type LivePrice = {
  price: number;
  open24h: number;
  dir: 1 | -1 | 0; // direction of the last tick
  ts: number;
};

export type LivePoint = { ts: number; close: number };

type LiveState = {
  prices: Record<string, LivePrice>;
  series: Record<string, LivePoint[]>;
  connected: boolean;
};

const SYMBOLS = ["BTCUSDT", "ETHUSDT"];
const WS_URL =
  "wss://data-stream.binance.vision/stream?streams=" +
  SYMBOLS.flatMap((s) => [`${s.toLowerCase()}@miniTicker`, `${s.toLowerCase()}@kline_1m`]).join("/");
const REST = "https://data-api.binance.vision/api/v3/klines";
const MAX_POINTS = 120;

const state: LiveState = { prices: {}, series: {}, connected: false };
const listeners = new Set<() => void>();
let socket: WebSocket | null = null;
let bootstrapped = false;
let retryMs = 1000;

function emit() {
  for (const l of Array.from(listeners)) l();
}

async function bootstrapSeries() {
  if (bootstrapped) return;
  bootstrapped = true;
  await Promise.all(
    SYMBOLS.map(async (s) => {
      try {
        const res = await fetch(`${REST}?symbol=${s}&interval=1m&limit=${MAX_POINTS}`);
        const klines = (await res.json()) as (string | number)[][];
        state.series[s] = klines.map((k) => ({ ts: Number(k[0]), close: Number(k[4]) }));
      } catch {
        state.series[s] = [];
      }
    }),
  );
  emit();
}

function ensureSocket() {
  if (socket || typeof window === "undefined") return;
  bootstrapSeries();
  socket = new WebSocket(WS_URL);

  socket.onopen = () => {
    state.connected = true;
    retryMs = 1000;
    emit();
  };

  socket.onmessage = (msg) => {
    try {
      const { data } = JSON.parse(msg.data as string) as {
        data: {
          e: string;
          s: string;
          c?: string;
          o?: string;
          k?: { t: number; c: string };
        };
      };
      if (!data) return;
      if (data.e === "24hrMiniTicker" && data.c && data.o) {
        const prev = state.prices[data.s]?.price;
        const price = Number(data.c);
        state.prices[data.s] = {
          price,
          open24h: Number(data.o),
          dir: prev == null || price === prev ? 0 : price > prev ? 1 : -1,
          ts: Date.now(),
        };
        emit();
      } else if (data.e === "kline" && data.k) {
        const arr = state.series[data.s] ?? [];
        const pt = { ts: data.k.t, close: Number(data.k.c) };
        if (arr.length > 0 && arr[arr.length - 1].ts === pt.ts) {
          arr[arr.length - 1] = pt; // update the open candle in place
        } else {
          arr.push(pt);
          if (arr.length > MAX_POINTS) arr.shift();
        }
        state.series[data.s] = arr;
        emit();
      }
    } catch {
      // malformed frame — ignore
    }
  };

  const reconnect = () => {
    state.connected = false;
    socket = null;
    emit();
    if (listeners.size > 0) {
      setTimeout(ensureSocket, retryMs);
      retryMs = Math.min(retryMs * 2, 30_000);
    }
  };
  socket.onclose = reconnect;
  socket.onerror = () => socket?.close();
}

/** Subscribe to the shared live stream. Safe under SSR (connects on mount). */
export function useBinanceLive(): LiveState {
  const [, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    ensureSocket();
    return () => {
      listeners.delete(l);
    };
  }, []);
  return state;
}
