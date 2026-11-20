/** Pi-logo-colored border colorizer for model routers (switchyard and user-listed providers). */
import { mixRgb, parseHex, rgbToFgAnsi, wrapDeg } from "@underactive/pi-topping-primitives/color";
import type { BorderColorizer } from "./rainbow.js";
import { detectColorMode, type ColorMode } from "./theme.js";

/** The three block colors of the Pi logo, sampled from its mark. */
export const PI_SALMON_HEX = "#ee9285";
export const PI_BLUE_HEX = "#5199bc";
export const PI_YELLOW_HEX = "#f0bf65";
export const PI_COLOR_HEXES = [PI_SALMON_HEX, PI_BLUE_HEX, PI_YELLOW_HEX] as const;

const SHADE_COUNT = 360;

const ansiByShadeByMode = new Map<ColorMode, string[]>();

function stops(): ReturnType<typeof mixRgb>[] {
	return PI_COLOR_HEXES.map(hex => {
		const rgb = parseHex(hex);
		if (rgb === undefined) throw new Error(`Invalid Pi color ${hex}`);
		return rgb;
	});
}

/** One lap of the 3-way loop: each color blends into the next and the last back into the first. */
function buildAnsiByShade(mode: ColorMode): string[] {
	const cached = ansiByShadeByMode.get(mode);
	if (cached !== undefined) return cached;

	const colors = stops();
	const ansiByShade: string[] = [];
	for (let i = 0; i < SHADE_COUNT; i++) {
		const scaled = (i / SHADE_COUNT) * colors.length;
		const index = Math.floor(scaled);
		const from = colors[index]!;
		const to = colors[(index + 1) % colors.length]!;
		ansiByShade.push(rgbToFgAnsi(mixRgb(from, to, scaled - index), mode));
	}

	ansiByShadeByMode.set(mode, ansiByShade);
	return ansiByShade;
}

export class PiColorsBorder implements BorderColorizer {
	#phaseDeg: number;

	constructor(phaseDeg = 0) {
		this.#phaseDeg = wrapDeg(phaseDeg);
	}

	step(deltaDeg: number): void {
		this.#phaseDeg = wrapDeg(this.#phaseDeg + deltaDeg);
	}

	colorChar(char: string, perimeterPos: number, perimeter: number): string {
		return `${this.prefix(perimeterPos, perimeter)}${char}\x1b[39m`;
	}

	prefix(perimeterPos: number, perimeter: number): string {
		const t = (perimeterPos / perimeter + this.#phaseDeg / 360) % 1;
		return buildAnsiByShade(detectColorMode())[Math.floor(t * SHADE_COUNT) % SHADE_COUNT]!;
	}
}
