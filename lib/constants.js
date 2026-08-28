/**
 * Shared constants for Nova's interview pipeline.
 * Kept in sync with backend/analysis/text_analysis.py FILLER_WORDS so the
 * live sidebar counts exactly what the final report will count.
 */

export const FILLER_WORDS = [
  "um", "uh", "like", "you know", "so", "actually", "basically",
  "literally", "i mean", "right", "okay", "well", "hmm",
];

/** Silence lasting >= this many seconds becomes a recorded pause event. */
export const PAUSE_THRESHOLD_SEC = 1.5;

/** A pause lasting >= this many seconds raises a live hesitation flag. */
export const HESITATION_THRESHOLD_SEC = 3.0;

/** RMS amplitude below this counts as silence (0..1 normalized). */
export const SILENCE_RMS = 0.015;

/** How often (ms) the live sidebar recomputes its metrics. */
export const SIDEBAR_UPDATE_MS = 800;

/** How often (ms) the sentiment trend samples the transcript. */
export const SENTIMENT_SAMPLE_MS = 3000;
