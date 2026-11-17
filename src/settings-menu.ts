/**
 * The /topping-statusline-settings command: the settings model as menu sections,
 * which give the generated dialog its rows' initial values, the conversion of the
 * dialog's values back to settings, and the command registration.
 */
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { MenuItem, MenuSection, MenuValue } from "@underactive/pi-topping-primitives/menu";
import { openStatuslineDialog } from "./ui/statusline-dialog.js";
import { CACHE_HIT_MAX_CELLS, CACHE_HIT_MIN_CELLS, clampCacheHitCells } from "./cache-hit.js";
import { formatModelRouters, parseModelRouters } from "./model-routers.js";
import {
	applySettings,
	BORDER_STYLES,
	DEFAULT_FEEDS,
	DEFAULT_SEGMENTS,
	FEED_FORMATS,
	saveSettings,
	sanitizeFeeds,
	SEPARATORS,
	type SettingsState,
} from "./settings.js";
import type { BorderStyle, SymbolPreset } from "./theme.js";
import type {
	FeedFormat,
	StatusLineFeed,
	StatusLineSegmentToggles,
	StatusLineSeparatorStyle,
	StatusLineSettings,
} from "./types.js";

const SYMBOL_LABELS: Record<SymbolPreset, string> = { nerd: "nerdfont", unicode: "unicode", ascii: "ascii" };
const SYMBOL_VALUES: readonly string[] = Object.values(SYMBOL_LABELS);
const SYMBOL_FROM_LABEL: Record<string, SymbolPreset> = Object.fromEntries(
	(Object.entries(SYMBOL_LABELS) as [SymbolPreset, string][]).map(([preset, label]) => [label, preset]),
);

/** Menu values for the CH bar length: the menu cycles strings, so each size is its decimal text. */
const CACHE_HIT_CELL_VALUES: readonly string[] = Array.from(
	{ length: CACHE_HIT_MAX_CELLS - CACHE_HIT_MIN_CELLS + 1 },
	(_, i) => String(CACHE_HIT_MIN_CELLS + i),
);

const SECTION_TITLES = [
	"Top Left Segment Group",
	"Top Right Segment Group",
	"Bottom Right Segment Group",
	"Bottom Left Segment Group",
] as const;

const SEGMENT_ROWS: readonly {
	id: keyof StatusLineSegmentToggles;
	label: string;
	section: (typeof SECTION_TITLES)[number];
}[] = [
	{ id: "pi", label: "Pi symbol", section: "Top Left Segment Group" },
	{ id: "model", label: "Model", section: "Top Left Segment Group" },
	{ id: "routedModel", label: "Routed model", section: "Top Left Segment Group" },
	{ id: "provider", label: "Provider", section: "Top Left Segment Group" },
	{ id: "thinking", label: "Thinking level", section: "Top Left Segment Group" },
	{ id: "path", label: "Path", section: "Top Left Segment Group" },
	{ id: "git", label: "Git", section: "Top Left Segment Group" },
	{ id: "pr", label: "PR", section: "Top Left Segment Group" },
	{ id: "tokenRateTopRight", label: "Token rate", section: "Top Right Segment Group" },
	{ id: "sessionName", label: "Session name", section: "Top Right Segment Group" },
	{ id: "feeds", label: "Feeds", section: "Bottom Right Segment Group" },
	{ id: "tokenRate", label: "Token rate", section: "Bottom Right Segment Group" },
	{ id: "piStats", label: "Pi stats", section: "Bottom Right Segment Group" },
	{ id: "cacheHitBar", label: "Cache hit bar", section: "Bottom Right Segment Group" },
	{ id: "contextBar", label: "Context bar", section: "Bottom Right Segment Group" },
	{ id: "contextStats", label: "Context stats", section: "Bottom Right Segment Group" },
	{ id: "scrollHint", label: "Scroll hint", section: "Bottom Left Segment Group" },
	{ id: "feedsBottomLeft", label: "Feeds", section: "Bottom Left Segment Group" },
	{ id: "tokenRateBottomLeft", label: "Token rate", section: "Bottom Left Segment Group" },
];

