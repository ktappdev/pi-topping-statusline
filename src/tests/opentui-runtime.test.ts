import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

test("the generated statusline dialog and runtime resolve one copy of react", () => {
	const fromGenerated = createRequire(new URL("../ui/generated/statusline/settings-dialog.ts", import.meta.url));
	const fromRuntime = createRequire(import.meta.resolve("@underactive/pi-topping-opentui/host"));
	const fromReconciler = createRequire(fromRuntime.resolve("react-reconciler"));
	const react = fromGenerated.resolve("react");

	assert.equal(fromRuntime.resolve("react"), react, "the runtime resolves another react than the generated dialog");
	assert.equal(fromReconciler.resolve("react"), react, "react-reconciler resolves another react than the generated dialog");
});
