import assert from "node:assert/strict";
import test from "node:test";
import { theme, type StatusSymbols, type SymbolPreset } from "../theme.ts";

const PRESETS = ["unicode", "nerd", "ascii"] as const satisfies readonly SymbolPreset[];
const EXPECTED: Record<SymbolPreset, StatusSymbols["thinking"]> = {
	unicode: {
		minimal: "\u25cb min",
		low: "\u25d4 low",
		medium: "\u25d1 med",
		high: "\u25d2 high",
		xhigh: "\u25d5 xhigh",
		max: "\u25c9 max",
	},
	nerd: {
		minimal: "\u{f0a9e} min",
		low: "\u{f0a9f} low",
		medium: "\u{f0aa1} med",
		high: "\u{f0aa3} high",
		xhigh: "\u{f0aa5} xhigh",
		max: "\u{f06d} max",
	},
	ascii: {
		minimal: "[min]",
		low: "[low]",
		medium: "[med]",
		high: "[high]",
		xhigh: "[xhigh]",
		max: "[max]",
	},
};

test("thinking-level labels are byte-identical across all symbol presets", () => {
	try {
		for (const preset of PRESETS) {
			theme.setSymbolPreset(preset);
			assert.deepEqual({ ...theme.thinking }, EXPECTED[preset], preset);
		}
	} finally {
		theme.setSymbolPreset("nerd");
	}
});
