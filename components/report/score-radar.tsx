"use client";

import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from "recharts";
import { COPY } from "@/lib/copy";

const DIMENSION_KEYS = ["relevance", "depth", "structure", "communication"] as const;
export type DimensionKey = (typeof DIMENSION_KEYS)[number];

export function ScoreRadar({ dimensionScores }: { dimensionScores: Record<DimensionKey, number> }) {
  const data = DIMENSION_KEYS.map((key) => ({
    dim: COPY.interview.dimensions[key],
    value: dimensionScores[key],
  }));

  return (
    <div className="grid items-center gap-6 sm:grid-cols-2">
      <div className="h-56 min-w-0">
        <div className="h-full" role="img" aria-label={COPY.report.radarAriaLabel}>
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={data} outerRadius="65%" margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
              <PolarGrid stroke={"#242621"} strokeOpacity={0.18} strokeWidth={1} />
              <PolarAngleAxis
                dataKey="dim"
                tick={{ fill: "#242621", fontSize: 12, fontFamily: "var(--font-sans)" }}
              />
              <PolarRadiusAxis
                angle={90}
                domain={[0, 100]}
                tickCount={5}
                tick={false}
                tickLine={false}
                axisLine={false}
              />
              <Radar
                dataKey="value"
                stroke={"#365acb"}
                strokeWidth={1.5}
                fill={"#365acb"}
                fillOpacity={0.1}
                isAnimationActive={false}
                animationEasing="ease-out"
              />
            </RadarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <dl className="space-y-3">
        {data.map((d) => (
          <div key={d.dim}>
            <dt className="flex justify-between text-sm">
              {d.dim}
              <strong>{Math.round(d.value)}</strong>
            </dt>
            <dd className="mt-1 h-1.5 rounded-full bg-sidebar">
              <div className="h-full rounded-full bg-ink-blue" style={{ width: d.value + "%" }} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
