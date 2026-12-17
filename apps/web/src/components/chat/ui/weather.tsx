"use client";

import type { UiLeaf, UiWeatherCondition } from "@bibubots/shared";
import { Droplets, Thermometer, Wind } from "lucide-react";
import { cn } from "@/lib/utils";

type WeatherB = Extract<UiLeaf, { type: "weather" }>;

const LABEL: Record<UiWeatherCondition, string> = {
  clear: "Sonnig",
  "clear-night": "Klar",
  "partly-cloudy": "Teils bewölkt",
  cloudy: "Bewölkt",
  fog: "Nebel",
  drizzle: "Nieselregen",
  rain: "Regen",
  thunder: "Gewitter",
  snow: "Schnee",
  sleet: "Schneeregen",
  wind: "Windig",
};

const CLOUD = "M7 18.5h10.2a4.3 4.3 0 0 0 .4-8.58A6 6 0 0 0 6.1 11.2 3.65 3.65 0 0 0 7 18.5Z";

function Sun({ cx = 12, cy = 12, r = 4.2 }: { cx?: number; cy?: number; r?: number }) {
  return (
    <g>
      <g className="wx-spin" style={{ transformOrigin: `${cx}px ${cy}px` }}>
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4;
          return (
            <line
              key={i}
              x1={cx + Math.cos(a) * (r + 2.2)}
              y1={cy + Math.sin(a) * (r + 2.2)}
              x2={cx + Math.cos(a) * (r + 4.2)}
              y2={cy + Math.sin(a) * (r + 4.2)}
              strokeWidth={1.6}
              strokeLinecap="round"
            />
          );
        })}
      </g>
      <circle cx={cx} cy={cy} r={r} className="fill-current" strokeWidth={0} />
    </g>
  );
}

function Drops({ snow = false, count = 3, mixed = false }: { snow?: boolean; count?: number; mixed?: boolean }) {
  return (
    <g>
      {Array.from({ length: count }, (_, i) => {
        const x = 8.5 + i * 3.5;
        const flake = snow || (mixed && i % 2 === 1);
        return flake ? (
          <circle key={i} cx={x} cy={20.6} r={0.95} className="wx-fall fill-current" strokeWidth={0} style={{ animationDelay: `${i * 0.35}s` }} />
        ) : (
          <line key={i} x1={x} y1={19.6} x2={x - 0.8} y2={21.6} strokeWidth={1.5} strokeLinecap="round" className="wx-fall" style={{ animationDelay: `${i * 0.25}s` }} />
        );
      })}
    </g>
  );
}

