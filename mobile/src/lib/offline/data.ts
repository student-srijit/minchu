/** Registers the bundled villages + alert templates (works with no network). Import for the side effect. */
import messages from "../../../assets/data/messages.json";
import villages from "../../../assets/data/villages.json";
import { setCatalog, type VillageRec } from "./catalog";

setCatalog(villages as unknown as VillageRec[], messages as unknown as Record<string, Record<string, string>>);
