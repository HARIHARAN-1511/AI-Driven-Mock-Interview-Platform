/**
 * HesitationTimeline — interview-wide bar showing exactly WHERE the
 * candidate got stuck. Each event is positioned by its absolute offset on
 * the interview clock; height/color encode severity.
 */

function severityColor(durationSec) {
  if (durationSec >= 6) return "#B91C1C"; // froze
  if (durationSec >= 4) return "#EF4444"; // stuck
  return "#F59E0B"; // long pause
}

export default function HesitationTimeline({ timeline }) {
  const total = timeline?.total_duration_sec || 0;
  const events = timeline?.events || [];

  if (!total || events.length === 0) {
    return (
      <div className="bg-[#0F1520] border border-[#1A2535] rounded-2xl p-6">
        <h3 className="text-[#F0F4FF] font-semibold mb-2">Hesitation Timeline</h3>
        <p className="text-[#10B981] text-sm">
          No significant hesitations detected — smooth delivery throughout.
        </p>
      </div>
    );
  }

  const longest = Math.max(...events.map((e) => e.duration_sec));

  return (
    <div className="bg-[#0F1520] border border-[#1A2535] rounded-2xl p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-[#F0F4FF] font-semibold">Hesitation Timeline</h3>
        <span className="text-[#8B9BB4] text-xs">
          {events.length} event{events.length > 1 ? "s" : ""} ·{" "}
          {Math.round(total / 60)}m {Math.round(total % 60)}s total
        </span>
      </div>

      {/* The bar */}
      <div className="relative h-16 bg-[#080C14] border border-[#1A2535] rounded-xl overflow-hidden">
        {/* minute gridlines */}
        {Array.from({ length: Math.floor(total / 30) }, (_, i) => (
          <div
            key={i}
            className="absolute top-0 bottom-0 w-px bg-[#1A2535]/60"
            style={{ left: `${((i + 1) * 30) / total * 100}%` }}
          />
        ))}

        {events.map((e, i) => {
          const leftPct = Math.min((e.t_sec / total) * 100, 97);
          const heightPct = Math.min(40 + (e.duration_sec / longest) * 60, 100);
          return (
            <div
              key={i}
              title={`Q at ${Math.round(e.t_sec)}s — paused ${e.duration_sec}s (${e.entity})`}
              className="absolute bottom-0 rounded-t-md cursor-help transition-transform hover:scale-y-105"
              style={{
                left: `${leftPct}%`,
                width: `${Math.max((e.duration_sec / total) * 100, 0.8)}%`,
                height: `${heightPct}%`,
                backgroundColor: severityColor(e.duration_sec),
                opacity: 0.85,
              }}
            />
          );
        })}
      </div>

      {/* Axis */}
      <div className="flex justify-between mt-1.5 text-[10px] text-[#8B9BB4]/70">
        <span>0:00</span>
        <span>
          {Math.floor(total / 60)}:{String(Math.round(total % 60)).padStart(2, "0")}
        </span>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-4 mt-4">
        {[
          ["#F59E0B", "Long pause (3–4s)"],
          ["#EF4444", "Stuck (4–6s)"],
          ["#B91C1C", "Froze (6s+)"],
        ].map(([color, label]) => (
          <span key={label} className="flex items-center gap-1.5 text-xs text-[#8B9BB4]">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: color }} />
            {label}
          </span>
        ))}
      </div>

      {/* Worst moments */}
      <div className="mt-4 space-y-1.5">
        {[...events]
          .sort((a, b) => b.duration_sec - a.duration_sec)
          .slice(0, 3)
          .map((e, i) => (
            <p key={i} className="text-xs text-[#8B9BB4]">
              <span className="text-[#F0F4FF] font-medium">
                {Math.floor(e.t_sec / 60)}:{String(Math.round(e.t_sec % 60)).padStart(2, "0")}
              </span>{" "}
              — paused {e.duration_sec}s while answering about{" "}
              <span className="text-[#00D4FF]">{e.entity}</span>
            </p>
          ))}
      </div>
    </div>
  );
}
