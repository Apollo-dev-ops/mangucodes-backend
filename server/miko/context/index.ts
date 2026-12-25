/**
 * Miko User Context Layer
 *
 * Unified access to user and location context services.
 */

export { getUserContext } from "./userContext";
export type {
  UserContextSnapshot,
  UserContextProfile,
  UserContextEngagement,
  UserContextLearningPath,
  UserContextContest,
  UserContextProject,
} from "./userContext";

export {
  resolveLocation,
  recordLocation,
  getLastLocation,
  clearLocation,
  searchLocation,
} from "./locationContext";
export type { LocationSnapshot } from "./locationContext";
