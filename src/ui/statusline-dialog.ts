import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { showOpenTuiDialog } from "@underactive/pi-topping-opentui/host";
import { buildInitialValues, type MenuSection, type MenuValue } from "@underactive/pi-topping-primitives/menu";
import { createElement } from "react";
import type { StatusLineFeed } from "../types.ts";
import { DIALOG_MAX_HEIGHT, STATUSLINE_DIALOG_SIZE } from "./dialog-fit.ts";
import { StatuslineSettingsDialog, type StatuslineDialogResult } from "./generated/statusline/settings-dialog.ts";

export const STATUSLINE_DIALOG_TITLE = "Pi Topping Statusline: Settings";

export interface StatuslineDialogProps {
	initial: Record<string, MenuValue>;
	feeds: { key: number; customType: string; field: string; prefix: string; format: string }[];
}

/** Use the same sections and ids as the showMenu fallback, including feed and router values. */
export function buildStatuslineDialogProps(
	sections: readonly MenuSection[],
	feeds: readonly StatusLineFeed[],
): StatuslineDialogProps {
	return {
		initial: buildInitialValues({ sections }),
		feeds: feeds.map((feed, key) => ({ key, ...feed })),
	};
}

/** Report errors and resolve undefined so the command can reopen its showMenu fallback. */
export async function openStatuslineDialog(
	ctx: ExtensionCommandContext,
	sections: readonly MenuSection[],
	feeds: readonly StatusLineFeed[],
): Promise<StatuslineDialogResult | undefined> {
	const props = buildStatuslineDialogProps(sections, feeds);
	try {
		return await showOpenTuiDialog<StatuslineDialogResult>(
			ctx,
			(done) => createElement(StatuslineSettingsDialog, { ...props, onDone: done }),
			{
				title: STATUSLINE_DIALOG_TITLE,
				width: STATUSLINE_DIALOG_SIZE.columns,
				maxHeight: DIALOG_MAX_HEIGHT,
				fallback: { applied: false, values: props.initial },
			},
		);
	} catch (error) {
		ctx.ui.notify(`Statusline settings dialog failed: ${error instanceof Error ? error.message : String(error)}`, "error");
		return undefined;
	}
}
