import assert from "node:assert/strict";
import test from "node:test";
import { mountOpenTui } from "@underactive/pi-topping-opentui/host";
import { MOCKUP_PALETTE } from "@underactive/pi-topping-opentui/theme";
import { createElement, type ReactNode } from "react";
import { buildSections } from "../settings-menu.ts";
import { DIALOG_MAX_HEIGHT, MIN_ROOM, type Room, STATUSLINE_SIZE } from "../ui/dialog-fit.ts";
import { StatuslineSettingsDialog } from "../ui/generated/statusline/settings-dialog.ts";
import { openStatuslineDialog } from "../ui/statusline-dialog.ts";
import { createDialogHost, KEY, press, screen, type TerminalSize } from "./dialog-harness.ts";

const dialog = (initial?: Record<string, string>): ReactNode =>
	createElement(StatuslineSettingsDialog, { ...(initial ? { initial } : {}), onDone: () => {} });

/**
 * The dialog as pi's overlay draws it in a frame of `room`: the dialog reads the frame's size,
 * and the frame is as tall as the dialog's content, up to the frame's height.
 */
async function measure(element: ReactNode, room: Room, keys: string[] = []): Promise<{ size: Room; rows: string[] }> {
	const mounted = mountOpenTui(element, { width: room.width, height: room.height, theme: MOCKUP_PALETTE, fitContent: true });
	try {
		for (const key of keys) {
			mounted.input(key);
			// React commits key-driven state updates asynchronously; the frame cache is
			// invalidated on commit, so yield for it before reading or sending the next key.
			await new Promise(resolve => setImmediate(resolve));
		}
		const rows = mounted.charFrame().split("\n");
		return { size: { width: Math.max(...rows.map(row => [...row.trimEnd()].length)), height: rows.length }, rows };
	} finally {
		mounted.unmount();
	}
}

/** The dialog has no outer frame: a bar runs down its left edge and closes with a row that holds the bar alone. */
function assertWhole(rows: string[], what: string): void {
	assert.equal(rows.at(-1)!.trimEnd(), "▌", `${what}: the closing row of the bar is the last row`);
	assert.match(rows.at(-2)!, /esc back/, `${what}: the key hints sit above the closing row`);
	assert.ok(rows.some(row => /╮$/.test(row.trimEnd())) && rows.some(row => /╯$/.test(row.trimEnd())), `${what}: the panes' right borders are drawn`);
}

test("in a roomy terminal the dialog takes its full size, and may take every row", async () => {
	// The two columns right of the content are the panel's padding, which pi leaves blank.
	assert.deepEqual((await measure(dialog(), { width: 160, height: 80 })).size, { width: STATUSLINE_SIZE.width - 2, height: STATUSLINE_SIZE.height });
	assert.deepEqual(STATUSLINE_SIZE, { width: 100, height: 32 });
	// The dialog is given the terminal's height, so it can lay itself out in it.
	assert.equal(DIALOG_MAX_HEIGHT, 1);

	const mounted = mountOpenTui(dialog(), { width: 160, height: 80, theme: MOCKUP_PALETTE, fitContent: true });
	try {
		const panelColumns = mounted.cells().flatMap(row =>
			row.flatMap((cell, index) => cell.bg === MOCKUP_PALETTE.panel ? [index + 1] : []),
		);
		assert.equal(Math.max(...panelColumns), STATUSLINE_SIZE.width, "the panel, padding included, is the overlay's width");
	} finally {
		mounted.unmount();
	}
});

test("the dialog fills the room it is given, from its full size down to 80x24", async () => {
	assert.deepEqual(MIN_ROOM, { width: 80, height: 24 });
	for (const width of [80, 81, 90, 99, 100]) {
		for (const height of [24, 25, 28, 31, 32]) {
			const { size, rows } = await measure(dialog(), { width, height });
			const what = `${width}x${height}`;
			assert.deepEqual(size, { width: width - 2, height }, what);
			assertWhole(rows, what);
		}
	}
	const full = (await measure(dialog(), STATUSLINE_SIZE)).rows.join("\n");
	assert.match(full, /Ask anything…/, "the full-size preview shows the prompt line");
	assert.match(full, /↑↓ move/, "and the whole legend");
	const smallest = (await measure(dialog(), MIN_ROOM)).rows.join("\n");
	assert.doesNotMatch(smallest, /Ask anything…/, "80x24: the preview keeps its two bars and drops the prompt line");
	assert.doesNotMatch(smallest, /↑↓ move/, "80x24: the legend leaves out ↑↓ to fit");
	assert.match(smallest, /←→ cycle · space toggle · enter edit · tab focus · ctrl\+s apply · esc back/);
});

