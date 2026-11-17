/**
 * Whether the bottom bar can host compaction progress.
 */
import { COMPACTION_STAND_INS } from "./settings.js";
import type { EffectiveStatusLineSettings } from "./types.js";

/** Whether the bottom bar has somewhere to put the progress: the setting is on and a segment it stands in for is shown. */
export function hostsCompactionProgress(effective: EffectiveStatusLineSettings): boolean {
	return (
		effective.embedCompactionProgress &&
		effective.bottomRightSegments.some((id) => COMPACTION_STAND_INS[id] !== undefined)
	);
}
