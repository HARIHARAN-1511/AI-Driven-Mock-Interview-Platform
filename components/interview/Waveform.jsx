/**
 * Waveform — real-time amplitude visualization driven by actual mic levels
 * (useInterviewAudio's liveLevels), not random animation.
 */

export default function Waveform({ levels, active, color = "#6C63FF" }) {
  return (
    <div className="flex items-end justify-center gap-[3px] h-10">
      {levels.map((h, i) => (
        <div
          key={i}
          className="w-1.5 rounded-full transition-all duration-100"
          style={{
            height: `${active ? h : 3}px`,
            backgroundColor: color,
            opacity: active ? 0.45 + Math.min(h / 40, 1) * 0.55 : 0.25,
          }}
        />
      ))}
    </div>
  );
}
