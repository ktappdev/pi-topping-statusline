import assert from "node:assert/strict";
import test from "node:test";
import { isStatuslineFactory, markStatuslineFactory } from "../editor-factory.js";

test("marks a factory without changing its identity or behavior", () => {
	const factory = (value: number) => value + 1;
	assert.equal(isStatuslineFactory(factory), false);
	assert.equal(markStatuslineFactory(factory), factory);
	assert.equal(isStatuslineFactory(factory), true);
	assert.equal(factory(2), 3);
	assert.equal(markStatuslineFactory(factory), factory);
});

test("recognizes a marker created by a separately loaded instance", () => {
	const otherFactory = () => undefined;
	Object.defineProperty(otherFactory, Symbol.for("@underactive/pi-topping-statusline/editor-factory"), {
		value: true,
	});
	assert.equal(isStatuslineFactory(otherFactory), true);
});

test("leaves ordinary third-party factories eligible for wrapping", () => {
	for (const value of [undefined, null, {}, () => undefined]) {
		assert.equal(isStatuslineFactory(value), false);
	}
});
