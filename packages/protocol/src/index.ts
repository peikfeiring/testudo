// Pairing messages, exchanged with window.postMessage on the web UI's own pages.
// The web UI sends one without a token to ask the extension to announce itself.
export type WebMessage = { from: 'testudo-web'; token?: string }
export type ExtensionMessage = { from: 'testudo-extension'; paired: boolean }
