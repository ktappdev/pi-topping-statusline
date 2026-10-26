import assert from "node:assert/strict";
import test from "node:test";
import {
	formatModelRouters,
	isModelRouterProvider,
	modelRouterError,
	parseModelRouters,
	resolveModelRouters,
	sanitizeModelRouters,
} from "../model-routers.ts";
import { resolveEffectiveSettings } from "../settings.ts";

const messyRouters = ["litellm", 3, "", "Switchyard", "LiteLLM", "a b", "x,y", " openrouter "];

test("sanitizeModelRouters keeps valid ids, trimmed and in order", () => {
	assert.deepEqual(sanitizeModelRouters("not an array"), []);
	assert.deepEqual(sanitizeModelRouters(messyRouters), ["litellm", "openrouter"]);
});

test("resolveModelRouters always prepends the built-in router", () => {
	assert.deepEqual(resolveModelRouters(undefined), ["switchyard"]);
	assert.deepEqual(resolveModelRouters(["litellm"]), ["switchyard", "litellm"]);
	assert.deepEqual(resolveEffectiveSettings({}).modelRouters, ["switchyard"]);
});

test("isModelRouterProvider matches ids ignoring surrounding whitespace and case", () => {
	const builtIn = resolveModelRouters(undefined);
	assert.equal(isModelRouterProvider(" SwitchYard ", builtIn), true);
	assert.equal(isModelRouterProvider("litellm", builtIn), false);
	assert.equal(isModelRouterProvider(" LITELLM ", resolveModelRouters(["litellm"])), true);
	assert.equal(isModelRouterProvider(undefined, builtIn), false);
	assert.equal(isModelRouterProvider("", builtIn), false);
});

test("modelRouterError explains each invalid router name", () => {
	assert.equal(modelRouterError("  ", []), "A model router needs a provider id");
	assert.equal(modelRouterError("a b", []), "\"a b\": a provider id can't contain spaces or commas");
	assert.equal(modelRouterError("Switchyard", []), "switchyard is built in");
	assert.equal(modelRouterError("LiteLLM", ["litellm"]), '"LiteLLM" is already listed');
	assert.equal(modelRouterError("litellm", []), undefined);
});

test("formatModelRouters and parseModelRouters round-trip user ids and omit switchyard", () => {
	const formatted = formatModelRouters(["openrouter", "LiteLLM"]);
	assert.equal(formatted, "switchyard, openrouter, LiteLLM");
	assert.deepEqual(parseModelRouters(formatted), ["openrouter", "LiteLLM"]);
	assert.deepEqual(parseModelRouters("switchyard, LITELLM"), ["LITELLM"]);
});
