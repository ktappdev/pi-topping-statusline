import assert from "node:assert/strict";
import test from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ExecResult, ExtensionAPI, ExtensionContext, SessionEntry } from "@earendil-works/pi-coding-agent";
import { SegmentContextBuilder } from "../context.ts";
import { stripAnsi } from "../footer.ts";
import { resolveModelRouters } from "../model-routers.ts";
import { RoutedModelTracker, withEmbeddedStatus } from "../routed-model.ts";
import { SEGMENTS } from "../segments.ts";
import { DEFAULT_SEGMENTS, resolveEffectiveSettings } from "../settings.ts";
import { buildSections, valuesToSettings } from "../settings-menu.ts";
import { theme } from "../theme.ts";
import type { SegmentContext } from "../types.ts";

const SWITCHYARD = resolveModelRouters(undefined);
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

function createFakePi(): { pi: ExtensionAPI; emit: (event: string, payload: unknown) => void } {
	const handlers = new Map<string, (payload: unknown) => void>();
	const pi = {
		on: (event: string, handler: (payload: unknown) => void) => {
			handlers.set(event, handler);
			return () => handlers.delete(event);
		},
	} as unknown as ExtensionAPI;
	return { pi, emit: (event, payload) => handlers.get(event)?.(payload) };
}

function assistantMessage(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
	return {
		role: "assistant",
		content: [],
		api: "openai-completions",
		provider: "switchyard",
		model: "sy-small",
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp: 0,
		...overrides,
	};
}

function messageEntry(message: AssistantMessage, id: string): SessionEntry {
	return { type: "message", id, parentId: null, timestamp: "2026-11-02T00:00:00.000Z", message };
}

function segmentContext(overrides: Partial<SegmentContext> = {}): SegmentContext {
	return {
		options: resolveEffectiveSettings({}).segmentOptions,
		model: { name: "sy-small", id: "sy-small", provider: "switchyard", reasoning: false },
		thinkingLevel: "off",
		cwd: "/repo",
		sessionName: undefined,
		contextPercent: null,
		contextTokens: 0,
		contextWindow: 0,
		git: { branch: null, status: null, pr: null },
		worktree: null,
		scrollHint: undefined,
		piStats: undefined,
		tokenRate: undefined,
		feedData: undefined,
		...overrides,
	};
}

const execResult = (): ExecResult => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false });

function fakeContext(): ExtensionContext {
	return {
		cwd: "/repo",
		model: { provider: "switchyard", id: "sy-small", name: "sy-small", reasoning: false },
		getContextUsage: () => undefined,
		sessionManager: { getSessionName: () => undefined, getEntries: () => [] },
	} as unknown as ExtensionContext;
}

test("keeps the latest response model for the model that produced it", () => {
	const { pi, emit } = createFakePi();
	const tracker = new RoutedModelTracker(() => {});
	tracker.attach(pi);
	tracker.enable();
	emit("message_end", { message: assistantMessage({ responseModel: "anthropic/claude-sonnet-4.5" }) });

	assert.equal(tracker.current("switchyard", "sy-small", SWITCHYARD), "anthropic/claude-sonnet-4.5");
	assert.equal(tracker.current("switchyard", "sy-large", SWITCHYARD), undefined);
});

test("only model routers get the response model suffix", () => {
	const { pi, emit } = createFakePi();
	const tracker = new RoutedModelTracker(() => {});
	tracker.attach(pi);
	tracker.enable();
	emit("message_end", {
		message: assistantMessage({
			provider: "openai",
			model: "gpt-4o",
			responseModel: "gpt-4o-2024-08-06",
		}),
	});

	assert.equal(tracker.current("openai", "gpt-4o", SWITCHYARD), undefined);
	assert.equal(tracker.current("openai", "gpt-4o", resolveModelRouters(["openai"])), "gpt-4o-2024-08-06");
});

test("clears on an unreported response and different model; ignores other roles", () => {
	const { pi, emit } = createFakePi();
	const tracker = new RoutedModelTracker(() => {});
	tracker.attach(pi);
	tracker.enable();
	const served = () => emit("message_end", { message: assistantMessage({ responseModel: "anthropic/claude-sonnet-4.5" }) });
	served();
	emit("message_end", { message: { role: "user" } });
	emit("message_end", { message: { role: "toolResult" } });
	assert.equal(tracker.current("switchyard", "sy-small", SWITCHYARD), "anthropic/claude-sonnet-4.5");

	emit("message_end", { message: assistantMessage() });
	assert.equal(tracker.current("switchyard", "sy-small", SWITCHYARD), undefined);

	served();
	emit("model_select", { model: { provider: "switchyard", id: "sy-small" } });
	assert.equal(tracker.current("switchyard", "sy-small", SWITCHYARD), "anthropic/claude-sonnet-4.5");
	emit("model_select", { model: { provider: "switchyard", id: "sy-large" } });
	assert.equal(tracker.current("switchyard", "sy-large", SWITCHYARD), undefined);
});

