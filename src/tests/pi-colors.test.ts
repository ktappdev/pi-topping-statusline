import assert from "node:assert/strict";
import test from "node:test";
import { PI_BLUE_HEX, PI_SALMON_HEX, PI_YELLOW_HEX, PiColorsBorder } from "../pi-colors.ts";
import { resolveEffectiveSettings } from "../settings.ts";
import { detectColorMode, hexToFgAnsi } from "../theme.ts";

test("router border settings default to true and resolve explicit false", () => {
	const defaults = resolveEffectiveSettings({});
	assert.equal(defaults.nvidiaGreenBorder, true);
	assert.equal(defaults.nvidiaGreenAnimation, true);
	const off = resolveEffectiveSettings({ nvidiaGreenBorder: false, nvidiaGreenAnimation: false });
	assert.equal(off.nvidiaGreenBorder, false);
	assert.equal(off.nvidiaGreenAnimation, false);
});

test("colorChar wraps a glyph in a color escape and foreground reset", () => {
	const border = new PiColorsBorder();
	assert.match(border.colorChar("─", 0, 28), /^\x1b\[38;(2;\d+;\d+;\d+|5;\d+)m─\x1b\[39m$/);
});

test("the three Pi logo colors sit a third of the way apart around the loop", () => {
	const mode = detectColorMode();
	const border = new PiColorsBorder(0);
	assert.equal(border.colorChar("─", 0, 300), `${hexToFgAnsi(PI_SALMON_HEX, mode)}─\x1b[39m`);
	assert.equal(border.colorChar("─", 100, 300), `${hexToFgAnsi(PI_BLUE_HEX, mode)}─\x1b[39m`);
	assert.equal(border.colorChar("─", 200, 300), `${hexToFgAnsi(PI_YELLOW_HEX, mode)}─\x1b[39m`);
});

test("the gradient loops: the last stretch blends yellow back toward salmon", () => {
	const border = new PiColorsBorder(0);
	// Midway through the yellow→salmon stretch: far enough from both stops to stay distinct after 256-color quantization.
	const nearEnd = border.colorChar("─", 250, 300);
	assert.notEqual(nearEnd, border.colorChar("─", 200, 300));
	assert.notEqual(nearEnd, border.colorChar("─", 0, 300));
});

test("step by one full turn preserves the color", () => {
	const stepped = new PiColorsBorder(37);
	const unchanged = new PiColorsBorder(37);
	stepped.step(360);
	assert.equal(stepped.colorChar("─", 7, 28), unchanged.colorChar("─", 7, 28));
});

test("stepping a third of a turn moves each color to the next stop", () => {
	const mode = detectColorMode();
	const border = new PiColorsBorder(0);
	border.step(120);
	assert.equal(border.colorChar("─", 0, 300), `${hexToFgAnsi(PI_BLUE_HEX, mode)}─\x1b[39m`);
});
