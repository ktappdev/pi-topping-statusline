/**
 * Host-level smoke for /topping-statusline-settings: the command mounts the
 * shared menu from @underactive/pi-topping-primitives through ctx.ui.custom,
 * applying persists the draft and cancelling leaves everything alone. The menu's
 * own behaviour is covered by the package's menu-*.test.ts suites; only the
 * component's public surface (handleInput, render, snapshot) is used here.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ExtensionAPI, ExtensionCommandContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Component, KeybindingsManager, TUI } from "@earendil-works/pi-tui";
import { MenuComponent } from "@underactive/pi-topping-primitives/menu";
import { SegmentContextBuilder } from "../context.ts";
import { stripAnsi } from "../footer.ts";
import { buildSections, registerSettingsCommand, valuesToSettings } from "../settings-menu.ts";
import { createSettingsState, DEFAULT_FEEDS, saveSettings, settingsPath } from "../settings.ts";

const KEY = {
	up: "\x1b[A",
	down: "\x1b[B",
	right: "\x1b[C",
	space: " ",
	enter: "\r",
	escape: "\x1b",
	tab: "\t",
	backspace: "\x7f",
} as const;

const theme = {
	fg: (_color: string, text: string) => text,
	bg: (_color: string, text: string) => text,
	bold: (text: string) => text,
	getBgAnsi: () => "",
} as unknown as Theme;

type CommandHandler = (args: string, ctx: ExtensionCommandContext) => Promise<void> | void;
type OverlayFactory = (tui: TUI, theme: Theme, keybindings: KeybindingsManager, done: (result: unknown) => void) => Component;

interface Host {
	handler: CommandHandler;
	ctx: ExtensionCommandContext;
	/** The component the command mounted first. */
	mounted: () => MenuComponent;
	/** The most recently mounted component, including nested menus. */
	top: () => MenuComponent;
	overlayOptions: () => unknown;
	notices: string[];
	changes: () => number;
	settings: () => ReturnType<typeof createSettingsState>["settings"];
	dispose: () => void;
}

