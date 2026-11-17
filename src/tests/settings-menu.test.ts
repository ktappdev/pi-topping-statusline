/**
 * Host-level smoke for /topping-statusline-settings: the command opens the
 * generated settings dialog through ctx.ui.custom at every terminal size,
 * applying persists the draft and cancelling leaves everything alone. Keys go
 * through the dialog component's public surface (handleInput, render).
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { buildSections, registerSettingsCommand, valuesToSettings } from "../settings-menu.ts";
import { createSettingsState, DEFAULT_FEEDS, saveSettings, settingsPath } from "../settings.ts";
import { createDialogHost, type DialogHost, KEY, press, ROOMY_TERMINAL, screen, type TerminalSize } from "./dialog-harness.ts";

type CommandHandler = (args: string, ctx: ExtensionCommandContext) => Promise<void> | void;

interface Host {
	/** Run the command; resolves once its dialog has closed. */
	run: () => Promise<void> | void;
	dialog: () => Promise<Component>;
	ui: DialogHost;
	changes: () => number;
	settings: () => ReturnType<typeof createSettingsState>["settings"];
}

/** Register the real command against fakes and expose the dialog it opens. */
function host(options: { failCustomAt?: number; terminal?: TerminalSize } = {}): Host {
	const commands = new Map<string, CommandHandler>();
	const fakePi = {
		registerCommand: (name: string, command: { handler: CommandHandler }) => commands.set(name, command.handler),
	} as unknown as ExtensionAPI;
	const state = createSettingsState();
	let changes = 0;
	registerSettingsCommand(fakePi, state, () => changes++);
	const handler = commands.get("topping-statusline-settings");
	assert.ok(handler, "the command must be registered");
	const ui = createDialogHost({
		terminal: options.terminal ?? { ...ROOMY_TERMINAL },
		...(options.failCustomAt === undefined ? {} : { failCustomAt: options.failCustomAt }),
	});
	return {
		run: () => handler("", ui.ctx),
		dialog: () => ui.dialog(),
		ui,
		changes: () => changes,
		settings: () => state.settings,
	};
}

function withTempAgentDir<T>(run: (dir: string) => Promise<T>): Promise<T> {
	const dir = mkdtempSync(join(tmpdir(), "statusline-menu-"));
	const previous = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = dir;
	return run(dir).finally(() => {
		if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previous;
		rmSync(dir, { recursive: true, force: true });
	});
}

const repeat = (key: string, times: number): string[] => Array<string>(times).fill(key);

/** The last key closes the dialog, which disposes it, so it is sent without waiting for a render. */
function close(dialog: Component, key: string): void {
	if (!dialog.handleInput) throw new Error("dialog component does not handle input");
	dialog.handleInput(key);
}

/** From the sections, open Global and move to Model routers, its seventh row. */
const TO_MODEL_ROUTERS = [KEY.right, ...repeat(KEY.down, 6)];

const OLD_GREEN_LABEL = ["NVIDIA-green when using", "Switchyard"].join(" ");
const ANIMATION_LABEL = "Animate NVIDIA-green border";

test("the settings command opens the generated dialog; adding a feed and applying saves it", () =>
	withTempAgentDir(async () => {
		const h = host();
		const run = h.run();
		const dialog = await h.dialog();
		assert.deepEqual(h.ui.customOptions[0], {
			overlay: true,
			blocked: { kind: "question", message: "Pi Topping Statusline: Settings" },
			overlayOptions: { width: 100, maxHeight: "100%" },
		});

		const frame = screen(dialog);
		assert.match(frame, /PI TOPPING STATUSLINE: SETTINGS/);
		assert.match(frame, /Live editor preview/, "the preview is present");
		assert.match(frame, /▸ Transparent Segments\s+on/, "the selected row carries the ▸ marker");
		assert.match(frame, /esc back/, "the key hints are shown");

		// Feeds is the last section, so up wraps to it; "+ add feed" follows five rows per feed.
		await press(dialog, KEY.up, KEY.right, ...repeat(KEY.down, 5 * DEFAULT_FEEDS.length));
		assert.match(screen(dialog), /─ Feeds ─/);
		await press(dialog, KEY.enter);
		const n = DEFAULT_FEEDS.length + 1;
		assert.match(screen(dialog), new RegExp(`▸ ${n}\\. type\\s+\\(empty\\)`), "the new feed's first row takes the cursor");

		await press(dialog, KEY.enter, ..."my-ext/tokens", KEY.enter, KEY.down);
		await press(dialog, KEY.enter, ..."count", KEY.enter, KEY.down, KEY.down);
		assert.match(screen(dialog), new RegExp(`▸ ${n}\\. format\\s+currency`));
		await press(dialog, KEY.right);
		const edited = screen(dialog);
		assert.match(edited, new RegExp(`${n}\\. type\\s+my-ext/tokens`), "the committed text shows in the row");
		assert.match(edited, new RegExp(`${n}\\. field\\s+count`));
		assert.match(edited, new RegExp(`▸ ${n}\\. format\\s+number`), "right cycles the format");

		close(dialog, KEY.ctrlS);
		await run;

		const added = { customType: "my-ext/tokens", field: "count", prefix: "", format: "number" };
		assert.equal(h.changes(), 1);
		assert.deepEqual(h.settings().feeds, [...DEFAULT_FEEDS, added]);
		assert.deepEqual(JSON.parse(readFileSync(settingsPath(), "utf8")).feeds, [...DEFAULT_FEEDS, added]);
		assert.deepEqual(h.ui.notifications, []);
	}));

