export const TextEncoder = window.TextEncoder;
export const TextDecoder = window.TextDecoder;
// Only archive unpacking hashes, and it runs in the extension
export const md5 = (text: string): string => {
  throw new Error("md5 is not available in the webviews");
};
