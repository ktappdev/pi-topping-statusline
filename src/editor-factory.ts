// Shared across separately loaded extension instances, including /reload.
const STATUSLINE_FACTORY = Symbol.for("@underactive/pi-topping-statusline/editor-factory");

export function isStatuslineFactory(factory: unknown): boolean {
	return typeof factory === "function" && Reflect.get(factory, STATUSLINE_FACTORY) === true;
}

export function markStatuslineFactory<T extends Function>(factory: T): T {
	Object.defineProperty(factory, STATUSLINE_FACTORY, { value: true });
	return factory;
}