test("escape resolves the command without applying the edited draft", () =>
	withTempAgentDir(async () => {
		const h = host();
		const run = h.run();
		const dialog = await h.dialog();
		await press(dialog, KEY.right, KEY.space);
		assert.match(screen(dialog), /▸ Transparent Segments\s+off/, "the draft differs from the saved settings");
		await press(dialog, KEY.esc);
		close(dialog, KEY.esc);
		await run;

		assert.equal(h.changes(), 0);
		assert.deepEqual(h.settings(), {}, "cancelling leaves the loaded settings untouched");
		assert.equal(existsSync(settingsPath()), false, "nothing is written on cancel");
		assert.deepEqual(h.ui.notifications, []);
	}));

test("Model routers is immediately before the NVIDIA-green toggle and round-trips as user ids", () => {
	const global = buildSections({ modelRouters: ["acme"] })[0];
	assert.ok(global);
	const routerIndex = global.items.findIndex(item => item.id === "modelRouters");
	const greenIndex = global.items.findIndex(item => item.id === "nvidiaGreenBorder");
	const router = global.items[routerIndex];
	const green = global.items[greenIndex];
	assert.equal(routerIndex + 1, greenIndex);
	assert.deepEqual(router, { kind: "pick", id: "modelRouters", label: "Model routers", value: "switchyard, acme" });
	assert.ok(green && green.kind === "toggle");
	assert.equal(green.label, "NVIDIA-green border when using model routers");
	assert.deepEqual(valuesToSettings({ modelRouters: "switchyard, acme" }).modelRouters, ["acme"]);
});

test("the settings dialog labels the router list and keeps the animation row", () =>
	withTempAgentDir(async () => {
		const h = host();
		const run = h.run();
		const dialog = await h.dialog();
		const frame = screen(dialog);
		const routerIndex = frame.search(/Model routers\s+switchyard/);
		// The label column cuts the last letters; opentui-data.test.ts checks the whole label.
		const greenIndex = frame.indexOf("NVIDIA-green border when using model route");
		assert.ok(routerIndex >= 0, "the router row shows switchyard as its value");
		assert.ok(greenIndex > routerIndex, "the green toggle follows the router row");
		assert.ok(!frame.includes(OLD_GREEN_LABEL), "the Switchyard-only green label is gone");
		assert.ok(frame.includes(ANIMATION_LABEL), "the animation label is unchanged");
		close(dialog, KEY.esc);
		await run;
	}));

test("the router editor adds, edits, deletes and applies model routers", () =>
	withTempAgentDir(async () => {
		assert.equal(saveSettings({ modelRouters: ["openrouter"] }).ok, true);
		const h = host();
		const run = h.run();
		const dialog = await h.dialog();
		await press(dialog, ...TO_MODEL_ROUTERS);
		assert.match(screen(dialog), /▸ Model routers\s+switchyard, openrouter/);
		await press(dialog, KEY.enter);
		let frame = screen(dialog);
		assert.match(frame, /─ Model routers ─/);
		assert.match(frame, /switchyard {2}\(built in\)/);
		assert.match(frame, /▸ 1\. openrouter/, "the cursor starts on the first user router; the built-in row is not selectable");

		await press(dialog, KEY.enter, ...repeat(KEY.backspace, "openrouter".length), ..."litellm", KEY.enter);
		assert.match(screen(dialog), /▸ 1\. litellm/);

		await press(dialog, KEY.down, KEY.enter);
		assert.match(screen(dialog), /▸ 2\. \(empty\)/, "+ add router adds a blank row and moves to it");
		await press(dialog, KEY.down, KEY.enter);
		frame = screen(dialog);
		assert.match(frame, /▸ 3\. \(empty\)/);
		assert.match(frame, / {2}2\. \(empty\)/, "the blank row survives the next add");
		await press(dialog, KEY.enter, ..."foo", KEY.enter);
		assert.match(screen(dialog), /▸ 3\. foo/);
		await press(dialog, KEY.delete);
		frame = screen(dialog);
		assert.doesNotMatch(frame, /foo/, "Delete removes the router under the cursor");
		assert.match(frame, /▸ 2\. \(empty\)/, "the other blank row remains after a removal");

		await press(dialog, KEY.down, KEY.down, KEY.enter);
		frame = screen(dialog);
		assert.doesNotMatch(frame, /\(built in\)/, "Done closes the editor");
		assert.match(frame, /▸ Model routers\s+switchyard, litellm/, "blank rows are dropped");

		close(dialog, KEY.ctrlS);
		await run;
		assert.deepEqual(h.settings().modelRouters, ["litellm"]);
		assert.deepEqual(JSON.parse(readFileSync(settingsPath(), "utf8")).modelRouters, ["litellm"]);
		assert.equal(h.changes(), 1);
	}));

