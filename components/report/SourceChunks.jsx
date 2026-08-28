/**
 * SourceChunks — per-question traceability: shows the EXACT resume/JD
 * excerpts each question was grounded in. Expandable to keep the report
 * scannable.
 */

import { useState } from "react";

const SOURCE_BADGE = {
  resume: { label: "Resume", cls: "bg-[#6C63FF]/10 text-[#6C63FF] border-[#6C63FF]/20" },
  jd: { label: "Job Description", cls: "bg-[#00D4FF]/10 text-[#00D4FF] border-[#00D4FF]/20" },
};

export default function SourceChunks({ sources, groundingQuality }) {
  const [open, setOpen] = useState(false);

  if (!sources || sources.length === 0) return null;

  return (
    <div className="mt-3">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 text-xs text-[#8B9BB4] hover:text-[#F0F4FF] transition-colors bg-transparent border-none cursor-pointer p-0"
      >
        <svg
          className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-90" : ""}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>
        Grounded in {sources.length} source chunk{sources.length > 1 ? "s" : ""}
        {groundingQuality && groundingQuality !== "strong" && (
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#F59E0B]/10 text-[#F59E0B] border border-[#F59E0B]/20">
            {groundingQuality} grounding
          </span>
        )}
      </button>

      {open && (
        <div className="space-y-2 mt-2">
          {sources.map((s, i) => {
            const badge = SOURCE_BADGE[s.source] || SOURCE_BADGE.resume;
            return (
              <div
                key={i}
                className="bg-[#080C14] border border-[#1A2535] rounded-lg p-3"
              >
                <div className="flex items-center gap-2 mb-1.5">
                  <span className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${badge.cls}`}>
                    {badge.label}
                  </span>
                  <span className="text-[#8B9BB4] text-xs">{s.section}</span>
                  <span className="text-[#8B9BB4]/40 text-[10px] ml-auto">
                    similarity {(1 - (s.distance || 0)).toFixed(2)}
                  </span>
                </div>
                <p className="text-[#8B9BB4] text-xs leading-relaxed">
                  “{s.snippet}
                  {s.snippet.length >= 240 ? "…" : ""}”
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
