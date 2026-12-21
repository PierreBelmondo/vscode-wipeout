export { TextEncoder } from 'util';
export { TextDecoder } from 'util';
import { createHash } from "crypto";
export const md5 = (text: string): string => createHash("md5").update(text).digest("hex");