/** Register the real command against fakes and expose what the command mounts. */
function host(options: { failCustomAt?: number; terminal?: { columns: number; rows: number } } = {}): Host {
	const commands = new Map<string, CommandHandler>();
	const fakePi = {
		registerCommand: (name: string, options: { handler: CommandHandler }) => commands.set(name, options.handler),
		exec: async () => undefined,
		getThinkingLevel: () => "off",
	} as unknown as ExtensionAPI;
	const state = createSettingsState();
	const builder = new SegmentContextBuilder(fakePi);
	let changes = 0;
	registerSettingsCommand(fakePi, state, builder, () => changes++);
	const handler = commands.get("topping-statusline-settings");
	assert.ok(handler, "the command must be registered");

	const mounts: Component[] = [];
	let overlayOptions: unknown;
	const notices: string[] = [];
	let customCallCount = 0;
	const tui = { requestRender: () => {}, ...(options.terminal ? { terminal: options.terminal } : {}) } as unknown as TUI;
	const ctx = {
		mode: "tui",
		ui: {
			theme,
			notify: (message: string) => notices.push(message),
			custom: (factory: OverlayFactory, given: unknown) => {
				customCallCount++;
				if (customCallCount === options.failCustomAt) return Promise.reject(new Error("custom failed"));
				return new Promise(resolve => {
					let closed = false;
					const done = (result: unknown): void => {
						closed = true;
						resolve(result);
					};
					const component = factory(tui, theme, {} as KeybindingsManager, done);
					if (closed) return;
					if (mounts.length === 0) overlayOptions = given;
					mounts.push(component);
				});
			},
		},
	} as unknown as ExtensionCommandContext;

	return {
		handler,
		ctx,
		mounted: () => {
			const component = mounts[0];
			assert.ok(component instanceof MenuComponent, "the command must mount the shared MenuComponent");
			return component;
		},
		top: () => {
			const component = mounts.at(-1);
			assert.ok(component instanceof MenuComponent, "the top overlay must be the shared MenuComponent");
			return component;
		},
		overlayOptions: () => overlayOptions,
		notices,
		changes: () => changes,
		settings: () => state.settings,
		dispose: () => builder.dispose(),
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

const plain = (menu: MenuComponent, width = 80) => menu.render(width).map(stripAnsi);
const typeText = (menu: MenuComponent, text: string) => {
	for (const ch of text) menu.handleInput(ch);
};

function moveTo(menu: MenuComponent, id: string): void {
	const rows = menu.snapshot().rowCount;
	for (let i = 0; i < rows; i++) {
		if (menu.snapshot().cursorId === id) return;
		menu.handleInput(KEY.down);
	}
	for (let i = 0; i < rows; i++) {
		if (menu.snapshot().cursorId === id) return;
		menu.handleInput(KEY.up);
	}
	assert.equal(menu.snapshot().cursorId, id, `menu cursor should reach ${id}`);
}

const flush = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

const OLD_GREEN_LABEL = ["NVIDIA-green when using", "Switchyard"].join(" ");
const ANIMATION_LABEL = "Animate NVIDIA-green border";

async function openRouterEditor(h: Host) {
	const run = h.handler("", h.ctx);
	await flush();
	const parent = h.mounted();
	moveTo(parent, "modelRouters");
	parent.handleInput(KEY.enter);
	return { run, parent, popup: h.top() };
}

test("the settings command mounts the shared menu; adding a feed and applying saves it", () =>
	withTempAgentDir(async () => {
		const h = host();
		try {
			const run = h.handler("", h.ctx);
			await flush();
			const menu = h.mounted();
			assert.deepEqual(h.overlayOptions(), { overlay: true, blocked: { kind: "question", message: "Pi Topping Statusline: Settings" }, overlayOptions: { width: "90%", maxHeight: "85%" } });

			const frame = plain(menu);
			assert.match(frame[0] ?? "", /Pi Topping Statusline: Settings/);
			assert.ok(frame.some(line => line.includes("─ Preview ")), "the live preview section is present");
			assert.ok(frame.some(line => /❯ \[■\] Transparent Segments\s+ON/.test(line)), "the selected row carries the ❯ marker");
			assert.ok(!frame.some(line => /^║\s+> /.test(line)), "the old > marker is gone");
			assert.ok(frame.some(line => line.includes("⏎ apply/edit")), "the command's own hints are shown");

			// Up/down stop at the ends, so overshooting lands on the last row: "+ add feed".
			const rows = menu.snapshot().rowCount;
			for (let i = 0; i < rows; i++) menu.handleInput(KEY.down);
			assert.equal(menu.snapshot().cursorId, "feed.add");
			menu.handleInput(KEY.enter);
			assert.equal(menu.snapshot().rowCount, rows + 5, "one feed is five rows");
			assert.equal(menu.snapshot().cursorId, "feed.add", "the cursor keeps its row across the rebuild");

			for (let i = 0; i < 5; i++) menu.handleInput(KEY.up);
			assert.equal(menu.snapshot().cursorId, "feed.0.customType");
			menu.handleInput(KEY.enter);
			typeText(menu, "my-ext/tokens");
			menu.handleInput(KEY.enter);
			menu.handleInput(KEY.down);
			assert.equal(menu.snapshot().cursorId, "feed.0.field");
			menu.handleInput(KEY.enter);
			typeText(menu, "count");
			menu.handleInput(KEY.enter);
			menu.handleInput(KEY.down);
			menu.handleInput(KEY.down);
			assert.equal(menu.snapshot().cursorId, "feed.0.format");
			menu.handleInput(KEY.right); // currency -> number
			assert.ok(plain(menu).some(line => line.includes("my-ext/tokens")), "the committed text shows in the row");

			// Enter on a cycle row applies the whole menu (the menu has no buttons).
			menu.handleInput(KEY.enter);
			await run;

			const added = { customType: "my-ext/tokens", field: "count", prefix: "", format: "number" };
			assert.equal(h.changes(), 1);
			assert.deepEqual(h.settings().feeds, [...DEFAULT_FEEDS, added]);
			assert.deepEqual(JSON.parse(readFileSync(settingsPath(), "utf8")).feeds, [...DEFAULT_FEEDS, added]);
			assert.deepEqual(h.notices, []);
		} finally {
			h.dispose();
		}
	}));

test("escape resolves the command without applying the edited draft", () =>
	withTempAgentDir(async () => {
		const h = host();
		try {
			const run = h.handler("", h.ctx);
			await flush();
			const menu = h.mounted();
			menu.handleInput(KEY.space);
			assert.equal(menu.snapshot().values.transparent, false, "the draft differs from the saved settings");
			menu.handleInput(KEY.escape);
			await run;

			assert.equal(h.changes(), 0);
			assert.deepEqual(h.settings(), {}, "cancelling leaves the loaded settings untouched");
			assert.equal(existsSync(settingsPath()), false, "nothing is written on cancel");
			assert.deepEqual(h.notices, []);
		} finally {
			h.dispose();
		}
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

test("the settings frame labels the router list and keeps the animation row", () =>
	withTempAgentDir(async () => {
		const h = host();
		try {
			const run = h.handler("", h.ctx);
			await flush();
			const menu = h.mounted();
			const frame = plain(menu).join("\n");
			const routerIndex = frame.search(/Model routers\s+switchyard ›/);
			const greenIndex = frame.indexOf("NVIDIA-green border when using model routers");
			assert.ok(routerIndex >= 0, "the router row shows switchyard as its value");
			assert.ok(greenIndex > routerIndex, "the green toggle follows the router row");
			assert.ok(!frame.includes(OLD_GREEN_LABEL), "the Switchyard-only green label is gone");
			assert.ok(frame.includes(ANIMATION_LABEL), "the animation label is unchanged");
			menu.handleInput(KEY.escape);
			await run;
		} finally {
			h.dispose();
		}
	}));

test("the router popup adds, edits, deletes and applies model routers", () =>
	withTempAgentDir(async () => {
		assert.equal(saveSettings({ modelRouters: ["openrouter"] }).ok, true);
		const h = host();
		try {
			const { run, parent, popup } = await openRouterEditor(h);
			assert.notEqual(popup, parent);
			assert.ok(parent.snapshot().busy.includes("modelRouters"));
			assert.match(plain(popup).join("\n"), /switchyard\s+\(built in\)/);
			assert.equal(popup.snapshot().cursorId, "router.0.name", "the disabled built-in row is skipped");

			popup.handleInput(KEY.enter);
			for (let i = 0; i < "openrouter".length; i++) popup.handleInput(KEY.backspace);
			typeText(popup, "litellm");
			popup.handleInput(KEY.enter);
			assert.equal(popup.snapshot().values["router.0.name"], "litellm");

			moveTo(popup, "router.add");
			const rowCount = popup.snapshot().rowCount;
			popup.handleInput(KEY.enter);
			assert.equal(popup.snapshot().rowCount, rowCount + 2);
			assert.equal(popup.snapshot().values["router.1.name"], "");
			assert.equal(popup.snapshot().cursorId, "router.add");
			popup.handleInput(KEY.enter);
			assert.equal(popup.snapshot().rowCount, rowCount + 4);
			assert.equal(popup.snapshot().values["router.1.name"], "", "the blank row survives the next add");
			assert.equal(popup.snapshot().values["router.2.name"], "");
			moveTo(popup, "router.2.name");
			popup.handleInput(KEY.enter);
			typeText(popup, "foo");
			popup.handleInput(KEY.enter);
			popup.handleInput(KEY.down);
			assert.equal(popup.snapshot().cursorId, "router.2.remove");
			popup.handleInput(KEY.enter);
			assert.equal(popup.snapshot().values["router.1.name"], "", "the other blank row remains after a removal");
			assert.equal(Object.hasOwn(popup.snapshot().values, "router.2.name"), false);

			popup.handleInput(KEY.tab);
			popup.handleInput(KEY.enter);
			await flush();
			assert.equal(parent.snapshot().values.modelRouters, "switchyard, litellm");
			assert.deepEqual(parent.snapshot().busy, []);

			moveTo(parent, "rainbowAnimation");
			parent.handleInput(KEY.enter);
			await run;
			assert.deepEqual(h.settings().modelRouters, ["litellm"]);
			assert.deepEqual(JSON.parse(readFileSync(settingsPath(), "utf8")).modelRouters, ["litellm"]);
			assert.equal(h.changes(), 1);
		} finally {
			h.dispose();
		}
	}));

test("the router popup refuses built-in ids, spaces, and case-insensitive duplicates", async () => {
	const cases = [
		{ initial: [], name: "Switchyard", error: "switchyard is built in", id: "router.0.name" },
		{ initial: [], name: "a b", error: "\"a b\": a provider id can't contain spaces or commas", id: "router.0.name" },
		{ initial: ["litellm"], name: "LiteLLM", error: '"LiteLLM" is already listed', id: "router.1.name" },
	];
	for (const scenario of cases) {
		await withTempAgentDir(async () => {
			if (scenario.initial.length > 0) assert.equal(saveSettings({ modelRouters: scenario.initial }).ok, true);
			const h = host();
			try {
				const { run, parent, popup } = await openRouterEditor(h);
				const originalValue = parent.snapshot().values.modelRouters;
				moveTo(popup, "router.add");
				popup.handleInput(KEY.enter);
				moveTo(popup, scenario.id);
				popup.handleInput(KEY.enter);
				typeText(popup, scenario.name);
				popup.handleInput(KEY.enter);
				popup.handleInput(KEY.tab);
				popup.handleInput(KEY.enter);

				const popupText = plain(popup).join("\n");
				assert.equal(h.top(), popup, "validation keeps the popup open");
				assert.match(popupText, /✗/, "the validation reason carries the ✗ marker");
				assert.ok(popupText.includes(scenario.error), "the validation reason is visible");
				assert.equal(parent.snapshot().values.modelRouters, originalValue);
				assert.ok(parent.snapshot().busy.includes("modelRouters"));

				popup.handleInput(KEY.escape);
				await flush();
				parent.handleInput(KEY.escape);
				await run;
			} finally {
				h.dispose();
			}
		});
	}
});

test("cancelling the router popup preserves the parent draft and applies nothing", () =>
	withTempAgentDir(async () => {
		const h = host();
		try {
			const { run, parent, popup } = await openRouterEditor(h);
			moveTo(popup, "router.add");
			popup.handleInput(KEY.enter);
			popup.handleInput(KEY.up);
			popup.handleInput(KEY.up);
			assert.equal(popup.snapshot().cursorId, "router.0.name");
			popup.handleInput(KEY.enter);
			typeText(popup, "litellm");
			popup.handleInput(KEY.enter);
			popup.handleInput(KEY.escape);
			await flush();

			assert.equal(parent.snapshot().values.modelRouters, "switchyard");
			assert.deepEqual(parent.snapshot().busy, []);
			parent.handleInput(KEY.down);
			assert.equal(parent.snapshot().cursorId, "nvidiaGreenBorder", "the parent accepts input after the popup closes");
			parent.handleInput(KEY.escape);
			await run;
			assert.equal(h.changes(), 0);
			assert.equal(existsSync(settingsPath()), false, "cancelling never writes settings");
		} finally {
			h.dispose();
		}
	}));

test("a generated dialog error reports the problem and keeps the showMenu fallback reachable", () =>
	withTempAgentDir(async () => {
		const h = host({ failCustomAt: 2, terminal: { columns: 120, rows: 40 } });
		try {
			const run = h.handler("", h.ctx);
			await flush();
			const menu = h.mounted();
			assert.ok(h.notices.some(notice => notice.includes("Statusline settings dialog failed: custom failed")));
			assert.equal(h.changes(), 0);
			menu.handleInput(KEY.escape);
			await run;
			assert.deepEqual(h.settings(), {});
			assert.equal(existsSync(settingsPath()), false, "the failed generated dialog does not write settings");
		} finally {
			h.dispose();
		}
	}));
