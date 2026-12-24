// Share the existing repository-only source packet projection.
import { prepareSourcePacket, runSourcePacketCli } from '../source-packet.mjs';
import { isMain } from '../../../src/is-main.mjs';
const root = new URL('./', import.meta.url);
export const prepare = (caseId, out) => prepareSourcePacket(root, caseId, out);
if (isMain(import.meta)) await runSourcePacketCli(root);
