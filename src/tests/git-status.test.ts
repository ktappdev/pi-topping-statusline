import assert from "node:assert/strict";
import test from "node:test";
import type { ExecOptions, ExecResult, ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isMissingCommand, SegmentContextBuilder, parseGitStatusCounts } from "../context.ts";
import { stripAnsi } from "../footer.ts";
import { SEGMENTS } from "../segments.ts";
import { resolveEffectiveSettings } from "../settings.ts";

const OPTIONS = resolveEffectiveSettings({}).segmentOptions;
const GIT_INCLUDE = { git: true, pr: false, piStats: false, tokenRate: false, cacheHit: false, feeds: [] };
const NO_GIT_INCLUDE = { ...GIT_INCLUDE, git: false };
const PR_INCLUDE = { ...GIT_INCLUDE, git: false, pr: true };
const CWD = "/repo";

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

const execResult = (overrides: Partial<ExecResult> = {}): ExecResult => ({
	stdout: "",
	stderr: "",
	code: 0,
	killed: false,
	truncated: false,
	...overrides,
});

async function ghCallsAfterBranchChange(stderr: string): Promise<number> {
	const originalNow = Date.now;
	let now = 1_000_000;
	Date.now = () => now;
	let branch = "main";
	let ghCalls = 0;
	const pi = {
		exec: async (command: string, args: string[]) => {
			if (args[0] === "rev-parse") return execResult({ stdout: "/repo/.git\n/repo/.git\n/repo\n" });
			if (args[0] === "branch") return execResult({ stdout: `${branch}\n` });
			if (command === "gh") {
				ghCalls++;
				return execResult({ code: 1, stderr });
			}
			return execResult({ code: 1 });
		},
		getThinkingLevel: () => "off",
	} as unknown as ExtensionAPI;
	const builder = new SegmentContextBuilder(pi);
	try {
		builder.attach(fakeCtx());
		await flush();
		builder.build(80, OPTIONS, PR_INCLUDE, undefined);
		await flush();
		now += 6_000;
		branch = "feature";
		builder.build(80, OPTIONS, PR_INCLUDE, undefined);
		await flush();
		builder.build(80, OPTIONS, PR_INCLUDE, undefined);
		await flush();
		return ghCalls;
	} finally {
		builder.dispose();
		Date.now = originalNow;
	}
}

function fakeCtx(): ExtensionContext {
	return {
		cwd: CWD,
		getContextUsage: () => undefined,
		sessionManager: {
			getSessionName: () => undefined,
		},
	} as unknown as ExtensionContext;
}

test("parseGitStatusCounts separates staged, unstaged, and untracked paths", () => {
	assert.deepEqual(
		parseGitStatusCounts(" M unstaged.ts\nM  staged.ts\nMM both.ts\nR  renamed.ts\n?? new.ts\n"),
		{ staged: 3, unstaged: 2, untracked: 1 },
	);
});

test("the context builder supplies changed-file counts to the git segment", async () => {
	const commands: string[][] = [];
	const pi = {
		exec: async (_cmd: string, args: string[]) => {
			commands.push(args);
			if (args[0] === "rev-parse") return { code: 0, stdout: "/repo/.git\n/repo/.git\n/repo\n" };
			if (args[0] === "branch") return { code: 0, stdout: "main\n" };
			if (args.includes("status")) return { code: 0, stdout: " M unstaged.ts\nM  staged.ts\n?? new.ts\n" };
			return { code: 1, stdout: "" };
		},
		getThinkingLevel: () => "off",
	} as unknown as ExtensionAPI;
	const builder = new SegmentContextBuilder(pi);
	builder.attach(fakeCtx());
	await flush();

	assert.equal(builder.build(80, OPTIONS, NO_GIT_INCLUDE, undefined).git.status, null);
	builder.build(80, OPTIONS, GIT_INCLUDE, undefined);
	await flush();

	const snapshot = builder.build(80, OPTIONS, GIT_INCLUDE, undefined);
	assert.deepEqual(snapshot.git.status, {
		staged: 1,
		unstaged: 1,
		untracked: 1,
	});
	assert.equal(stripAnsi(SEGMENTS.git.render(snapshot).content).includes("main *1 +1 ?1"), true);
	assert.ok(commands.some(args => args.join(" ") === "-c core.fsmonitor=false status --porcelain"));
	builder.dispose();
});

