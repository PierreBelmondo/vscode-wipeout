export * from "./rcsmodel_ps3";
export * from "./rcsmodel_ps4";

import { RcsModel } from "./rcsmodel_ps3";
import { RcsModelPS4 } from "./rcsmodel_ps4";

export type AnyRcsModel = RcsModel | RcsModelPS4;

export function loadRcsModel(buffer: ArrayBuffer): AnyRcsModel {
  if (RcsModelPS4.canLoad(buffer)) return RcsModelPS4.load(buffer);
  return RcsModel.load(buffer);
}