test("at 80x24 the list and the router editor scroll to keep the cursor in view", async () => {
	const routers = { modelRouters: "switchyard, alpha, beta, gamma, delta" };
	const last = (await measure(dialog(routers), MIN_ROOM, [KEY.right, ...Array<string>(10).fill(KEY.down)])).rows.join("\n");
	assert.match(last, /▸ Embed compaction progress/, "the last row is in view");
	assert.match(last, /11\/11/);
	assert.doesNotMatch(last, /Transparent Segments/, "the first rows scrolled out");
	assert.match(last, /switchyard, alp…/, "a value too long for its column is cut");

	const editor = [KEY.right, ...Array<string>(6).fill(KEY.down), KEY.enter];
	const opened = (await measure(dialog(routers), MIN_ROOM, editor)).rows.join("\n");
	assert.match(opened, /switchyard {2}\(built in\)/);
	assert.match(opened, /▸ 1\. alpha/);
	const done = (await measure(dialog(routers), MIN_ROOM, [...editor, ...Array<string>(5).fill(KEY.down)])).rows.join("\n");
	assert.match(done, /4\. delta/);
	assert.match(done, /\+ add router/);
	assert.match(done, /Done/, "Done stays in view");
	assert.doesNotMatch(done, /\(built in\)/, "the built-in row scrolled out");
});

test("below 80x24 the dialog keeps that size, and the terminal cuts it", async () => {
	const cut = (rows: string[], width: number, height: number) =>
		rows.slice(0, height).map(row => [...row].slice(0, width).join("").trimEnd());
	const smallest = (await measure(dialog(), MIN_ROOM)).rows;

	const short = (await measure(dialog(), { width: MIN_ROOM.width, height: MIN_ROOM.height - 1 })).rows;
	assert.equal(short.length, MIN_ROOM.height - 1, "one row less");
	assert.match(short.at(-1)!, /esc back/, "one row less loses the closing row; the key hints are last");
	assert.deepEqual(cut(short, 80, 23), cut(smallest, 80, 23), "the rows above are the 80x24 layout's");

	// Only the panel's padding is right of column 78, so two columns less still shows every border.
	assertWhole((await measure(dialog(), { width: MIN_ROOM.width - 2, height: MIN_ROOM.height })).rows, "78 columns");
	const narrow = (await measure(dialog(), { width: MIN_ROOM.width - 3, height: MIN_ROOM.height })).rows;
	assert.deepEqual(cut(narrow, 77, 24), cut(smallest, 77, 24), "a third column less cuts the 80x24 layout, panes' right borders included");
	assert.ok(smallest.some(row => [...row.trimEnd()].length === 78 && /╮$/.test(row.trimEnd())), "which has a pane border in column 78");

	const tiny = (await measure(dialog(), { width: 60, height: 16 })).rows;
	assert.deepEqual(cut(tiny, 60, 16), cut(smallest, 60, 16), "60x16 shows the 80x24 layout's top-left corner");
});

test("an open dialog lays itself out again when the terminal is resized", async () => {
	const terminal: TerminalSize = { columns: 120, rows: 40 };
	const host = createDialogHost({ terminal });
	const opened = openStatuslineDialog(host.ctx, buildSections({}), []);
	const shown = await host.dialog();
	assert.equal(shown.render(STATUSLINE_SIZE.width).length, STATUSLINE_SIZE.height);

	// pi narrows the overlay to the terminal's width and hands the component that width.
	terminal.columns = 80;
	terminal.rows = 24;
	const small = screen(shown, 80).split("\n");
	assert.equal(small.length, 24, "the dialog shrinks to the terminal's rows");
	assert.ok(small.every(row => [...row].length <= 80));
	assertWhole(small, "after shrinking to 80x24");

	terminal.columns = 120;
	terminal.rows = 40;
	assert.equal(shown.render(STATUSLINE_SIZE.width).length, STATUSLINE_SIZE.height, "and grows back to its full size");

	await press(shown, KEY.esc);
	assert.equal((await opened)?.applied, false);
	assert.deepEqual(host.notifications, []);
});
