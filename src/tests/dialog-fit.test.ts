import assert from "node:assert/strict";
import { createElement } from "react";
import test from "node:test";
import { mountOpenTui } from "@underactive/pi-topping-opentui/host";
import { MOCKUP_PALETTE } from "@underactive/pi-topping-opentui/theme";
import { StatuslineSettingsDialog } from "../ui/generated/statusline/settings-dialog.ts";
import { dialogFits, readTerminalSize, STATUSLINE_DIALOG_SIZE } from "../ui/dialog-fit.ts";
import { createDialogHost, ROOMY_TERMINAL } from "./dialog-harness.ts";

test("the dialog fit threshold matches the measured generated dialog", () => {
	const mounted = mountOpenTui(
		createElement(StatuslineSettingsDialog, { onDone: () => {} }),
		{ width: 160, height: 80, theme: MOCKUP_PALETTE, fitContent: true },
	);
	try {
		assert.equal(mounted.lines().length, STATUSLINE_DIALOG_SIZE.rows);
		const panelColumns = mounted.cells().flatMap(row =>
			row.flatMap((cell, index) => cell.bg === MOCKUP_PALETTE.panel ? [index + 1] : []),
		);
		assert.ok(panelColumns.length > 0);
		assert.equal(Math.max(...panelColumns), STATUSLINE_DIALOG_SIZE.columns);
	} finally {
		mounted.unmount();
	}
});

test("dialogFits requires a known terminal at least as large as the dialog", () => {
	assert.equal(dialogFits(STATUSLINE_DIALOG_SIZE, STATUSLINE_DIALOG_SIZE), true);
	assert.equal(dialogFits({ columns: 99, rows: 40 }, STATUSLINE_DIALOG_SIZE), false);
	assert.equal(dialogFits({ columns: 120, rows: 31 }, STATUSLINE_DIALOG_SIZE), false);
	assert.equal(dialogFits(undefined, STATUSLINE_DIALOG_SIZE), false);
});

test("readTerminalSize reads the TUI and drops its already-completed probe", async () => {
	const host = createDialogHost({ terminal: ROOMY_TERMINAL });
	assert.deepEqual(await readTerminalSize(host.ctx), ROOMY_TERMINAL);
	assert.equal(host.customCalls(), 1);
	assert.deepEqual(host.shown, []);
	assert.deepEqual(host.customOptions[0], { overlay: true });
});

test("readTerminalSize treats unknown size and older hosts as too small", async () => {
	const unknown = createDialogHost();
	assert.equal(await readTerminalSize(unknown.ctx), undefined);
	assert.equal(unknown.customCalls(), 1);

	const oldHost = createDialogHost({ terminal: ROOMY_TERMINAL });
	assert.equal(await readTerminalSize(oldHost.ctx, "1.2.0"), undefined);
	assert.equal(oldHost.customCalls(), 0);
});
