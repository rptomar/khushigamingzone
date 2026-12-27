"use client";

import React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

interface KhushiLogoProps {
  className?: string;
  showTagline?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
  href?: string;
  name?: string | null;
  logoUrl?: string | null;
  brandColor?: string | null;
  tagline?: string | null;
}

function getInitials(title: string): string {
  const words = title
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length === 0) return "GZ";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function KhushiLogo({
  className,
  showTagline = false,
  size = "md",
  href = "/",
  name,
  logoUrl,
  brandColor,
  tagline,
}: KhushiLogoProps) {
  const iconSizes = {
    sm: "w-7 h-7",
    md: "w-9 h-9",
    lg: "w-11 h-11",
    xl: "w-14 h-14",
  };

  const textSizes = {
    sm: "text-base",
    md: "text-lg",
    lg: "text-xl",
    xl: "text-2xl",
  };

  const resolvedName = (name || "Ps07 Gaming Arena").trim();
  const isDefaultPs07 =
    !name ||
    resolvedName.toLowerCase().startsWith("ps07 gaming arena") ||
    resolvedName.toLowerCase() === "ps07";
  const accent = brandColor && /^#[0-9a-fA-F]{3,8}$/.test(brandColor) ? brandColor : "#8B5CF6";
  const cleanLogoUrl = logoUrl && logoUrl.trim() ? logoUrl.trim() : null;

  const words = resolvedName.split(/\s+/).filter(Boolean);
  const firstWord = words[0] || resolvedName;
  const restWords = words.slice(1).join(" ");

  const content = (
    <div className={cn("flex items-center gap-3 select-none group", className)}>
      {/* Studio Custom Logo, Dynamic Monogram, or Platform Emblem */}
      <div
        className={cn(
          "relative flex items-center justify-center rounded-xl p-[2px] shadow-lg transition-shadow duration-300 shrink-0",
          isDefaultPs07 && !cleanLogoUrl
            ? "bg-gradient-to-br from-violet-600 via-indigo-600 to-cyan-500 shadow-violet-500/20 group-hover:shadow-violet-500/40"
            : "shadow-violet-500/20",
          iconSizes[size]
        )}
        style={
          !isDefaultPs07 || cleanLogoUrl
            ? { background: `linear-gradient(135deg, ${accent}, #06B6D4)` }
            : undefined
        }
      >
        <div className="w-full h-full bg-[#0E0E18] rounded-[10px] flex items-center justify-center overflow-hidden relative">
          {cleanLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={cleanLogoUrl}
              alt={resolvedName}
              className="w-full h-full object-cover"
            />
          ) : !isDefaultPs07 ? (
            <span
              className={cn(
                "font-black tracking-tight text-white font-[family-name:var(--font-display)]",
                size === "sm" ? "text-xs" : size === "md" ? "text-sm" : "text-base"
              )}
              style={{ color: "#F8FAFC" }}
            >
              {getInitials(resolvedName)}
            </span>
          ) : (
            <>
              <div className="absolute inset-0 bg-radial from-violet-500/30 to-transparent pointer-events-none" />
              <svg
                viewBox="0 0 32 32"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="w-4/5 h-4/5"
              >
                <line
                  x1="5"
                  y1="27"
                  x2="27"
                  y2="5"
                  stroke="url(#cueGrad)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <circle
                  cx="21"
                  cy="11"
                  r="4.5"
                  fill="#F8FAFC"
                  filter="drop-shadow(0 0 4px rgba(255, 255, 255, 0.8))"
                />
                <path
                  d="M9 14h6M12 11v6"
                  stroke="#38BDF8"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <circle cx="21" cy="20" r="1.5" fill="#A855F7" />
                <circle cx="24" cy="17" r="1.5" fill="#F59E0B" />
                <defs>
                  <linearGradient
                    id="cueGrad"
                    x1="5"
                    y1="27"
                    x2="27"
                    y2="5"
                    gradientUnits="userSpaceOnUse"
                  >
                    <stop stopColor="#6366F1" />
                    <stop offset="0.5" stopColor="#06B6D4" />
                    <stop offset="1" stopColor="#F59E0B" />
                  </linearGradient>
                </defs>
              </svg>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-col min-w-0">
        <div className="flex items-center gap-1.5 leading-none flex-wrap">
          <span
            className={cn(
              "font-bold tracking-tight text-white font-[family-name:var(--font-display)]",
              textSizes[size]
            )}
          >
            {firstWord}
          </span>
          {restWords && (
            <span
              className={cn(
                "font-bold tracking-tight bg-clip-text text-transparent font-[family-name:var(--font-display)]",
                isDefaultPs07 && "bg-gradient-to-r from-violet-400 to-cyan-400",
                textSizes[size]
              )}
              style={
                !isDefaultPs07
                  ? { backgroundImage: `linear-gradient(90deg, ${accent}, #22D3EE)` }
                  : undefined
              }
            >
              {restWords}
            </span>
          )}
        </div>
        {showTagline && (
          <span className="text-[11px] tracking-wider text-slate-400 font-medium uppercase mt-1">
            {tagline || "Every second. Every rupee. Accounted."}
          </span>
        )}
      </div>
    </div>
  );

  if (href) {
    return <Link href={href}>{content}</Link>;
  }

  return content;
}

export const Ps07Logo = KhushiLogo;

