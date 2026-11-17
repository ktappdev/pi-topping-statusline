/**
 * How the generated settings dialog fits the terminal.
 *
 * The dialog under `./generated` has a full size (`STATUSLINE_SIZE`, 100 columns by 32 rows) and
 * lays itself out in the room pi gives its overlay, which it reads through
 * `useTerminalDimensions()`: the overlay is the dialog's full width, narrowed by pi to the
 * terminal's, and may take every row. Down to `MIN_ROOM` (80 columns, 24 rows) the dialog shrinks
 * to fit; on a smaller terminal it keeps that size and pi cuts its right-hand columns or its bottom
 * rows. A resize lays an open dialog out again.
 */
export { STATUSLINE_SIZE } from "./generated/statusline/settings-dialog.ts";
export { MIN_ROOM, type Room } from "./generated/topping/layout.ts";

/**
 * `maxHeight` for `showOpenTuiDialog`: the share of the terminal's rows the dialog may take. All
 * of them, so the dialog is given the terminal's height and is as tall as its content.
 */
export const DIALOG_MAX_HEIGHT = 1;
