import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatPaise(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
    minimumFractionDigits: rupees % 1 === 0 ? 0 : 2,
  }).format(rupees);
}

export function formatDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) {
    return `${hrs.toString().padStart(2, "0")}:${mins
      .toString()
      .padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }
  return `${mins.toString().padStart(2, "0")}:${secs
    .toString()
    .padStart(2, "0")}`;
}

export function computeLiveElapsedSeconds(params: {
  startedAt?: string | null;
  status?: string | null;
  serverElapsedSeconds: number;
  pausedTotalSec?: number;
  lastPausedAt?: string | null;
  effectivePausedSec?: number;
  nowMs: number;
  clockOffsetMs?: number;
  maxBreakSeconds?: number;
}): number {
  const {
    startedAt,
    status,
    serverElapsedSeconds,
    pausedTotalSec = 0,
    lastPausedAt,
    effectivePausedSec,
    nowMs,
    clockOffsetMs = 0,
    maxBreakSeconds = 600,
  } = params;

  if (!startedAt) return serverElapsedSeconds || 0;
  const serverNowMs = nowMs + clockOffsetMs;
  const startedMs = new Date(startedAt).getTime();

  if (status === "active") {
    const paused = effectivePausedSec ?? Math.min(maxBreakSeconds, pausedTotalSec);
    return Math.max(0, Math.floor((serverNowMs - startedMs) / 1000) - paused);
  }

  if (status === "paused" && lastPausedAt) {
    const curPause = Math.max(
      0,
      Math.floor((serverNowMs - new Date(lastPausedAt).getTime()) / 1000)
    );
    const totalBreak = pausedTotalSec + curPause;
    if (totalBreak <= maxBreakSeconds) {
      return serverElapsedSeconds || 0;
    }
    return Math.max(0, Math.floor((serverNowMs - startedMs) / 1000) - maxBreakSeconds);
  }

  return serverElapsedSeconds || 0;
}

export function computeLiveRunningChargePaise(params: {
  liveElapsedSeconds: number;
  serverAmountPaise: number;
  effectiveRatePerHourPaise?: number;
  supportsLiveCharge?: boolean;
  status?: string | null;
}): number {
  const {
    liveElapsedSeconds,
    serverAmountPaise,
    effectiveRatePerHourPaise = 0,
    supportsLiveCharge = false,
    status,
  } = params;

  if (
    supportsLiveCharge &&
    effectiveRatePerHourPaise > 0 &&
    (status === "active" || status === "paused")
  ) {
    return Math.round((liveElapsedSeconds / 3600) * effectiveRatePerHourPaise);
  }

  return serverAmountPaise || 0;
}