test("the router editor refuses built-in ids, spaces, and case-insensitive duplicates", async () => {
	const cases = [
		{ initial: [], name: "Switchyard", error: "switchyard is built in" },
		{ initial: [], name: "a b", error: "\"a b\": a provider id can't contain spaces or commas" },
		{ initial: ["litellm"], name: "LiteLLM", error: '"LiteLLM" is already listed' },
	];
	for (const scenario of cases) {
		await withTempAgentDir(async () => {
			if (scenario.initial.length > 0) assert.equal(saveSettings({ modelRouters: scenario.initial }).ok, true);
			const original = ["switchyard", ...scenario.initial].join(", ");
			const h = host();
			const run = h.run();
			const dialog = await h.dialog();
			await press(dialog, ...TO_MODEL_ROUTERS, KEY.enter);
			// "+ add router" follows the user routers; the new blank row takes the cursor.
			await press(dialog, ...repeat(KEY.down, scenario.initial.length), KEY.enter);
			await press(dialog, KEY.enter, ...scenario.name, KEY.enter);
			// Then down past "+ add router" to Done.
			await press(dialog, KEY.down, KEY.down, KEY.enter);

			const frame = screen(dialog);
			assert.match(frame, /\(built in\)/, `${scenario.name}: validation keeps the editor open`);
			assert.ok(frame.includes(scenario.error), `${scenario.name}: the validation reason is visible`);

			await press(dialog, KEY.esc);
			assert.match(screen(dialog), new RegExp(`▸ Model routers\\s+${original}`), `${scenario.name}: the row keeps its value`);
			await press(dialog, KEY.esc);
			close(dialog, KEY.esc);
			await run;
			assert.equal(h.changes(), 0);
		});
	}
});

test("cancelling the router editor preserves the dialog's draft and applies nothing", () =>
	withTempAgentDir(async () => {
		const h = host();
		const run = h.run();
		const dialog = await h.dialog();
		// With no user routers the cursor opens on "+ add router".
		await press(dialog, ...TO_MODEL_ROUTERS, KEY.enter, KEY.enter);
		await press(dialog, KEY.enter, ..."litellm", KEY.enter);
		assert.match(screen(dialog), /▸ 1\. litellm/);
		await press(dialog, KEY.esc);

		const frame = screen(dialog);
		assert.doesNotMatch(frame, /\(built in\)/, "escape closes the editor");
		assert.match(frame, /▸ Model routers\s+switchyard\s/, "the row keeps its value");
		assert.doesNotMatch(frame, /litellm/);
		await press(dialog, KEY.down);
		assert.match(screen(dialog), /▸ NVIDIA-green border/, "the dialog accepts input after the editor closes");
		await press(dialog, KEY.esc);
		close(dialog, KEY.esc);
		await run;
		assert.equal(h.changes(), 0);
		assert.equal(existsSync(settingsPath()), false, "cancelling never writes settings");
	}));

test("the command opens the generated dialog at every terminal size", () =>
	withTempAgentDir(async () => {
		for (const terminal of [{ columns: 80, rows: 24 }, { columns: 60, rows: 16 }, { columns: 46, rows: 60 }]) {
			const what = `${terminal.columns}x${terminal.rows}`;
			const h = host({ terminal });
			const run = h.run();
			const dialog = await h.dialog();
			// pi narrows the overlay to the terminal's width.
			const rows = screen(dialog, Math.min(100, terminal.columns)).split("\n");
			assert.match(rows[1] ?? "", /PI TOPPING STATUSLINE: SETTINGS/, `${what}: the generated dialog`);
			assert.ok(rows.length <= terminal.rows, `${what}: no taller than the terminal`);
			if (terminal.columns >= 80 && terminal.rows >= 24) {
				assert.equal(rows.length, 24, `${what}: the dialog takes every row`);
				assert.match(rows.at(-2) ?? "", /esc back/, `${what}: the key hints are drawn`);
			}
			assert.equal(h.ui.customCalls(), 1, `${what}: nothing else opens`);
			close(dialog, KEY.esc);
			await run;
			assert.equal(h.changes(), 0);
		}
	}));

test("a dialog error reports the problem and saves nothing", () =>
	withTempAgentDir(async () => {
		const h = host({ failCustomAt: 1 });
		await h.run();
		assert.deepEqual(h.ui.notifications, [{ message: "Statusline settings dialog failed: custom failed", type: "error" }]);
		assert.equal(h.ui.customCalls(), 1, "no other dialog opens");
		assert.equal(h.changes(), 0);
		assert.deepEqual(h.settings(), {});
		assert.equal(existsSync(settingsPath()), false, "the failed dialog does not write settings");
	}));
