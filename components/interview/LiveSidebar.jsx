/**
 * LiveSidebar — real-time feedback while the candidate speaks.
 *
 *   - Live filler-word count (client-side regex over the growing transcript,
 *     using the SAME word list as the backend's final analysis)
 *   - Sentiment trend sparkline (VADER samples computed by the parent via
 *     debounced /api/analyze-text calls)
 *   - Hesitation flag (live silence > 3s from useInterviewAudio)
 *   - Words-per-minute estimate
 *   - What Nova is currently probing (coverage-map entity)
 */

import { useMemo } from "react";
import { FILLER_WORDS } from "../../lib/constants";

function countFillers(text) {
  if (!text) return 0;
  const lower = " " + text.toLowerCase() + " ";
  let count = 0;
  for (const filler of FILLER_WORDS) {
    const pattern = new RegExp(`(?<=\\s|^)${filler.replace(/ /g, "\\s+")}(?=\\s|$|[.,!?])`, "g");
    count += (lower.match(pattern) || []).length;
  }
  return count;
}

function Sparkline({ points }) {
  if (!points || points.length < 2) {
    return (
      <p className="text-[#8B9BB4]/50 text-xs italic">
        Trend appears as you speak...
      </p>
    );
  }
  // Map compounds [-1..1] to an SVG polyline (y inverted).
  const w = 220;
  const h = 44;
  const step = w / Math.max(points.length - 1, 1);
  const coords = points.map((v, i) => {
    const x = i * step;
    const y = h / 2 - v * (h / 2 - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const last = points[points.length - 1];
  const stroke =
    last > 0.05 ? "#10B981" : last < -0.05 ? "#EF4444" : "#00D4FF";

  return (
    <svg width={w} height={h} className="overflow-visible">
      <line x1="0" y1={h / 2} x2={w} y2={h / 2} stroke="#1A2535" strokeWidth="1" />
      <polyline
        points={coords.join(" ")}
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle
        cx={(points.length - 1) * step}
        cy={h / 2 - last * (h / 2 - 4)}
        r="3"
        fill={stroke}
      />
    </svg>
  );
}

const PRESENCE_BADGE = {
  general: { label: "General", cls: "bg-[#6C63FF]/10 text-[#6C63FF] border-[#6C63FF]/20" },
  gap: { label: "JD Gap", cls: "bg-[#F59E0B]/10 text-[#F59E0B] border-[#F59E0B]/20" },
  matched: { label: "Matched", cls: "bg-[#10B981]/10 text-[#10B981] border-[#10B981]/20" },
  project: { label: "Project", cls: "bg-[#00D4FF]/10 text-[#00D4FF] border-[#00D4FF]/20" },
};

export default function LiveSidebar({
  transcript,
  interim,
  listening,
  hesitationFlag,
  entity,
  sentimentPoints,
  elapsedSec,
}) {
  const fullText = `${transcript} ${interim}`.trim();
  const fillers = useMemo(() => countFillers(fullText), [fullText]);

  const words = fullText.split(/\s+/).filter(Boolean).length;
  const wpm =
    elapsedSec >= 5 && words > 0 ? Math.round((words / elapsedSec) * 60) : null;

  const badge = entity ? PRESENCE_BADGE[entity.presence] || PRESENCE_BADGE.matched : null;

  return (
    <div className="space-y-3">
      {/* Currently probing */}
      {entity && (
        <div className="bg-[#080C14] border border-[#1A2535] rounded-xl p-4">
          <p className="text-[#8B9BB4] text-xs uppercase tracking-wider mb-2">
            Probing
          </p>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#F0F4FF] font-medium text-sm truncate">
              {entity.name}
            </span>
            {badge && (
              <span className={`text-[10px] px-2 py-0.5 rounded-full border whitespace-nowrap ${badge.cls}`}>
                {badge.label}
              </span>
            )}
          </div>
          <p className="text-[#8B9BB4]/70 text-xs mt-1">{entity.category}</p>
        </div>
      )}

      {/* Hesitation flag */}
      <div
        className={`rounded-xl border p-4 transition-all ${
          hesitationFlag
            ? "bg-[#EF4444]/10 border-[#EF4444]/40"
            : "bg-[#080C14] border-[#1A2535]"
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="text-[#8B9BB4] text-xs uppercase tracking-wider">
            Hesitation
          </span>
          <span
            className={`w-2 h-2 rounded-full ${
              hesitationFlag ? "bg-[#EF4444] animate-pulse" : "bg-[#1A2535]"
            }`}
          />
        </div>
        <p
          className={`text-sm mt-1 ${
            hesitationFlag ? "text-[#EF4444] font-medium" : "text-[#8B9BB4]/60"
          }`}
        >
          {hesitationFlag ? "Stuck? Take a breath — resume when ready." : "Flowing normally"}
        </p>
      </div>

      {/* Filler words */}
      <div className="bg-[#080C14] border border-[#1A2535] rounded-xl p-4">
        <p className="text-[#8B9BB4] text-xs uppercase tracking-wider mb-1">
          Filler Words
        </p>
        <p
          className={`text-2xl font-bold ${
            fillers === 0 ? "text-[#10B981]" : fillers > 6 ? "text-[#EF4444]" : "text-[#F59E0B]"
          }`}
        >
          {fillers}
        </p>
      </div>

      {/* Pace */}
      <div className="bg-[#080C14] border border-[#1A2535] rounded-xl p-4">
        <p className="text-[#8B9BB4] text-xs uppercase tracking-wider mb-1">
          Pace
        </p>
        <p className="text-2xl font-bold text-[#F0F4FF]">
          {wpm ?? "—"}
          {wpm && <span className="text-sm text-[#8B9BB4] ml-1">wpm</span>}
        </p>
        {wpm && (
          <p className={`text-xs mt-1 ${wpm > 175 ? "text-[#F59E0B]" : "text-[#8B9BB4]/60"}`}>
            {wpm > 175 ? "A little fast — slow down slightly" : "Good conversational pace"}
          </p>
        )}
      </div>

      {/* Sentiment trend */}
      <div className="bg-[#080C14] border border-[#1A2535] rounded-xl p-4">
        <p className="text-[#8B9BB4] text-xs uppercase tracking-wider mb-2">
          Sentiment Trend
        </p>
        <Sparkline points={sentimentPoints} />
      </div>

      {/* Word counter */}
      <div className="bg-[#080C14] border border-[#1A2535] rounded-xl p-4 flex items-center justify-between">
        <span className="text-[#8B9BB4] text-xs uppercase tracking-wider">
          Words
        </span>
        <span className="text-[#F0F4FF] font-semibold">{words}</span>
      </div>
    </div>
  );
}