// Feed rows carry a stable key, independent of their position on screen; the
// dialog reports each feed's values under these ids.
const FEED_PREFIX = "feed";
const feedKey = (key: number, part: keyof StatusLineFeed) => `${FEED_PREFIX}.${key}.${part}`;
const ADD_FEED_ID = `${FEED_PREFIX}.add`;
const removeFeedId = (key: number) => `${FEED_PREFIX}.${key}.remove`;
const FEED_ROW_RE = new RegExp(`^${FEED_PREFIX}\\.(\\d+)\\.`);

const MODEL_ROUTERS_ID = "modelRouters";

interface FeedPair {
	key: number;
	feed: StatusLineFeed;
}

const pairsFromFeeds = (feeds: readonly StatusLineFeed[]): FeedPair[] => feeds.map((feed, key) => ({ key, feed }));

function feedSection(pairs: readonly FeedPair[]): MenuSection {
	const items: MenuItem[] = [];
	pairs.forEach(({ key, feed }, index) => {
		const n = index + 1;
		items.push(
			{ kind: "text", id: feedKey(key, "customType"), label: `${n}. type`, value: feed.customType, placeholder: "ext/custom-type" },
			{ kind: "text", id: feedKey(key, "field"), label: `${n}. field`, value: feed.field, placeholder: "fieldName" },
			{ kind: "text", id: feedKey(key, "prefix"), label: `${n}. prefix`, value: feed.prefix, placeholder: "(none)" },
			{ kind: "cycle", id: feedKey(key, "format"), label: `${n}. format`, value: feed.format, values: FEED_FORMATS },
			{ kind: "action", id: removeFeedId(key), label: `${n}. remove this feed` },
		);
	});
	items.push({ kind: "action", id: ADD_FEED_ID, label: "+ add feed" });
	return { title: "Feeds", items };
}

function rowKeys(values: Record<string, MenuValue>, rowRe: RegExp): number[] {
	const keys = new Set<number>();
	for (const id of Object.keys(values)) {
		const match = rowRe.exec(id);
		if (match) keys.add(Number(match[1]));
	}
	return [...keys].sort((a, b) => a - b);
}

/** Read the feed rows back out of the dialog's flat value map, keyed by their stable id. */
function feedPairsFromValues(values: Record<string, MenuValue>): FeedPair[] {
	return rowKeys(values, FEED_ROW_RE)
		.map((key): FeedPair => {
			const rawFormat = String(values[feedKey(key, "format")] ?? "text");
			return {
				key,
				feed: {
					customType: String(values[feedKey(key, "customType")] ?? ""),
					field: String(values[feedKey(key, "field")] ?? ""),
					prefix: String(values[feedKey(key, "prefix")] ?? ""),
					format: FEED_FORMATS.includes(rawFormat as FeedFormat) ? (rawFormat as FeedFormat) : "text",
				},
			};
		})
		.filter(({ feed }) => feed.customType.trim() || feed.field.trim() || feed.prefix.trim());
}

function feedsFromValues(values: Record<string, MenuValue>): StatusLineFeed[] {
	return feedPairsFromValues(values).map(({ feed }) => feed);
}