test("seeds from the branch's latest assistant response", () => {
	const tracker = new RoutedModelTracker(() => {});
	tracker.seed({
		getBranch: () => [
			messageEntry(assistantMessage({ responseModel: "old/model" }), "old"),
			messageEntry(assistantMessage({ responseModel: "anthropic/claude-sonnet-4.5" }), "latest"),
		],
	});
	assert.equal(tracker.current("switchyard", "sy-small", SWITCHYARD), "anthropic/claude-sonnet-4.5");

	tracker.seed({ getBranch: () => [] });
	assert.equal(tracker.current("switchyard", "sy-small", SWITCHYARD), undefined);
	assert.doesNotThrow(() => tracker.seed({ getBranch: () => { throw new Error("session unavailable"); } }));
});

test("sanitizes response ids and ignores events while disabled", () => {
	const { pi, emit } = createFakePi();
	const tracker = new RoutedModelTracker(() => {});
	tracker.attach(pi);
	emit("message_end", { message: assistantMessage({ responseModel: "ignored/model" }) });
	assert.equal(tracker.current("switchyard", "sy-small", SWITCHYARD), undefined);

	tracker.enable();
	emit("message_end", { message: assistantMessage({ responseModel: "\u001b[31mclaude\u001b[0m\n" }) });
	assert.equal(tracker.current("switchyard", "sy-small", SWITCHYARD), "claude");
	emit("message_end", { message: assistantMessage({ responseModel: " \n " }) });
	assert.equal(tracker.current("switchyard", "sy-small", SWITCHYARD), undefined);

	emit("message_end", { message: assistantMessage({ responseModel: "claude" }) });
	tracker.disable();
	assert.equal(tracker.current("switchyard", "sy-small", SWITCHYARD), undefined);
	emit("message_end", { message: assistantMessage({ responseModel: "ignored/after-disable" }) });
	assert.equal(tracker.current("switchyard", "sy-small", SWITCHYARD), undefined);
});

test("the model segment suffixes and clamps the routed model", () => {
	const base = segmentContext({ routedModel: "anthropic/claude-sonnet-4.5" });
	const normal = stripAnsi(SEGMENTS.model.render(base).content);
	assert.ok(normal.includes("sy-small → anthropic/claude-sonnet-4.5"));

	const withoutSuffix = resolveEffectiveSettings({ segments: { routedModel: false } });
	assert.ok(!stripAnsi(SEGMENTS.model.render({ ...base, options: withoutSuffix.segmentOptions }).content).includes(" → "));

	const previous = theme.setSymbolPreset("ascii");
	try {
		const ascii = stripAnsi(SEGMENTS.model.render(base).content);
		assert.ok(ascii.includes("sy-small -> anthropic/claude-sonnet-4.5"));
		const long = SEGMENTS.model.render({ ...base, routedModel: "a".repeat(60) });
		const suffix = stripAnsi(long.content).split(" -> ")[1];
		assert.ok(suffix);
		assert.equal(visibleWidth(suffix), 32);
		assert.ok(suffix.endsWith("…"));
		assert.ok(!long.content.includes("\u001b[0m"));
	} finally {
		theme.setSymbolPreset(previous);
	}
});

test("the builder asks for the response model only when both model settings are enabled", async () => {
	const pi = { exec: async () => execResult(), getThinkingLevel: () => "off" } as unknown as ExtensionAPI;
	const builder = new SegmentContextBuilder(pi);
	const calls: string[] = [];
	builder.setRoutedModelProvider((provider, modelId) => {
		calls.push(`${provider}/${modelId}`);
		return "anthropic/claude-sonnet-4.5";
	});
	try {
		builder.attach(fakeContext());
		await flush();
		const defaults = resolveEffectiveSettings({});
		const snapshot = builder.build(80, defaults.segmentOptions, defaults.includes, undefined);
		assert.equal(snapshot.routedModel, "anthropic/claude-sonnet-4.5");
		assert.deepEqual(calls, ["switchyard/sy-small"]);

		const routedDisabled = resolveEffectiveSettings({ segments: { routedModel: false } });
		builder.build(80, routedDisabled.segmentOptions, routedDisabled.includes, undefined);
		const modelDisabled = resolveEffectiveSettings({ segments: { model: false } });
		builder.build(80, modelDisabled.segmentOptions, modelDisabled.includes, undefined);
		assert.deepEqual(calls, ["switchyard/sy-small"]);
	} finally {
		builder.dispose();
	}
});

test("withEmbeddedStatus drops the suffix only while a status shows", () => {
	const ctx = segmentContext({ routedModel: "anthropic/claude-sonnet-4.5" });
	assert.equal(withEmbeddedStatus(ctx, undefined), ctx);
	const status = withEmbeddedStatus(ctx, "⠙ Working");
	assert.equal(status.workingStatus, "⠙ Working");
	assert.equal(status.routedModel, undefined);
});

test("Routed model is on by default and follows Model in the Top Left group", () => {
	assert.equal(DEFAULT_SEGMENTS.routedModel, true);
	const topLeft = buildSections({}).find(section => section.title === "Top Left Segment Group");
	assert.ok(topLeft);
	const ids = topLeft.items.map(item => item.id);
	assert.equal(ids[ids.indexOf("model") + 1], "routedModel");
	assert.equal(valuesToSettings({ model: true, routedModel: false }).segments?.routedModel, false);
});
