/**
 * Browser helpers with no React: sending and reading a streamed turn, the server-sent event reader under it, embed parameter
 * parsing, a readable text colour for any theme colour, and the curated web font list.
 */
export { readServerSentEvents, type ServerSentEvent } from './sse.js';
export { streamTurn, type StreamTurnEnd, type StreamTurnOptions } from './turn.js';
export { isValidOrigin, parseEmbedParams, sanitizeHexColor, type EmbedParams, type EmbedParamsSpec } from './embed.js';
export { contrastTextColor } from './contrast.js';
export { FONT_OPTIONS, findFontOption, googleFontsHref, type FontOption } from './fonts.js';