test("a timed-out git status hides the counts instead of undercounting", async () => {
	const originalNow = Date.now;
	let now = 1_000_000;
	Date.now = () => now;
	let statusCalls = 0;
	const pi = {
		exec: async (_cmd: string, args: string[]) => {
			if (args[0] === "rev-parse") return execResult({ stdout: "/repo/.git\n/repo/.git\n/repo\n" });
			if (args[0] === "branch") return execResult({ stdout: "main\n" });
			if (args.includes("status")) {
				statusCalls++;
				return statusCalls === 1
					? execResult({ stdout: " M unstaged.ts\nM  staged.ts\n?? new.ts\n" })
					: execResult({ stdout: "?? only-partial.ts\n", killed: true });
			}
			return execResult({ code: 1 });
		},
		getThinkingLevel: () => "off",
	} as unknown as ExtensionAPI;
	const builder = new SegmentContextBuilder(pi);
	try {
		builder.attach(fakeCtx());
		await flush();
		builder.build(80, OPTIONS, GIT_INCLUDE, undefined);
		await flush();
		assert.deepEqual(builder.build(80, OPTIONS, GIT_INCLUDE, undefined).git.status, {
			staged: 1,
			unstaged: 1,
			untracked: 1,
		});

		now += 1_001;
		builder.build(80, OPTIONS, GIT_INCLUDE, undefined);
		await flush();
		assert.equal(builder.build(80, OPTIONS, GIT_INCLUDE, undefined).git.status, null);
		assert.equal(statusCalls, 2);
	} finally {
		builder.dispose();
		Date.now = originalNow;
	}
});

test("a missing gh stops further PR lookups across a branch change", async () => {
	assert.equal(await ghCallsAfterBranchChange("spawn gh ENOENT"), 1);
});

test("other gh failures do not latch", async () => {
	assert.equal(await ghCallsAfterBranchChange("failed to read config: ENOENT: no such file or directory"), 2);
});

test("an over-cap git status hides the counts and passes maxBuffer only to status", async () => {
	const originalNow = Date.now;
	let now = 1_000_000;
	Date.now = () => now;
	const calls: { args: string[]; options: ExecOptions | undefined }[] = [];
	const pi = {
		exec: async (_cmd: string, args: string[], options?: ExecOptions) => {
			calls.push({ args, options });
			if (args[0] === "rev-parse") return execResult({ stdout: "/repo/.git\n/repo/.git\n/repo\n" });
			if (args[0] === "branch") return execResult({ stdout: "main\n" });
			if (args.includes("status")) {
				return execResult({ code: 1, killed: true, truncated: true, stdout: " M partial.ts\n" });
			}
			return execResult({ code: 1 });
		},
		getThinkingLevel: () => "off",
	} as unknown as ExtensionAPI;
	const builder = new SegmentContextBuilder(pi);
	try {
		builder.attach(fakeCtx());
		await flush();
		builder.build(80, OPTIONS, GIT_INCLUDE, undefined);
		await flush();
		assert.equal(builder.build(80, OPTIONS, GIT_INCLUDE, undefined).git.status, null);

		const statusCall = calls.find(call => call.args.includes("status"));
		assert.equal(statusCall?.options?.maxBuffer, 4 * 1024 * 1024);
		for (const call of calls.filter(call => call.args[0] === "rev-parse" || call.args[0] === "branch")) {
			assert.equal(Object.hasOwn(call.options ?? {}, "maxBuffer"), false);
		}
	} finally {
		builder.dispose();
		Date.now = originalNow;
	}
});

test("isMissingCommand matches only a launch failure", () => {
	const cases: readonly [Pick<ExecResult, "code" | "stderr">, boolean][] = [
		[{ code: 1, stderr: "spawn gh ENOENT" }, true],
		[{ code: 1, stderr: "spawn gh ENOENT\n" }, true],
		[{ code: 1, stderr: "" }, false],
		[{ code: 0, stderr: "spawn gh ENOENT" }, false],
		[{ code: 1, stderr: "failed to read config: ENOENT" }, false],
		[{ code: 1, stderr: "spawn gh ENOENT\nextra" }, false],
	];
	for (const [result, expected] of cases) assert.equal(isMissingCommand(result), expected, result.stderr);
});
