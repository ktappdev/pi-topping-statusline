/** Model-router provider ids whose models get the NVIDIA-green border; switchyard is built in. */
import { SWITCHYARD_PROVIDER } from "@underactive/pi-topping-primitives/color";
import { sanitizedText } from "@underactive/pi-topping-primitives/text";

/** Always a model router: never stored in settings.json, never editable. */
export const BUILTIN_MODEL_ROUTER = SWITCHYARD_PROVIDER;

const sameId = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Why `name` cannot join `others`, or undefined when it can. */
export function modelRouterError(name: string, others: readonly string[]): string | undefined {
	const id = name.trim();
	if (!id) return "A model router needs a provider id";
	if (/[\s,]/.test(id)) return `"${id}": a provider id can't contain spaces or commas`;
	if (sameId(id, BUILTIN_MODEL_ROUTER)) return `${BUILTIN_MODEL_ROUTER} is built in`;
	if (others.some(other => sameId(other, id))) return `"${id}" is already listed`;
	return undefined;
}

/** Keep well-formed user routers, trimmed and in order; drops switchyard and case-insensitive repeats. */
export function sanitizeModelRouters(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	const kept: string[] = [];
	for (const item of raw) {
		const name = sanitizedText(item);
		if (modelRouterError(name, kept) === undefined) kept.push(name);
	}
	return kept;
}

/** The full list a frame matches against: switchyard first, then the user's. */
export function resolveModelRouters(user: readonly string[] | undefined): string[] {
	return [BUILTIN_MODEL_ROUTER, ...sanitizeModelRouters(user)];
}

/** True when `provider` names any router, ignoring case and surrounding whitespace. */
export function isModelRouterProvider(provider: string | undefined, routers: readonly string[]): boolean {
	const id = provider?.trim().toLowerCase();
	return !!id && routers.some(router => router.trim().toLowerCase() === id);
}

/** The settings row's value: switchyard first, then the user's routers. */
export const formatModelRouters = (user: readonly string[] | undefined): string => resolveModelRouters(user).join(", ");
/** User routers from a settings row value; drops switchyard and invalid or repeated ids. */
export const parseModelRouters = (text: string): string[] => sanitizeModelRouters(text.split(","));
