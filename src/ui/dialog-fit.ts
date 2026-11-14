import { type ExtensionContext, VERSION } from "@earendil-works/pi-coding-agent";
import { hostBelow } from "@underactive/pi-topping-primitives/process";

/** Columns and rows: the room a generated dialog needs. */
export interface TerminalSize {
	readonly columns: number;
	readonly rows: number;
}

/** Measured from the generated dialog at 160×80 with fitContent enabled. */
export const STATUSLINE_DIALOG_SIZE: TerminalSize = { columns: 100, rows: 32 };
export const DIALOG_MAX_HEIGHT = 1;
export const MIN_SIZE_PROBE_HOST_VERSION = "1.3.0";

/** An unknown terminal size does not fit. */
export function dialogFits(terminal: TerminalSize | undefined, dialog: TerminalSize): boolean {
	return terminal !== undefined && terminal.columns >= dialog.columns && terminal.rows >= dialog.rows;
}

function positiveInteger(value: unknown): number | undefined {
	return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

function terminalSizeOf(tui: { terminal?: { columns?: unknown; rows?: unknown } }): TerminalSize | undefined {
	const columns = positiveInteger(tui.terminal?.columns);
	const rows = positiveInteger(tui.terminal?.rows);
	return columns === undefined || rows === undefined ? undefined : { columns, rows };
}

/** Read the TUI size through a short-lived custom component; unknown size uses the fallback. */
export async function readTerminalSize(
	ctx: { readonly ui: Pick<ExtensionContext["ui"], "custom"> },
	hostVersion: string = VERSION,
): Promise<TerminalSize | undefined> {
	if (hostBelow(hostVersion, MIN_SIZE_PROBE_HOST_VERSION)) return undefined;
	try {
		return await ctx.ui.custom<TerminalSize | undefined>(
			(tui, _theme, _keybindings, done) => {
				done(terminalSizeOf(tui));
				return { render: () => [], invalidate: () => {} };
			},
			{ overlay: true },
		);
	} catch {
		return undefined;
	}
}
