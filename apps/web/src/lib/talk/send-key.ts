/**
 * Whether a key press in the message box sends it. While an input method is still composing a word (Vietnamese Telex,
 * Chinese, Japanese), Enter only accepts the word. Safari reports that Enter after composition ends, with keyCode 229.
 */
export function isSendKey(event: { key: string; shiftKey: boolean; keyCode?: number; nativeEvent?: { isComposing?: boolean } }): boolean {
  return event.key === "Enter" && !event.shiftKey && !event.nativeEvent?.isComposing && event.keyCode !== 229;
}
