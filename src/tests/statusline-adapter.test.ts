import assert from "node:assert/strict";
import test from "node:test";
import { buildSections, valuesToSettings } from "../settings-menu.ts";
import type { StatusLineFeed } from "../types.ts";
import { openStatuslineDialog, buildStatuslineDialogProps } from "../ui/statusline-dialog.ts";
import { KEY, createDialogHost, press, ROOMY_TERMINAL } from "./dialog-harness.ts";

test("adapter props use the same initial values and feed ids as the showMenu model", () => {
	const feed: StatusLineFeed = { customType: "my-ext/tokens", field: "count", prefix: "", format: "number" };
	const props = buildStatuslineDialogProps(buildSections({ feeds: [feed] }), [feed]);

	assert.equal(props.initial.transparent, true);
	assert.equal(props.initial.modelRouters, "switchyard");
	assert.equal(props.initial["feed.0.customType"], feed.customType);
	assert.equal(props.initial["feed.0.field"], feed.field);
	assert.deepEqual(props.feeds, [{ key: 0, ...feed }]);
});

test("the generated dialog applies values through the topping's settings converter", async () => {
	const errors: string[] = [];
	const originalError = console.error;
	console.error = (...args: unknown[]) => errors.push(args.map(String).join(" "));
	try {
		const host = createDialogHost({ terminal: ROOMY_TERMINAL });
		const sections = buildSections({});
		const run = openStatuslineDialog(host.ctx, sections, []);
		const dialog = await host.dialog();

		assert.deepEqual(host.customOptions[0], {
			overlay: true,
			blocked: { kind: "question", message: "Pi Topping Statusline: Settings" },
			overlayOptions: { width: 100, maxHeight: "100%" },
		});
		await press(dialog, KEY.right, KEY.space, KEY.tab);
		if (!dialog.handleInput) throw new Error("dialog component does not handle input");
		dialog.handleInput(KEY.enter);
		const result = await run;

		assert.ok(result);
		assert.equal(result.applied, true);
		assert.equal(valuesToSettings(result.values).transparent, false);
		assert.deepEqual(host.notifications, []);
		assert.deepEqual(errors, []);
	} finally {
		console.error = originalError;
	}
});

test("dialog errors are reported and resolve undefined for the showMenu fallback", async () => {
	const host = createDialogHost({ failCustomAt: 1 });
	const result = await openStatuslineDialog(host.ctx, buildSections({}), []);

	assert.equal(result, undefined);
	assert.deepEqual(host.notifications, [{ message: "Statusline settings dialog failed: custom failed", type: "error" }]);
});