/** Line-art weather icons with a calm loop animation (off with reduced motion). */
export function WeatherIcon({ condition, className }: { condition: UiWeatherCondition; className?: string }) {
  const cloud = (cls = "") => <path d={CLOUD} className={cn("fill-bg", cls)} strokeWidth={1.6} strokeLinejoin="round" />;
  let body: React.ReactNode;
  switch (condition) {
    case "clear":
      body = <Sun />;
      break;
    case "clear-night":
      body = <path d="M15.5 4.5a7.5 7.5 0 1 0 4 13.6A6.2 6.2 0 0 1 15.5 4.5Z" className="wx-float fill-current" strokeWidth={0} />;
      break;
    case "partly-cloudy":
      body = (
        <>
          <Sun cx={8.5} cy={8.5} r={3.2} />
          <g className="wx-drift">{cloud()}</g>
        </>
      );
      break;
    case "cloudy":
      body = (
        <>
          <g className="wx-drift" style={{ animationDelay: "-2s" }}>
            <path d={CLOUD} transform="translate(3 -4) scale(0.8)" className="fill-bg opacity-60" strokeWidth={1.6} />
          </g>
          <g className="wx-drift">{cloud()}</g>
        </>
      );
      break;
    case "fog":
      body = (
        <>
          {cloud("opacity-80")}
          {[19.5, 22].map((y, i) => (
            <line key={y} x1={5} x2={19} y1={y} y2={y} strokeWidth={1.5} strokeLinecap="round" className="wx-drift" style={{ animationDelay: `${i * -1.5}s` }} />
          ))}
        </>
      );
      break;
    case "drizzle":
    case "rain":
    case "snow":
    case "sleet":
      body = (
        <>
          <g transform="translate(0 -2.5)">{cloud()}</g>
          <Drops snow={condition === "snow"} mixed={condition === "sleet"} count={condition === "drizzle" ? 2 : 3} />
        </>
      );
      break;
    case "thunder":
      body = (
        <>
          <g transform="translate(0 -2.5)">{cloud()}</g>
          <path d="M12.5 16.5 10.5 20h3l-2 3.5" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className="wx-flash" />
        </>
      );
      break;
    case "wind":
      body = (
        <g className="wx-drift">
          <path d="M3 9h11.5a2.5 2.5 0 1 0-2.5-2.5" strokeWidth={1.6} strokeLinecap="round" fill="none" />
          <path d="M3 13.5h15a2.5 2.5 0 1 1-2.5 2.5" strokeWidth={1.6} strokeLinecap="round" fill="none" />
          <path d="M3 18h7" strokeWidth={1.6} strokeLinecap="round" />
        </g>
      );
      break;
  }
  return (
    <svg viewBox="0 0 24 24" className={cn("overflow-visible stroke-current text-fg", className)} fill="none" aria-label={LABEL[condition]} role="img">
      {body}
    </svg>
  );
}

const deg = (v: number) => `${Math.round(v)}°`;

export function WeatherBlock({ b }: { b: WeatherB }) {
  return (
    <div className="min-w-0 rounded-2xl bg-surface p-3.5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium">{b.location}</div>
          <div className="mt-0.5 flex items-start gap-1">
            <span className="text-[42px] leading-none font-semibold tracking-tight tabular-nums">{Math.round(b.temperature)}</span>
            <span className="mt-1 text-[16px] text-muted">°{b.unit}</span>
          </div>
          <div className="mt-1 text-[13px] text-muted">
            {b.summary ?? LABEL[b.condition]}
            {b.high !== undefined && b.low !== undefined ? (
              <span className="tabular-nums">
                {" "}
                · H {deg(b.high)} T {deg(b.low)}
              </span>
            ) : null}
          </div>
        </div>
        <WeatherIcon condition={b.condition} className="size-16 shrink-0" />
      </div>
      {b.feelsLike !== undefined || b.humidity !== undefined || b.windKmh !== undefined ? (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted tabular-nums">
          {b.feelsLike !== undefined ? (
            <span className="inline-flex items-center gap-1">
              <Thermometer className="size-3.5" /> gefühlt {deg(b.feelsLike)}
            </span>
          ) : null}
          {b.humidity !== undefined ? (
            <span className="inline-flex items-center gap-1">
              <Droplets className="size-3.5" /> {Math.round(b.humidity)} %
            </span>
          ) : null}
          {b.windKmh !== undefined ? (
            <span className="inline-flex items-center gap-1">
              <Wind className="size-3.5" /> {Math.round(b.windKmh)} km/h
            </span>
          ) : null}
        </div>
      ) : null}
      {b.forecast?.length ? (
        <div className="mt-3 grid gap-1 border-t border-border pt-3" style={{ gridTemplateColumns: `repeat(${b.forecast.length}, minmax(0, 1fr))` }}>
          {b.forecast.map((f, i) => (
            <div key={i} className="flex flex-col items-center gap-1 text-center">
              <span className="w-full truncate text-[11.5px] text-muted">{f.label}</span>
              <WeatherIcon condition={f.condition} className="size-6" />
              <span className="text-[12px] tabular-nums">
                {deg(f.high)} <span className="text-muted">{deg(f.low)}</span>
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