export function buildSections(settings: StatusLineSettings): MenuSection[] {
	const seg = { ...DEFAULT_SEGMENTS, ...settings.segments };
	const global: MenuSection = {
		title: "Global",
		items: [
			{ kind: "toggle", id: "transparent", label: "Transparent Segments", value: settings.transparent ?? true },
			{
				kind: "cycle",
				id: "separator",
				label: "Separator",
				value: settings.separator ?? "powerline-thin",
				values: SEPARATORS,
			},
			{ kind: "cycle", id: "symbols", label: "Symbols", value: SYMBOL_LABELS[settings.symbols ?? "nerd"], values: SYMBOL_VALUES },
			{
				kind: "cycle",
				id: "borderStyle",
				label: "Border style",
				value: settings.borderStyle ?? "rounded",
				values: BORDER_STYLES,
			},
			{
				kind: "toggle",
				id: "rainbowBorder",
				label: "Rainbow border on max thinking",
				value: settings.rainbowBorder ?? true,
			},
			{
				kind: "toggle",
				id: "rainbowAnimation",
				label: "Animate rainbow border",
				value: settings.rainbowAnimation ?? true,
			},
			{
				kind: "pick",
				id: MODEL_ROUTERS_ID,
				label: "Model routers",
				value: formatModelRouters(settings.modelRouters),
			},
			{
				kind: "toggle",
				id: "nvidiaGreenBorder",
				label: "NVIDIA-green border when using model routers",
				value: settings.nvidiaGreenBorder ?? true,
			},
			{
				kind: "toggle",
				id: "nvidiaGreenAnimation",
				label: "Animate NVIDIA-green border",
				value: settings.nvidiaGreenAnimation ?? true,
			},
			{
				kind: "toggle",
				id: "embedWorkingStatus",
				label: "Embed status spinners",
				value: settings.embedWorkingStatus ?? false,
			},
			{
				kind: "toggle",
				id: "embedCompactionProgress",
				label: "Embed compaction progress",
				value: settings.embedCompactionProgress ?? true,
			},
		],
	};
	return [
		global,
		...SECTION_TITLES.map(title => ({
			title,
			items: SEGMENT_ROWS.filter(row => row.section === title).flatMap((row): MenuItem[] => {
				const item: MenuItem = { kind: "toggle", id: row.id, label: row.label, value: seg[row.id] };
				// The bar's length sits right under its on/off toggle.
				if (row.id !== "cacheHitBar") return [item];
				return [
					item,
					{
						kind: "cycle",
						id: "cacheHitBarSegments",
						label: "CH bar segments",
						value: String(clampCacheHitCells(settings.cacheHitBarSegments)),
						values: CACHE_HIT_CELL_VALUES,
					},
				];
			}),
		})),
		feedSection(pairsFromFeeds(settings.feeds ? sanitizeFeeds(settings.feeds) : DEFAULT_FEEDS)),
	];
}

export function valuesToSettings(values: Record<string, MenuValue>): StatusLineSettings {
	const segments: StatusLineSegmentToggles = {};
	for (const row of SEGMENT_ROWS) segments[row.id] = values[row.id] === true;
	const separator = values.separator as StatusLineSeparatorStyle;
	const borderStyle = values.borderStyle as BorderStyle;
	return {
		transparent: values.transparent === true,
		separator: SEPARATORS.includes(separator) ? separator : "powerline-thin",
		symbols: SYMBOL_FROM_LABEL[values.symbols as string] ?? "nerd",
		borderStyle: BORDER_STYLES.includes(borderStyle) ? borderStyle : "rounded",
		segments,
		feeds: sanitizeFeeds(feedsFromValues(values)),
		modelRouters: parseModelRouters(String(values[MODEL_ROUTERS_ID] ?? "")),
		rainbowBorder: values.rainbowBorder === true,
		rainbowAnimation: values.rainbowAnimation === true,
		nvidiaGreenBorder: values.nvidiaGreenBorder === true,
		nvidiaGreenAnimation: values.nvidiaGreenAnimation === true,
		embedWorkingStatus: values.embedWorkingStatus === true,
		embedCompactionProgress: values.embedCompactionProgress === true,
		cacheHitBarSegments: clampCacheHitCells(Number(values.cacheHitBarSegments)),
	};
}

export function registerSettingsCommand(
	pi: ExtensionAPI,
	state: SettingsState,
	onChange: () => void,
): void {
	pi.registerCommand("topping-statusline-settings", {
		description: "Configure transparent segments, statusline segments, separator, symbols, border style, feeds, rainbow border animation, the model routers and their NVIDIA-green border, the routed model, the embedded status spinners, and the embedded compaction progress",
		handler: async (_args, ctx: ExtensionCommandContext) => {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("/topping-statusline-settings requires TUI mode", "error");
				return;
			}
			const sections = buildSections(state.settings);
			const result = await openStatuslineDialog(ctx, sections, state.settings.feeds ?? DEFAULT_FEEDS);
			// Escape hands back the un-applied draft, so the values are only read on apply.
			// A dialog that failed has already reported it and leaves the settings alone.
			if (!result?.applied) return;
			const next = valuesToSettings(result.values);
			applySettings(state, next);
			onChange();
			const saved = saveSettings(next);
			if (!saved.ok) ctx.ui.notify(`Failed to save statusline settings: ${saved.message}`, "error");
		},
	});
}
