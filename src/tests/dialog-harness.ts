import type { ExtensionCommandContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Component, KeybindingsManager, TUI } from "@earendil-works/pi-tui";

/** Columns and rows, as pi's `tui.terminal` reports them. A test may change them to resize. */
export interface TerminalSize {
	columns: number;
	rows: number;
}

export type Notification = { message: string; type?: string };
type DisposableComponent = Component & { dispose?: () => void };
type CustomFactory<T> = (
	tui: TUI,
	theme: Theme,
	keybindings: KeybindingsManager,
	done: (result: T) => void,
) => Component | Promise<Component>;

export const KEY = {
	up: "\x1b[A",
	down: "\x1b[B",
	right: "\x1b[C",
	left: "\x1b[D",
	enter: "\r",
	esc: "\x1b",
	space: " ",
	tab: "\t",
	ctrlS: "\x13",
	backspace: "\x7f",
	delete: "\x1b[3~",
} as const;

export const ROOMY_TERMINAL: TerminalSize = { columns: 120, rows: 40 };

const testTheme = {
	colors: {},
	fg: (_color: string, text: string) => text,
	bg: (_color: string, text: string) => text,
	bold: (text: string) => text,
	getColorMode: () => "truecolor",
	getFgAnsi: () => "",
	getBgAnsi: () => "",
} as unknown as Theme;

const turn = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

export function stripAnsi(text: string): string {
	return text.replace(/\x1b\[[0-9;]*m/g, "");
}

export function screen(component: Component, width = 100): string {
	return component.render(width).map(stripAnsi).join("\n");
}

/** Wait for React to commit a key before the next one is sent. */
export async function settle(component: Component, width = 100): Promise<void> {
	let previous = component.render(width).join("\n");
	for (let quiet = 0; quiet < 2;) {
		await turn();
		const current = component.render(width).join("\n");
		quiet = current === previous ? quiet + 1 : 0;
		previous = current;
	}
}

export async function press(component: Component, ...keys: string[]): Promise<void> {
	for (const key of keys) {
		if (!component.handleInput) throw new Error("dialog component does not handle input");
		component.handleInput(key);
		await settle(component);
	}
}

export async function waitFor<T>(read: () => T | undefined, what: string): Promise<T> {
	const deadline = Date.now() + 2000;
	for (;;) {
		const value = read();
		if (value !== undefined) return value;
		if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
		await turn();
	}
}

export interface DialogHost {
	ctx: ExtensionCommandContext;
	notifications: Notification[];
	shown: DisposableComponent[];
	customOptions: unknown[];
	customCalls: () => number;
	dialog(): Promise<DisposableComponent>;
}

/** A ctx.ui.custom double that drops a component whose factory already called done(). */
export function createDialogHost(options: {
	terminal?: TerminalSize;
	mode?: string;
	failCustomAt?: number;
} = {}): DialogHost {
	const notifications: Notification[] = [];
	const shown: DisposableComponent[] = [];
	const customOptions: unknown[] = [];
	let customCallCount = 0;
	const tui = {
		requestRender: () => {},
		...(options.terminal ? { terminal: options.terminal } : {}),
	} as unknown as TUI;
	const ctx = {
		mode: options.mode ?? "tui",
		hasUI: true,
		ui: {
			theme: testTheme,
			notify(message: string, type?: string) {
				notifications.push({ message, type });
			},
			custom<T>(factory: CustomFactory<T>, given?: unknown): Promise<T> {
				customCallCount++;
				customOptions.push(given);
				if (customCallCount === options.failCustomAt) return Promise.reject(new Error("custom failed"));
				return new Promise<T>((resolve, reject) => {
					let component: DisposableComponent | undefined;
					let closed = false;
					const close = (result: T): void => {
						if (closed) return;
						closed = true;
						component?.dispose?.();
						resolve(result);
					};
					Promise.resolve(factory(tui, testTheme, {} as KeybindingsManager, close)).then(produced => {
						if (closed) return;
						component = produced as DisposableComponent;
						shown.push(component);
					}, reject);
				});
			},
		},
	} as unknown as ExtensionCommandContext;
	return {
		ctx,
		notifications,
		shown,
		customOptions,
		customCalls: () => customCallCount,
		dialog: () => waitFor(() => shown.at(-1), "a dialog to be shown"),
	};
}
