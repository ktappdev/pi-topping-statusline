import assert from "node:assert/strict";
import test from "node:test";
import { buildInitialValues } from "@underactive/pi-topping-primitives/menu";
import { BUILTIN_MODEL_ROUTER } from "../model-routers.ts";
import { buildSections } from "../settings-menu.ts";
import { DEFAULT_FEEDS, FEED_FORMATS } from "../settings.ts";
import { STATUSLINE_DIALOG_SIZE } from "../ui/dialog-fit.ts";
import {
	BUILTIN_ROUTER,
	DEFAULT_VALUES,
	DIALOG_WIDTH,
	FEED_FORMATS as DIALOG_FEED_FORMATS,
	groups,
	SAMPLE_FEEDS,
} from "../ui/generated/statusline/data.ts";

const SECTION_FOR_GROUP: Record<string, string> = {
	Global: "Global",
	"Top Left": "Top Left Segment Group",
	"Top Right": "Top Right Segment Group",
	"Bottom Right": "Bottom Right Segment Group",
	"Bottom Left": "Bottom Left Segment Group",
	Feeds: "Feeds",
};

const sections = buildSections({});

test("generated setting rows retain the topping's ids, labels, sections and order", () => {
	assert.equal(groups.length, sections.length);
	for (const group of groups) {
		const section = sections.find(item => item.title === SECTION_FOR_GROUP[group.name]);
		assert.ok(section, `missing section for ${group.name}`);
		assert.deepEqual(
			group.rows.map(({ id, label }) => ({ id, label })),
			section.items.map(({ id, label }) => ({ id, label })),
			group.name,
		);
	}
});

test("generated cycle choices and feed formats match the settings model", () => {
	const menuItems = sections.flatMap(section => section.items);
	for (const row of groups.flatMap(group => group.rows).filter(item => item.kind === "cycle")) {
		const menuItem = menuItems.find(item => item.id === row.id);
		assert.ok(menuItem && menuItem.kind === "cycle", row.id);
		assert.deepEqual(row.options, [...menuItem.values], row.id);
	}
	assert.deepEqual(DIALOG_FEED_FORMATS, FEED_FORMATS);
});

test("mockup defaults, router identity and dialog size match the topping", () => {
	assert.deepEqual(DEFAULT_VALUES, buildInitialValues({ sections }));
	assert.deepEqual(SAMPLE_FEEDS, DEFAULT_FEEDS);
	assert.equal(BUILTIN_ROUTER, BUILTIN_MODEL_ROUTER);
	assert.equal(DIALOG_WIDTH, STATUSLINE_DIALOG_SIZE.columns);
});
