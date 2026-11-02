import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isModelRouterProvider } from "./model-routers.js";
import type { SegmentContext } from "./types.js";
import { sanitizeStatusText } from "./utils.js";

interface ServedModel {
	provider: string;
	model: string;
	responseModel: string;
}

function servedModelOf(message: AssistantMessage): ServedModel | undefined {
	const responseModel = typeof message.responseModel === "string" ? sanitizeStatusText(message.responseModel) : "";
	return responseModel ? { provider: message.provider, model: message.model, responseModel } : undefined;
}

export class RoutedModelTracker {
	#requestRender: () => void;
	#enabled = false;
	#served: ServedModel | undefined;

	constructor(requestRender: () => void) {
		this.#requestRender = requestRender;
	}

	attach(pi: ExtensionAPI): void {
		pi.on("message_end", event => {
			if (!this.#enabled || event.message.role !== "assistant") return;
			this.#set(servedModelOf(event.message));
		});
		pi.on("model_select", event => {
			const served = this.#served;
			if (served && (served.provider !== event.model.provider || served.model !== event.model.id)) {
				this.#set(undefined);
			}
		});
	}

	/** Event updates are enabled only while the statusline is active in TUI mode. */
	enable(): void {
		this.#enabled = true;
	}

	disable(): void {
		this.#enabled = false;
		this.#set(undefined);
	}

	/** Seed the latest assistant response from the current branch on session start/resume. */
	seed(sessionManager: Pick<ExtensionContext["sessionManager"], "getBranch">): void {
		let served: ServedModel | undefined;
		try {
			const entries = sessionManager.getBranch();
			for (let i = entries.length - 1; i >= 0; i--) {
				const entry = entries[i];
				if (entry?.type !== "message" || entry.message.role !== "assistant") continue;
				served = servedModelOf(entry.message);
				break;
			}
		} catch {
			// Session plumbing belongs to pi; a failed seed must not disrupt startup.
		}
		this.#set(served);
	}

	/** Return the served model only for the selected model and a configured router provider. */
	current(provider: string, modelId: string, routers: readonly string[]): string | undefined {
		const served = this.#served;
		if (!served || served.provider !== provider || served.model !== modelId) return undefined;
		return isModelRouterProvider(provider, routers) ? served.responseModel : undefined;
	}

	#set(next: ServedModel | undefined): void {
		const previous = this.#served;
		if (
			previous?.provider === next?.provider &&
			previous?.model === next?.model &&
			previous?.responseModel === next?.responseModel
		) {
			return;
		}
		this.#served = next;
		this.#requestRender();
	}
}

/** pi-topping's loader names the response model itself, so hide the duplicate suffix while status is embedded. */
export function withEmbeddedStatus(ctx: SegmentContext, workingStatus: string | undefined): SegmentContext {
	return workingStatus === undefined ? ctx : { ...ctx, workingStatus, routedModel: undefined };
}
